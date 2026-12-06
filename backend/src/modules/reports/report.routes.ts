import { Router } from 'express';
import * as ctrl from './report.controller';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';

const router = Router();
router.use(authenticate);

router.get('/academic', authorize('ADMIN', 'TEACHER'), ctrl.academicReport);
router.get('/attendance', authorize('ADMIN', 'TEACHER'), ctrl.attendanceReport);
router.get('/financial', authorize('ADMIN'), ctrl.financialReport);

export default router;
