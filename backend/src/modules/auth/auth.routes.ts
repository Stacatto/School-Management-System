import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as authController from './auth.controller';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { validate } from '../../middleware/validate';
import { loginSchema, registerSchema, changePasswordSchema, forgotPasswordSchema, resetPasswordSchema, mfaCodeSchema, mfaSetupSchema, mfaRecoveryRequestSchema, mfaRecoveryCompleteSchema } from './auth.schema';

const router = Router();

const loginAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

const passwordRecoveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
});

const mfaAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
});

// Accounts can only be created by an authenticated administrator.
router.post('/register', authenticate, authorize('ADMIN'), validate(registerSchema), authController.register);
router.post('/login', loginAttemptLimiter, validate(loginSchema), authController.login);
router.post('/refresh', authController.refreshToken);
router.post('/logout', authenticate, authController.logout);
router.post('/forgot-password', passwordRecoveryLimiter, validate(forgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password', passwordRecoveryLimiter, validate(resetPasswordSchema), authController.resetPassword);
router.post('/mfa/recovery/request', passwordRecoveryLimiter, validate(mfaRecoveryRequestSchema), authController.requestMFARecovery);
router.post('/mfa/recovery/complete', mfaAttemptLimiter, validate(mfaRecoveryCompleteSchema), authController.completeMFARecovery);
router.post('/change-password', authenticate, validate(changePasswordSchema), authController.changePassword);
router.post('/mfa/enable', authenticate, validate(mfaSetupSchema), authController.enableMFA);
router.post('/mfa/verify', mfaAttemptLimiter, authenticate, validate(mfaCodeSchema), authController.verifyMFA);
router.post('/mfa/disable', mfaAttemptLimiter, authenticate, validate(mfaCodeSchema), authController.disableMFA);
router.get('/me', authenticate, authController.getMe);
router.patch('/profile', authenticate, authController.updateProfile);

export default router;
