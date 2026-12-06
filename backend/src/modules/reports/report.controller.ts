import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import prisma from '../../config/database';
import { sendSuccess } from '../../utils/apiResponse';
import { AppError } from '../../middleware/errorHandler';

async function getTeacherClassIds(userId: string): Promise<string[]> {
  const teacher = await prisma.teacher.findUnique({ where: { userId }, select: { id: true } });
  if (!teacher) return [];
  const classes = await prisma.class.findMany({
    where: { OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }] },
    select: { id: true },
  });
  return classes.map((item) => item.id);
}

function restrictTeacherClass(req: AuthRequest, requestedClassId: unknown, classIds: string[]) {
  if (req.user!.role !== 'TEACHER') return requestedClassId;
  if (typeof requestedClassId === 'string') {
    if (!classIds.includes(requestedClassId)) throw new AppError('You can only view reports for classes you teach', 403);
    return requestedClassId;
  }
  return { in: classIds };
}

export async function academicReport(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { classId, subjectId } = req.query;
    const where: any = {};

    if (req.user!.role === 'TEACHER') {
      const teacher = await prisma.teacher.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
      if (!teacher) return sendSuccess(res, { total: 0, average: '0.00', topStudents: [], distribution: [] });

      const classes = await prisma.class.findMany({
        where: { OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }] },
        select: {
          id: true,
          teacherId: true,
          timetable: { where: { teacherId: teacher.id }, select: { subjectId: true } },
        },
      });
      const requestedClassId = typeof classId === 'string' ? classId : undefined;
      const allowedClasses = requestedClassId ? classes.filter(cls => cls.id === requestedClassId) : classes;
      if (requestedClassId && !allowedClasses.length) {
        throw new AppError('You can only view reports for classes you teach', 403);
      }

      const classTeacherIds = allowedClasses.filter(cls => cls.teacherId === teacher.id).map(cls => cls.id);
      const subjectPairs = allowedClasses
        .filter(cls => cls.teacherId !== teacher.id)
        .flatMap(cls => [...new Set(cls.timetable.map(slot => slot.subjectId))].map(allowedSubjectId => ({
          classId: cls.id,
          subjectId: allowedSubjectId,
        })));
      const requestedSubjectId = typeof subjectId === 'string' ? subjectId : undefined;
      const permittedPairs = subjectPairs.filter(pair => !requestedSubjectId || pair.subjectId === requestedSubjectId);
      if (requestedSubjectId && !classTeacherIds.length && !permittedPairs.length) {
        throw new AppError('You can only view reports for subjects you teach', 403);
      }

      const classTeacherScopes = classTeacherIds.map(allowedClassId => ({
        classId: allowedClassId,
        ...(requestedSubjectId ? { subjectId: requestedSubjectId } : {}),
      }));
      const permittedExamScopes = [
        ...classTeacherScopes,
        ...permittedPairs,
      ];
      where.exam = { OR: permittedExamScopes.length ? permittedExamScopes : [{ id: '__no_access__' }] };
    } else {
      if (typeof classId === 'string' || typeof subjectId === 'string') {
        where.exam = {
          ...(typeof classId === 'string' ? { classId } : {}),
          ...(typeof subjectId === 'string' ? { subjectId } : {}),
        };
      }
    }

    const results = await prisma.examResult.findMany({
      where,
      include: {
        exam: { include: { subject: true } },
        student: {
          select: {
            id: true,
            admissionNo: true,
            classId: true,
            user: { select: { name: true } },
          },
        },
      },
    });

    const avg = results.length ? results.reduce((s, r) => s + r.score, 0) / results.length : 0;
    const top = [...results].sort((a, b) => b.score - a.score).slice(0, 5);
    const distribution = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((floor, i, arr) => ({
      range: `${floor}-${arr[i + 1] ?? 100}`,
      count: results.filter(r => r.score >= floor && r.score < (arr[i + 1] ?? 101)).length,
    }));

    return sendSuccess(res, { total: results.length, average: avg.toFixed(2), topStudents: top, distribution });
  } catch (err) { next(err); }
}
export async function attendanceReport(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { classId, from, to } = req.query;
    const where: any = {};
    if (req.user!.role === 'TEACHER') {
      const classIds = await getTeacherClassIds(req.user!.id);
      where.classId = restrictTeacherClass(req, classId, classIds);
    } else if (typeof classId === 'string') {
      where.classId = classId;
    }
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from as string);
      if (to) where.date.lte = new Date(to as string);
    }

    const grouped = await prisma.attendance.groupBy({
      by: ['status'],
      where,
      _count: { status: true },
    });

    const total = grouped.reduce((s, g) => s + g._count.status, 0);
    const summary = grouped.reduce((acc: any, g) => { acc[g.status] = g._count.status; return acc; }, {});
    const rate = total ? ((summary.PRESENT || 0) / total * 100).toFixed(1) : '0.0';

    return sendSuccess(res, { total, summary, attendanceRate: `${rate}%` });
  } catch (err) { next(err); }
}

export async function financialReport(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { from, to } = req.query;
    const where: any = { status: 'PAID' };
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from as string);
      if (to) where.createdAt.lte = new Date(to as string);
    }

    const [paid, pending] = await Promise.all([
      prisma.feePayment.aggregate({ where, _sum: { amount: true }, _count: true }),
      prisma.feePayment.aggregate({ where: { ...where, status: 'PENDING' }, _sum: { amount: true }, _count: true }),
    ]);

    return sendSuccess(res, {
      collected: { total: paid._sum.amount || 0, count: paid._count },
      pending: { total: pending._sum.amount || 0, count: pending._count },
    });
  } catch (err) { next(err); }
}
