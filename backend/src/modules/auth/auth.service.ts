import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import prisma from '../../config/database';
import { Role } from '@prisma/client';
import { getRedis } from '../../config/redis';
import { signToken, signRefreshToken, verifyRefreshToken } from '../../utils/jwt';
import { AppError } from '../../middleware/errorHandler';
import { sendEmail } from '../../utils/email';
import logger from '../../utils/logger';

const digestResetToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

async function invalidateUserSessions(userId: string) {
  const redis = getRedis();
  await redis.incr(`auth-version:${userId}`);
  await redis.del(`refresh:${userId}`);
}

export async function register(data: {
  name: string;
  email: string;
  password: string;
  role: string;
  phone?: string;
}) {
  const exists = await prisma.user.findUnique({ where: { email: data.email } });
  if (exists) throw new AppError('Email already in use', 409);

  const hash = await bcrypt.hash(data.password, 12);
  const user = await prisma.user.create({
    data: { ...data, password: hash, role: data.role as Role },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });
  return user;
}

export async function login(email: string, password: string, mfaCode?: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new AppError('Invalid credentials', 401);

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) throw new AppError('Invalid credentials', 401);

  if (user.mfaEnabled) {
    if (!mfaCode) throw new AppError('MFA code required', 403);
    const isValid = authenticator.verify({ token: mfaCode, secret: user.mfaSecret! });
    if (!isValid) throw new AppError('Invalid MFA code', 401);
  }

  // Keep the token version across sign-ins so password changes can revoke every session.
  const redis = getRedis();
  const versionValue = await redis.get(`auth-version:${user.id}`);
  const tokenVersion = versionValue === null ? 0 : Number(versionValue);
  if (!Number.isSafeInteger(tokenVersion)) throw new AppError('Unable to start a secure session', 500);

  const payload = { id: user.id, role: user.role, email: user.email, tokenVersion };
  const accessToken = signToken(payload);
  const refreshToken = signRefreshToken(payload);
  await redis.setex(`refresh:${user.id}`, 30 * 24 * 3600, refreshToken);

  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role, avatar: user.avatar },
    accessToken,
    refreshToken,
  };
}

export async function refreshAccessToken(token: string) {
  const payload = verifyRefreshToken(token);
  const redis = getRedis();
  const versionValue = await redis.get(`auth-version:${payload.id}`);
  const currentVersion = versionValue === null ? 0 : Number(versionValue);
  if (!Number.isSafeInteger(currentVersion) || (payload.tokenVersion ?? 0) !== currentVersion) {
    throw new AppError('Invalid refresh token', 401);
  }
  const stored = await redis.get(`refresh:${payload.id}`);
  if (stored !== token) throw new AppError('Invalid refresh token', 401);

  const newAccess = signToken({ id: payload.id, role: payload.role, email: payload.email, tokenVersion: currentVersion });
  return { accessToken: newAccess };
}

export async function logout(userId: string, token: string) {
  const redis = getRedis();
  await redis.del(`refresh:${userId}`);
  // Blacklist access token for remaining TTL
  await redis.setex(`blacklist:${token}`, 7 * 24 * 3600, '1');
}

export async function forgotPassword(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return; // silent — don't reveal if email exists

  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 3600 * 1000); // 1 hour
  await prisma.user.update({
    where: { id: user.id },
    data: { resetToken: digestResetToken(token), resetTokenExpires: expires },
  });

  const frontendUrl = (process.env.FRONTEND_URL || '').split(',')[0].replace(/\/$/, '');
  const resetUrl = `${frontendUrl}/reset-password#token=${encodeURIComponent(token)}`;
  await sendEmail({
    to: email,
    subject: 'Password Reset',
    html: `<p>Click <a href="${resetUrl}">here</a> to reset your password. Link expires in 1 hour.</p>`,
  });
}

