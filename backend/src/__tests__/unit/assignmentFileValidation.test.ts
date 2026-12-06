import { MAX_ASSIGNMENT_FILE_SIZE, sanitizeAssignmentFilename, validateAssignmentFile } from '../../modules/assignments/assignment-files';

function uploadedFile(name: string, mimeType: string, bytes: Buffer) {
  return { originalname: name, mimetype: mimeType, buffer: bytes, size: bytes.length } as Express.Multer.File;
}

describe('assignment attachment validation', () => {
  it('accepts a PDF only when its signature matches the extension and MIME type', () => {
    const file = uploadedFile('work.pdf', 'application/pdf', Buffer.from('%PDF-1.7 test'));
    expect(validateAssignmentFile(file)).toMatchObject({ fileName: 'work.pdf', mimeType: 'application/pdf' });
    expect(() => validateAssignmentFile(uploadedFile('work.pdf', 'application/pdf', Buffer.from('not a PDF')))).toThrow('contents do not match');
  });

  it('rejects mismatched MIME types and empty files', () => {
    expect(() => validateAssignmentFile(uploadedFile('work.pdf', 'text/plain', Buffer.from('%PDF-1.7')))).toThrow('Choose a PDF');
    expect(() => validateAssignmentFile(uploadedFile('work.pdf', 'application/pdf', Buffer.alloc(0)))).toThrow('non-empty');
  });

  it('rejects files over the enforced upload limit', () => {
    expect(() => validateAssignmentFile(uploadedFile('work.pdf', 'application/pdf', Buffer.alloc(MAX_ASSIGNMENT_FILE_SIZE + 1)))).toThrow('10 MB');
  });

  it('strips path components and control characters from displayed filenames', () => {
    expect(sanitizeAssignmentFilename('../../my\r\nfile.pdf')).toBe('myfile.pdf');
  });
});
