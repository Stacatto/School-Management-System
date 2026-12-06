import axios from 'axios';
import { createHash, createHmac, randomUUID } from 'crypto';
import { createConnection } from 'net';
import multer, { MulterError } from 'multer';
import { RequestHandler } from 'express';
import { Readable } from 'stream';
import { sendError } from '../../utils/apiResponse';

export const MAX_ASSIGNMENT_FILE_SIZE = 10 * 1024 * 1024;
const PRIVATE_KEY_PREFIX = 'schoolms-assignment-submissions/';
const PRIVATE_KEY_PATTERN = /^schoolms-assignment-submissions\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:pdf|docx|png|jpe?g)$/i;
const ALLOWED_TYPES: Record<string, { mimeType: string; extension: string }> = {
  '.pdf': { mimeType: 'application/pdf', extension: '.pdf' },
  '.docx': { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension: '.docx' },
  '.png': { mimeType: 'image/png', extension: '.png' },
  '.jpg': { mimeType: 'image/jpeg', extension: '.jpg' },
  '.jpeg': { mimeType: 'image/jpeg', extension: '.jpeg' },
};

export class AssignmentFileError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'AssignmentFileError';
  }
}

class UnsupportedAssignmentFileTypeError extends Error {}

function allowedFile(file: Express.Multer.File) {
  const extension = safeExtension(file.originalname);
  return ALLOWED_TYPES[extension]?.mimeType === file.mimetype;
}

function safeExtension(filename: string) {
  const normalized = filename.replace(/\\/g, '/');
  const basename = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = basename.lastIndexOf('.');
  return dot >= 0 ? basename.slice(dot).toLowerCase() : '';
}

export function sanitizeAssignmentFilename(filename: string) {
  const normalized = filename.replace(/\\/g, '/');
  const basename = normalized.slice(normalized.lastIndexOf('/') + 1);
  const safe = basename.replace(/[\u0000-\u001f\u007f\r\n"]/g, '').trim().slice(0, 120);
  return safe || 'assignment-submission';
}

export function validateAssignmentFile(file: Express.Multer.File) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.size <= 0) {
    throw new AssignmentFileError('Choose a non-empty file to upload', 400);
  }
  if (file.size > MAX_ASSIGNMENT_FILE_SIZE) {
    throw new AssignmentFileError('Files must be 10 MB or smaller', 413);
  }
  const extension = safeExtension(file.originalname);
  const approved = ALLOWED_TYPES[extension];
  if (!approved || file.mimetype !== approved.mimeType) {
    throw new AssignmentFileError('Choose a PDF, DOCX, PNG, or JPEG file', 400);
  }

  const bytes = file.buffer;
  const isPdf = approved.extension === '.pdf' && bytes.subarray(0, 5).toString('ascii') === '%PDF-';
  const isPng = approved.extension === '.png' && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = (approved.extension === '.jpg' || approved.extension === '.jpeg') &&
    bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isDocx = approved.extension === '.docx' && isValidDocx(bytes);
  if (!isPdf && !isPng && !isJpeg && !isDocx) {
    throw new AssignmentFileError('The file contents do not match the selected file type', 400);
  }

  return {
    fileName: sanitizeAssignmentFilename(file.originalname),
    mimeType: approved.mimeType,
    extension: approved.extension,
    sizeBytes: file.size,
  };
}

function isValidDocx(buffer: Buffer) {
  if (buffer.length < 22 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) return false;
  const minimum = Math.max(0, buffer.length - 22 - 0xffff);
  let endRecord = -1;
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      endRecord = offset;
      break;
    }
  }
  if (endRecord < 0) return false;
  const count = buffer.readUInt16LE(endRecord + 10);
  const centralSize = buffer.readUInt32LE(endRecord + 12);
  const centralOffset = buffer.readUInt32LE(endRecord + 16);
  if (!count || count > 5000 || centralOffset + centralSize > endRecord) return false;

  let cursor = centralOffset;
  let hasContentTypes = false;
  let hasDocument = false;
  for (let entry = 0; entry < count; entry += 1) {
    if (cursor + 46 > endRecord || buffer.readUInt32LE(cursor) !== 0x02014b50) return false;
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > endRecord) return false;
    const name = buffer.toString('utf8', nameStart, nameEnd).toLowerCase();
    if (name === '[content_types].xml') hasContentTypes = true;
    if (name === 'word/document.xml') hasDocument = true;
    if (name.includes('vbaproject') || name.startsWith('word/embeddings/')) return false;
    cursor = nameEnd + extraLength + commentLength;
    if (cursor > endRecord) return false;
  }
  return hasContentTypes && hasDocument;
}

