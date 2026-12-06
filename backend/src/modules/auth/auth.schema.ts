import { z } from 'zod';

export const registerSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(100),
    email: z.string().email(),
    password: z.string().min(8).max(100),
    role: z.enum(['TEACHER', 'STUDENT', 'PARENT']),
    phone: z.string().optional(),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string(),
    mfaCode: z.string().optional(),
  }),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().email().max(254),
  }),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().regex(/^[a-f0-9]{64}$/i),
    newPassword: z.string().min(12).max(100),
  }),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string(),
    newPassword: z.string().min(8).max(100),
  }),
});

export const mfaCodeSchema = z.object({
  body: z.object({
    code: z.string().regex(/^\d{6}$/, 'Authenticator code must be 6 digits'),
  }),
});

export const mfaSetupSchema = z.object({
  body: z.object({
    restart: z.boolean().optional(),
  }),
});

export const mfaRecoveryRequestSchema = z.object({
  body: z.object({
    email: z.string().email().max(254),
  }),
});

export const mfaRecoveryCompleteSchema = z.object({
  body: z.object({
    token: z.string().regex(/^[a-f0-9]{64}$/i),
    password: z.string().min(1).max(100),
  }),
});
