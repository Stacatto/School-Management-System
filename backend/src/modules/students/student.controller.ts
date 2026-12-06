import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import prisma from '../../config/database';
import { sendSuccess, sendPaginated, sendError } from '../../utils/apiResponse';
import { withCache, invalidate, invalidatePattern } from '../../utils/cache';
import bcrypt from 'bcryptjs';

export async function list(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const limit = Math.min(500, Math.max(1, Math.floor(Number(req.query.limit) || 20)));
    const search = (req.query.search as string) || '';

    const where: any = search
        ? { OR: [{ user: { name: { contains: search, mode: 'insensitive' as const } } }, { admissionNo: { contains: search, mode: 'insensitive' as const } }] }
        : {};
    if (req.user!.role === 'TEACHER') {
      const teacher = prisma.teacher
        ? await prisma.teacher.findUnique({ where: { userId: req.user!.id }, select: { id: true } })
        : null;
      const classes = teacher && prisma.class ? await prisma.class.findMany({
        where: { OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }] },
        select: { id: true },
      }) : [];
      where.classId = { in: classes.map(cls => cls.id) };
    }

    const result = await withCache(`students:list:${req.user!.id}:${page}:${limit}:${search}`, 120, async () => {
      const studentQuery = req.user!.role === 'ADMIN'
        ? prisma.student.findMany({
            where,
            skip: (page - 1) * limit,
            take: limit,
            include: {
              class: true,
              user: { select: { name: true, email: true, avatar: true } },
              feePayments: { select: { status: true }, take: 5 },
            },
            orderBy: { createdAt: 'desc' },
          })
        : prisma.student.findMany({
            where,
            skip: (page - 1) * limit,
            take: limit,
            select: {
              id: true,
              admissionNo: true,
              classId: true,
              enrolledAt: true,
              class: { select: { id: true, name: true } },
              user: { select: { name: true, avatar: true } },
            },
            orderBy: { createdAt: 'desc' },
          });
      const [students, total] = await Promise.all([studentQuery, prisma.student.count({ where })]);
      return { students, total };
    });

    return sendPaginated(res, result.students, result.total, page, limit);
  } catch (err) { next(err); }
}

export async function create(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { name, email, password, admissionNo, classId, parentName, parentPhone, parentEmail, gender, dateOfBirth } = req.body;

    if (!name || !email) return sendError(res, 'Name and email are required', 400);

    if (req.user!.role === 'TEACHER') {
      if (!classId) return sendError(res, 'Choose a class you teach for this student', 400);
      const teacher = await prisma.teacher.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
      const classAccess = teacher ? await prisma.class.findFirst({
        where: { id: classId, OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }] },
        select: { id: true },
      }) : null;
      if (!classAccess) return sendError(res, 'You can only add students to a class you teach', 403);
    }

    if (classId) {
      const cls = await prisma.class.findUnique({ where: { id: classId }, select: { id: true } });
      if (!cls) return sendError(res, 'Invalid classId', 400);
    }

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      res.status(400).json({ success: false, message: 'A user with this email already exists' });
      return;
    }

    if (typeof password !== 'string' || password.length < 8 || password.length > 100) {
      return sendError(res, 'Set a student password between 8 and 100 characters', 400);
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const student = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name, email, password: hashedPassword, role: 'STUDENT' },
      });
      return tx.student.create({
        data: {
          userId: user.id,
          admissionNo: admissionNo || `S${Date.now()}`,
          classId: classId || undefined,
          parentName, parentPhone, parentEmail,
          gender, dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : undefined,
        },
        include: { user: { select: { name: true, email: true } }, class: true },
      });
    });

    await invalidatePattern('students:list:*');
    return sendSuccess(res, student, 'Student created', 201);
  } catch (err) { next(err); }
}

export async function getOne(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!(await canAccessStudent(req, req.params.id))) return sendError(res, 'Student not found', 404);
    res.set('Cache-Control', 'private, no-store');
    const student = await withCache(`students:${req.params.id}:${req.user!.role}:${req.user!.id}`, 300, () => {
      if (req.user!.role === 'TEACHER') {
        return prisma.student.findUniqueOrThrow({
          where: { id: req.params.id },
          select: {
            id: true,
            admissionNo: true,
            classId: true,
            enrolledAt: true,
            class: { select: { id: true, name: true, grade: true, section: true } },
            user: { select: { name: true, avatar: true } },
          },
        });
      }
      return prisma.student.findUniqueOrThrow({
        where: { id: req.params.id },
        include: { class: true, user: { select: { name: true, email: true, avatar: true, phone: true } } },
      });
    });
    return sendSuccess(res, student);
  } catch (err) { next(err); }
}