function storageConfig() {
  const accessKey = process.env.AWS_ACCESS_KEY_ID;
  const secretKey = process.env.AWS_SECRET_ACCESS_KEY;
  const bucket = process.env.AWS_S3_BUCKET;
  const region = process.env.AWS_REGION;
  const endpoint = process.env.AWS_S3_ENDPOINT;
  if (!accessKey || !secretKey || !bucket || !region) return null;
  if (endpoint) {
    try {
      const parsed = new URL(endpoint);
      if (parsed.protocol !== 'https:' && process.env.NODE_ENV === 'production') return null;
      return { accessKey, secretKey, bucket, region, endpoint: parsed };
    } catch {
      return null;
    }
  }
  return { accessKey, secretKey, bucket, region, endpoint: new URL('https://s3.' + region + '.amazonaws.com') };
}

function scannerConfig() {
  const host = process.env.CLAMAV_HOST;
  const port = Number(process.env.CLAMAV_PORT || 3310);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

export function assignmentFileServicesReady() {
  return Boolean(storageConfig() && scannerConfig());
}

export const assignmentSubmissionUpload: RequestHandler = (req, res, next) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_ASSIGNMENT_FILE_SIZE, files: 1, fields: 1, fieldSize: 10000, parts: 2 },
    fileFilter: (_req, file, callback: (error: Error | null, acceptFile?: boolean) => void) => {
      if (!allowedFile(file)) return callback(new UnsupportedAssignmentFileTypeError('Unsupported assignment file type'), false);
      callback(null, true);
    },
  }).single('file');

  upload(req, res, (error?: unknown) => {
    if (error instanceof MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return sendError(res, tooLarge ? 'Files must be 10 MB or smaller' : 'Submit one file and no more than 10,000 characters of text', tooLarge ? 413 : 400);
    }
    if (error instanceof UnsupportedAssignmentFileTypeError) {
      return sendError(res, 'Choose a PDF, DOCX, PNG, or JPEG file', 400);
    }
    if (error) return next(error);
    next();
  });
};

