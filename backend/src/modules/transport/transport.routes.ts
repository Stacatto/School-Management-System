import { Router } from 'express';
import * as ctrl from './transport.controller';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';

const router = Router();
router.use(authenticate);

router.get('/', authorize('ADMIN'), ctrl.listRoutes);
router.post('/', authorize('ADMIN'), ctrl.createRoute);
router.put('/:id', authorize('ADMIN'), ctrl.updateRoute);
router.get('/routes', authorize('ADMIN'), ctrl.listRoutes);
router.post('/routes', authorize('ADMIN'), ctrl.createRoute);
router.put('/routes/:id', authorize('ADMIN'), ctrl.updateRoute);
router.get('/students/unassigned', authorize('ADMIN'), ctrl.listUnassignedStudents);
router.get('/routes/:id/students', authorize('ADMIN'), ctrl.listRouteStudents);
router.post('/routes/:id/assign', authorize('ADMIN'), ctrl.assignStudent);
router.delete('/routes/:id/assign/:studentId', authorize('ADMIN'), ctrl.unassignStudent);

export default router;
