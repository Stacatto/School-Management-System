import { Request, Response, NextFunction } from 'express';
import * as authService from './auth.service';
import { AuthRequest } from '../../middleware/auth';
import { sendSuccess, sendError } from '../../utils/apiResponse';
import prisma from '../../config/database';

export async function register(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await authService.register(req.body);
    return sendSuccess(res, user, 'Registration successful', 201);
  } catch (err) { next(err); }
}

const refreshCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' as const : 'lax' as const,
  path: '/api/v1/auth',
  maxAge: 30 * 24 * 60 * 60 * 1000,
};

function readCookie(req: Request, name: string) {
  const value = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`));
  return value ? decodeURIComponent(value.slice(name.length + 1)) : undefined;
}

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, password, mfaCode } = req.body;
    const result = await authService.login(email, password, mfaCode);
    res.cookie('sms_refresh', result.refreshToken, refreshCookieOptions);
    if (req.get('X-Auth-Transport') === 'cookie') {
      const { refreshToken: _refreshToken, ...webResult } = result;
      return sendSuccess(res, webResult, 'Login successful');
    }
    return sendSuccess(res, result, 'Login successful');
  } catch (err) { next(err); }
}

export async function refreshToken(req: Request, res: Response, next: NextFunction) {
  try {
    const refreshToken = req.get('X-Auth-Transport') === 'cookie'
      ? readCookie(req, 'sms_refresh')
      : req.body.refreshToken;
    if (!refreshToken) return sendError(res, 'Refresh token required', 400);
    const result = await authService.refreshAccessToken(refreshToken);
    return sendSuccess(res, result);
  } catch (err) { next(err); }
}

export async function logout(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const token = req.headers.authorization!.split(' ')[1];
    await authService.logout(req.user!.id, token);
    res.clearCookie('sms_refresh', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/api/v1/auth',
    });
    return sendSuccess(res, null, 'Logged out successfully');
  } catch (err) { next(err); }
}

export async function forgotPassword(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.forgotPassword(req.body.email);
    return sendSuccess(res, null, 'If the email exists, a reset link has been sent');
  } catch (err) { next(err); }
}

export async function requestMFARecovery(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.requestMFARecovery(req.body.email);
    return sendSuccess(res, null, 'If an account with two-factor authentication exists, a recovery link has been sent');
  } catch (err) { next(err); }
}

export async function completeMFARecovery(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.completeMFARecovery(req.body.token, req.body.password);
    return sendSuccess(res, null, 'Two-factor authentication reset. Sign in and set it up again.');
  } catch (err) { next(err); }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction) {
  try {
    await authService.resetPassword(req.body.token, req.body.newPassword);
    return sendSuccess(res, null, 'Password reset successful');
  } catch (err) { next(err); }
}

export async function changePassword(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await authService.changePassword(req.user!.id, req.body.currentPassword, req.body.newPassword);
    return sendSuccess(res, null, 'Password changed');
  } catch (err) { next(err); }
}

export async function enableMFA(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await authService.enableMFA(req.user!.id, req.body.restart === true);
    return sendSuccess(res, result, 'Scan QR code with authenticator app');
  } catch (err) { next(err); }
}

export async function verifyMFA(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await authService.verifyMFA(req.user!.id, req.body.code);
    return sendSuccess(res, null, 'MFA enabled');
  } catch (err) { next(err); }
}

export async function disableMFA(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await authService.disableMFA(req.user!.id, req.body.code);
    return sendSuccess(res, null, 'MFA disabled');
  } catch (err) { next(err); }
}

export async function getMe(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: req.user!.id },
      select: { id: true, name: true, email: true, role: true, phone: true, avatar: true, mfaEnabled: true, createdAt: true },
    });
    return sendSuccess(res, user);
  } catch (err) { next(err); }
}

export async function updateProfile(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : null;
    if (name.length < 2 || !email) return sendError(res, 'Name and email are required', 400);
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.id !== req.user!.id) return sendError(res, 'That email address is already in use', 409);
    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: { name, email, phone },
      select: { id: true, name: true, email: true, role: true, phone: true, avatar: true },
    });
    return sendSuccess(res, user, 'Profile updated');
  } catch (err) { next(err); }
}