export async function scanAssignmentFile(buffer: Buffer) {
  const config = scannerConfig();
  if (!config) throw new AssignmentFileError('File uploads are not enabled until malware scanning is configured', 503);
  await new Promise<void>((resolve, reject) => {
    const socket = createConnection(config, () => {
      socket.write('INSTREAM\0');
      for (let offset = 0; offset < buffer.length; offset += 64 * 1024) {
        const chunk = buffer.subarray(offset, Math.min(offset + 64 * 1024, buffer.length));
        const size = Buffer.alloc(4);
        size.writeUInt32BE(chunk.length, 0);
        socket.write(size);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
    let response = '';
    let finished = false;
    const fail = (error: Error) => {
      if (finished) return;
      finished = true;
      socket.destroy();
      reject(error);
    };
    socket.setTimeout(20000, () => fail(new Error('scanner timeout')));
    socket.on('data', (chunk: Buffer) => {
      response += chunk.toString('utf8');
      if (response.includes('\0') || response.includes('\n')) {
        if (/\bOK\b/.test(response)) {
          if (!finished) {
            finished = true;
            socket.end();
            resolve();
          }
        } else if (/\bFOUND\b/.test(response)) {
          fail(new AssignmentFileError('The file was rejected by the malware scanner', 400));
        } else {
          fail(new Error('scanner returned an invalid response'));
        }
      }
    });
    socket.on('error', () => fail(new Error('scanner unavailable')));
    socket.on('end', () => {
      if (!finished) fail(new Error('scanner closed before returning a result'));
    });
  }).catch(error => {
    if (error instanceof AssignmentFileError) throw error;
    throw new AssignmentFileError('File uploads are temporarily unavailable because malware scanning could not be reached', 503);
  });
}

function sha256(value: Buffer | string) {
  return createHash('sha256').update(value).digest('hex');
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac('sha256', key).update(value).digest();
}

function awsEncode(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
}

function signedHeaders(method: 'PUT' | 'GET' | 'DELETE', key: string, body?: Buffer, contentType?: string, originalName?: string) {
  const config = storageConfig();
  if (!config) throw new AssignmentFileError('File uploads are not enabled until private storage is configured', 503);

  const url = new URL(config.endpoint.toString());
  const prefix = url.pathname.replace(/\/+$/, '');
  url.pathname = prefix + '/' + awsEncode(config.bucket) + '/' + key.split('/').map(awsEncode).join('/');
  url.search = '';

  const now = new Date();
  const date = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = date.slice(0, 8);
  const payloadHash = sha256(body || Buffer.alloc(0));
  const headers: Record<string, string> = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': date,
  };
  if (contentType) headers['content-type'] = contentType;
  if (originalName) headers['x-amz-meta-original-name'] = encodeURIComponent(originalName);
  if (contentType) headers['x-amz-meta-scan-status'] = 'clean';

  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map(name => name + ':' + headers[name].trim().replace(/\s+/g, ' ')).join('\n');
  const signed = names.join(';');
  const scope = dateStamp + '/' + config.region + '/s3/aws4_request';
  const request = [method, url.pathname, '', canonicalHeaders, signed, payloadHash].join('\n');
  const toSign = 'AWS4-HMAC-SHA256\n' + date + '\n' + scope + '\n' + sha256(request);
  const signingKey = hmac(hmac(hmac(hmac('AWS4' + config.secretKey, dateStamp), config.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex');
  const authorization = 'AWS4-HMAC-SHA256 Credential=' + config.accessKey + '/' + scope + ', SignedHeaders=' + signed + ', Signature=' + signature;
  return { url: url.toString(), headers: { ...headers, Authorization: authorization } };
}

async function s3Request(method: 'PUT' | 'GET' | 'DELETE', key: string, body?: Buffer, contentType?: string, originalName?: string) {
  const signed = signedHeaders(method, key, body, contentType, originalName);
  try {
    return await axios.request({
      method,
      url: signed.url,
      data: body,
      headers: signed.headers,
      responseType: method === 'GET' ? 'stream' : 'arraybuffer',
      timeout: 30000,
      maxBodyLength: MAX_ASSIGNMENT_FILE_SIZE + 4096,
      maxContentLength: MAX_ASSIGNMENT_FILE_SIZE + 4096,
      validateStatus: status => status >= 200 && status < 300,
    });
  } catch (error) {
    if (method === 'DELETE' && axios.isAxiosError(error) && error.response?.status === 404) return null;
    throw new AssignmentFileError(method === 'GET' ? 'Uploaded file is temporarily unavailable' : 'Private file storage is temporarily unavailable', 503);
  }
}

export async function storeAssignmentFile(file: Express.Multer.File, assignmentId: string, studentId: string) {
  const metadata = validateAssignmentFile(file);
  if (!storageConfig() || !scannerConfig()) {
    throw new AssignmentFileError('File uploads are not enabled until private storage and malware scanning are configured', 503);
  }
  await scanAssignmentFile(file.buffer);
  const key = PRIVATE_KEY_PREFIX + assignmentId + '/' + studentId + '/' + randomUUID() + metadata.extension;
  await s3Request('PUT', key, file.buffer, metadata.mimeType, metadata.fileName);
  return { key, ...metadata, scannedAt: new Date() };
}

export function isPrivateAssignmentFileKey(value: string | null | undefined): value is string {
  return typeof value === 'string' && PRIVATE_KEY_PATTERN.test(value);
}

export async function deleteAssignmentFile(key: string) {
  if (!isPrivateAssignmentFileKey(key)) return;
  await s3Request('DELETE', key);
}

export async function getAssignmentFile(key: string): Promise<{ stream: Readable; fileName?: string }> {
  if (!isPrivateAssignmentFileKey(key)) throw new AssignmentFileError('Assignment file not found', 404);
  const response = await s3Request('GET', key);
  if (!response) throw new AssignmentFileError('Uploaded file is temporarily unavailable', 503);
  const encodedName = response.headers?.['x-amz-meta-original-name'];
  let fileName: string | undefined;
  if (typeof encodedName === 'string') {
    try { fileName = sanitizeAssignmentFilename(decodeURIComponent(encodedName)); } catch { /* use generic name */ }
  }
  return { stream: response.data as Readable, fileName };
}
