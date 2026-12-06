import { Router } from 'express';
import * as ctrl from './dashboard.controller';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';

const router = Router();
router.use(authenticate);

router.get('/teacher', authorize('TEACHER'), ctrl.getTeacherStats);
router.get('/', authorize('ADMIN'), ctrl.getStats);

export default router;