export async function update(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { name, email, classId, admissionNo, parentName, parentPhone, parentEmail, gender, dateOfBirth, address } = req.body;
    const current = await prisma.student.findUniqueOrThrow({ where: { id: req.params.id }, select: { userId: true } });
    if (email) {
      const duplicate = await prisma.user.findFirst({ where: { email, NOT: { id: current.userId } }, select: { id: true } });
      if (duplicate) return sendError(res, 'A user with this email already exists', 409);
    }
    if (classId) {
      const cls = await prisma.class.findUnique({ where: { id: classId }, select: { id: true } });
      if (!cls) return sendError(res, 'Invalid classId', 400);
    }
    const student = await prisma.$transaction(async tx => {
      if (name || email) await tx.user.update({ where: { id: current.userId }, data: { ...(name ? { name } : {}), ...(email ? { email } : {}) } });
      return tx.student.update({
        where: { id: req.params.id },
        data: { admissionNo, classId: classId || null, parentName, parentPhone, parentEmail, gender, address, dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null },
        include: { user: { select: { name: true, email: true } }, class: true },
      });
    });
    await invalidate(`students:${req.params.id}`);
    await invalidatePattern(`students:${req.params.id}:*`);
    await invalidatePattern('students:list:*');
    return sendSuccess(res, student, 'Student updated');
  } catch (err) { next(err); }
}

export async function remove(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await prisma.student.delete({ where: { id: req.params.id } });
    await invalidate(`students:${req.params.id}`);
    await invalidatePattern(`students:${req.params.id}:*`);
    await invalidatePattern('students:list:*');
    return sendSuccess(res, null, 'Student deleted');
  } catch (err) { next(err); }
}

export async function getGrades(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!(await canAccessStudent(req, req.params.id))) return sendError(res, 'Student not found', 404);
    const student = await prisma.student.findUnique({ where: { id: req.params.id }, select: { classId: true } });
    const teacherScope = req.user!.role === 'TEACHER' && student?.classId
      ? await getTeacherSubjectScope(req.user!.id, student.classId)
      : null;
    const grades = await prisma.examResult.findMany({
      where: {
        studentId: req.params.id,
        ...(teacherScope && !teacherScope.isClassTeacher ? { exam: { subjectId: { in: teacherScope.subjectIds } } } : {}),
      },
      include: { exam: { include: { subject: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, grades);
  } catch (err) { next(err); }
}

export async function getAttendance(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!(await canAccessStudent(req, req.params.id))) return sendError(res, 'Student not found', 404);
    const records = await prisma.attendance.findMany({
      where: { studentId: req.params.id },
      orderBy: { date: 'desc' },
      take: 60,
    });
    return sendSuccess(res, records);
  } catch (err) { next(err); }
}

export async function getFees(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!(await canAccessStudent(req, req.params.id))) return sendError(res, 'Student not found', 404);
    const fees = await prisma.feePayment.findMany({
      where: { studentId: req.params.id },
      include: { fee: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, fees);
  } catch (err) { next(err); }
}

export async function getAssignments(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!(await canAccessStudent(req, req.params.id))) return sendError(res, 'Student not found', 404);
    const student = await prisma.student.findUnique({ where: { id: req.params.id }, select: { classId: true } });
    const teacherScope = req.user!.role === 'TEACHER' && student?.classId
      ? await getTeacherSubjectScope(req.user!.id, student.classId)
      : null;
    const submissions = await prisma.assignmentSubmission.findMany({
      where: {
        studentId: req.params.id,
        ...(teacherScope && !teacherScope.isClassTeacher ? { assignment: { subjectId: { in: teacherScope.subjectIds } } } : {}),
      },
      include: { assignment: { include: { subject: true } } },
      orderBy: { submittedAt: 'desc' },
    });
    return sendSuccess(res, submissions);
  } catch (err) { next(err); }
}

async function getTeacherSubjectScope(userId: string, classId: string): Promise<{ isClassTeacher: boolean; subjectIds: string[] } | null> {
  const teacher = await prisma.teacher.findUnique({ where: { userId }, select: { id: true } });
  if (!teacher) return null;
  const cls = await prisma.class.findFirst({
    where: { id: classId, OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }] },
    select: {
      teacherId: true,
      timetable: { where: { teacherId: teacher.id }, select: { subjectId: true } },
    },
  });
  if (!cls) return null;
  return { isClassTeacher: cls.teacherId === teacher.id, subjectIds: [...new Set(cls.timetable.map(slot => slot.subjectId))] };
}

async function canAccessStudent(req: AuthRequest, studentId: string): Promise<boolean> {
  const student = await prisma.student.findUnique({ where: { id: studentId }, select: { userId: true, classId: true, guardians: { where: { parentUserId: req.user!.id }, select: { id: true } } } });
  if (!student) return false;
  if (req.user!.role === 'ADMIN' || student.userId === req.user!.id) return true;
  if (req.user!.role === 'PARENT' && student.guardians.length > 0) return true;
  if (req.user!.role !== 'TEACHER' || !student.classId) return false;
  const teacher = await prisma.teacher.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
  if (!teacher) return false;
  return Boolean(await prisma.class.findFirst({ where: { id: student.classId, OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }] }, select: { id: true } }));
}