export async function requestMFARecovery(email: string) {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user?.mfaEnabled) return;

  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 15 * 60 * 1000);
  await prisma.user.update({
    where: { id: user.id },
    data: { resetToken: `mfa:${digestResetToken(token)}`, resetTokenExpires: expires },
  });

  const frontendUrl = (process.env.FRONTEND_URL || '').split(',')[0].replace(/\/$/, '');
  const recoveryUrl = `${frontendUrl}/reset-mfa#token=${encodeURIComponent(token)}`;
  try {
    await sendEmail({
      to: user.email,
      subject: 'SchoolMS Two-Factor Recovery',
      html: `<p>A request was made to recover access to your SchoolMS account.</p>
        <p>To turn off two-factor authentication, open <a href="${recoveryUrl}">this recovery link</a> and enter your current password. The link expires in 15 minutes.</p>
        <p>If you did not request this, ignore this email. Your account remains protected.</p>`,
    });
  } catch {
    logger.error('Could not send MFA recovery email');
  }
}

export async function completeMFARecovery(token: string, password: string) {
  const resetToken = `mfa:${digestResetToken(token)}`;
  const user = await prisma.user.findFirst({
    where: { resetToken, resetTokenExpires: { gt: new Date() }, mfaEnabled: true },
  });
  if (!user || !(await bcrypt.compare(password, user.password))) {
    throw new AppError('Invalid or expired recovery link or password', 400);
  }

  const updated = await prisma.user.updateMany({
    where: { id: user.id, resetToken, resetTokenExpires: { gt: new Date() }, mfaEnabled: true },
    data: { mfaEnabled: false, mfaSecret: null, resetToken: null, resetTokenExpires: null },
  });
  if (updated.count !== 1) throw new AppError('Invalid or expired recovery link or password', 400);
  await invalidateUserSessions(user.id);
}

export async function resetPassword(token: string, newPassword: string) {
  const tokenHash = digestResetToken(token);
  const user = await prisma.user.findFirst({
    where: { resetToken: tokenHash, resetTokenExpires: { gt: new Date() } },
  });
  if (!user) throw new AppError('Invalid or expired reset token', 400);

  const hash = await bcrypt.hash(newPassword, 12);
  const updated = await prisma.user.updateMany({
    where: { id: user.id, resetToken: tokenHash, resetTokenExpires: { gt: new Date() } },
    data: { password: hash, resetToken: null, resetTokenExpires: null },
  });
  if (updated.count !== 1) throw new AppError('Invalid or expired reset token', 400);
  await invalidateUserSessions(user.id);
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const valid = await bcrypt.compare(currentPassword, user.password);
  if (!valid) throw new AppError('Current password is incorrect', 400);

  const hash = await bcrypt.hash(newPassword, 12);
  await prisma.user.update({ where: { id: userId }, data: { password: hash } });
  await invalidateUserSessions(userId);
}

export async function enableMFA(userId: string, restart = false) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.mfaEnabled) throw new AppError('Two-factor authentication is already enabled', 409);

  // Reuse the pending secret unless the user explicitly requests a new QR code.
  const secret = user.mfaSecret && !restart ? user.mfaSecret : authenticator.generateSecret();
  const otpauth = authenticator.keyuri(user.email, process.env.MFA_ISSUER || 'SMS', secret);
  const qrCodeUrl = await QRCode.toDataURL(otpauth);

  if (secret !== user.mfaSecret) {
    await prisma.user.update({ where: { id: userId }, data: { mfaSecret: secret } });
  }
  return { secret, qrCodeUrl };
}

export async function verifyMFA(userId: string, code: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.mfaSecret) throw new AppError('MFA not set up', 400);

  const isValid = authenticator.verify({ token: code, secret: user.mfaSecret });
  if (!isValid) throw new AppError('Invalid MFA code', 400);

  await prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
}

export async function disableMFA(userId: string, code: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.mfaEnabled || !user.mfaSecret) throw new AppError('Two-factor authentication is not enabled', 400);

  const isValid = authenticator.verify({ token: code, secret: user.mfaSecret });
  if (!isValid) throw new AppError('Invalid authenticator code', 401);

  await prisma.user.update({
    where: { id: userId },
    data: { mfaEnabled: false, mfaSecret: null },
  });
}
