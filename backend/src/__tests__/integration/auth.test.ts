import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../../app';
import { signToken } from '../../utils/jwt';
import crypto from 'crypto';
import { sendEmail } from '../../utils/email';

// Mock Prisma and Redis for integration tests
jest.mock('../../config/database', () => {
  const mockPrisma = {
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    },
  };
  return { __esModule: true, default: mockPrisma };
});

jest.mock('../../utils/email', () => ({ sendEmail: jest.fn().mockResolvedValue(undefined) }));

jest.mock('../../config/redis', () => {
  let sessionVersion = 0;
  const redis = {
    get: jest.fn(async (key: string) => {
      if (key.startsWith('blacklist:')) return null;
      if (key.startsWith('auth-version:')) return String(sessionVersion);
      return null;
    }),
    setex: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    incr: jest.fn(async () => ++sessionVersion),
    resetSessionVersion: () => { sessionVersion = 0; },
  };
  return { getRedis: () => redis, __mockRedis: redis };
});

import prisma from '../../config/database';
const mockRedis = (require('../../config/redis') as any).__mockRedis;
beforeEach(() => mockRedis.resetSessionVersion());

const mockPrisma = prisma as any;

describe('POST /api/v1/auth/login', () => {
  const hashedPassword = bcrypt.hashSync('ValidPass@1', 10);

  const mockUser = {
    id: 'user-1',
    name: 'Admin User',
    email: 'admin@test.com',
    password: hashedPassword,
    role: 'ADMIN',
    mfaEnabled: false,
    avatar: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue(mockUser);
  });

  it('returns 200 with tokens on valid credentials', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@test.com', password: 'ValidPass@1' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveProperty('accessToken');
    expect(res.body.data).toHaveProperty('refreshToken');
    expect(res.body.data.user.email).toBe('admin@test.com');
  });

  it('returns 422 on invalid email format', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: 'ValidPass@1' });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
  });

  it('returns 401 on wrong password', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@test.com', password: 'WrongPassword' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/Invalid credentials/i);
  });

  it('returns 401 when user does not exist', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@test.com', password: 'ValidPass@1' });

    expect(res.status).toBe(401);
  });
});

describe('POST /api/v1/auth/register', () => {
  const adminToken = () =>
    signToken({ id: 'admin-1', role: 'ADMIN', email: 'admin@test.com' });
  const studentToken = () =>
    signToken({ id: 'student-1', role: 'STUDENT', email: 'student@test.com' });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.user.create.mockResolvedValue({
      id: 'new-user',
      name: 'New User',
      email: 'new@test.com',
      role: 'STUDENT',
      createdAt: new Date(),
    });
  });

  it('rejects registration without authentication', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ name: 'New User', email: 'new@test.com', password: 'ValidPass@1', role: 'STUDENT' });

    expect(res.status).toBe(401);
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
  });

  it('rejects authenticated non-admin users', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Authorization', `Bearer ${studentToken()}`)
      .send({ name: 'New User', email: 'new@test.com', password: 'ValidPass@1', role: 'STUDENT' });

    expect(res.status).toBe(403);
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
  });

  it('allows an administrator to register a school account', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Authorization', `Bearer ${adminToken()}`)
      .send({ name: 'New User', email: 'new@test.com', password: 'ValidPass@1', role: 'STUDENT' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
  });

  it('returns 409 when an administrator registers an existing email', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing' });
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Authorization', `Bearer ${adminToken()}`)
      .send({ name: 'Dup', email: 'dup@test.com', password: 'ValidPass@1', role: 'STUDENT' });

    expect(res.status).toBe(409);
  });

  it('rejects invalid roles for administrators', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('Authorization', `Bearer ${adminToken()}`)
      .send({ name: 'New User', email: 'new@test.com', password: 'ValidPass@1', role: 'ADMIN' });

    expect(res.status).toBe(422);
  });
});


describe('password reset token handling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores only a token digest and sends the token in the URL fragment', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Test User',
      email: 'user@test.com',
    });

    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'user@test.com' });

    expect(res.status).toBe(200);
    const storedToken = mockPrisma.user.update.mock.calls[0][0].data.resetToken;
    expect(storedToken).toMatch(/^[a-f0-9]{64}$/);
    const email = (sendEmail as jest.Mock).mock.calls[0][0];
    expect(email.html).toContain('/reset-password#token=');
    expect(email.html).not.toContain('?token=');
    expect(email.html).not.toContain(storedToken);
  });

  it('accepts a valid token once using its digest and conditionally consumes it', async () => {
    const token = 'a'.repeat(64);
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    mockPrisma.user.findFirst.mockResolvedValue({ id: 'user-1' });
    mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });

    const res = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, newPassword: 'A-strong-password-2026' });

    expect(res.status).toBe(200);
    expect(mockPrisma.user.findFirst).toHaveBeenCalledWith({
      where: { resetToken: tokenHash, resetTokenExpires: { gt: expect.any(Date) } },
    });
    expect(mockPrisma.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'user-1', resetToken: tokenHash }),
      data: expect.objectContaining({ resetToken: null, resetTokenExpires: null }),
    }));
    expect(mockRedis.incr).toHaveBeenCalledWith('auth-version:user-1');
    expect(mockRedis.del).toHaveBeenCalledWith('refresh:user-1');

    const oldAccessToken = signToken({ id: 'user-1', role: 'STUDENT', email: 'user@test.com' });
    const oldSession = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccessToken}`);
    expect(oldSession.status).toBe(401);
  });

  it('revokes existing sessions after a password change', async () => {
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({
      id: 'user-1',
      password: bcrypt.hashSync('Current-password-2026', 10),
    });
    const oldAccessToken = signToken({ id: 'user-1', role: 'STUDENT', email: 'user@test.com' });

    const res = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${oldAccessToken}`)
      .send({ currentPassword: 'Current-password-2026', newPassword: 'New-password-2026-strong' });

    expect(res.status).toBe(200);
    expect(mockRedis.incr).toHaveBeenCalledWith('auth-version:user-1');
    expect(mockRedis.del).toHaveBeenCalledWith('refresh:user-1');

    const oldSession = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccessToken}`);
    expect(oldSession.status).toBe(401);
  });

  it('rejects malformed tokens before looking up an account', async () => {
    const res = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: 'too-short', newPassword: 'A-strong-password-2026' });

    expect(res.status).toBe(422);
    expect(mockPrisma.user.findFirst).not.toHaveBeenCalled();
  });
});
