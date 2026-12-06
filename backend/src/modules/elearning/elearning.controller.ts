import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import prisma from '../../config/database';
import { sendSuccess, sendPaginated, sendError } from '../../utils/apiResponse';
import { AppError } from '../../middleware/errorHandler';

function isCourseManager(req: AuthRequest, authorId: string) {
  return req.user!.role === 'ADMIN' || authorId === req.user!.id;
}

async function requireCourseManager(req: AuthRequest, courseId: string) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, status: true, authorId: true },
  });
  if (!course) throw new AppError('Course not found', 404);
  if (!isCourseManager(req, course.authorId)) throw new AppError('You can only manage courses you created', 403);
  return course;
}

function courseFields(body: any, creating = false) {
  const data: any = {};
  if (creating || 'title' in body) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 160) {
      throw new AppError('Enter a course title of up to 160 characters', 400);
    }
    data.title = body.title.trim();
  }
  for (const field of ['description', 'thumbnail', 'subjectId'] as const) {
    if (field in body) {
      if (body[field] !== null && typeof body[field] !== 'string') throw new AppError(`Invalid ${field}`, 400);
      data[field] = body[field] || null;
    }
  }
  return data;
}

function lessonFields(body: any, creating = false) {
  const data: any = {};
  if (creating || 'title' in body) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 160) {
      throw new AppError('Enter a lesson title of up to 160 characters', 400);
    }
    data.title = body.title.trim();
  }
  for (const field of ['content', 'videoUrl'] as const) {
    if (field in body) {
      if (body[field] !== null && typeof body[field] !== 'string') throw new AppError(`Invalid ${field}`, 400);
      data[field] = body[field] || null;
    }
  }
  if ('duration' in body) {
    if (body.duration !== null && (!Number.isInteger(body.duration) || body.duration < 0)) {
      throw new AppError('Duration must be a non-negative whole number', 400);
    }
    data.duration = body.duration;
  }
  return data;
}

async function requireLessonManager(req: AuthRequest, lessonId: string) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { id: true, course: { select: { authorId: true } } },
  });
  if (!lesson) throw new AppError('Lesson not found', 404);
  if (!isCourseManager(req, lesson.course.authorId)) throw new AppError('You can only manage lessons in courses you created', 403);
  return lesson;
}

export async function listCourses(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const search = (req.query.search as string) || '';
    let where: any;
    if (req.user!.role === 'ADMIN') where = {};
    else if (req.user!.role === 'TEACHER') {
      where = { OR: [{ status: 'PUBLISHED' }, { authorId: req.user!.id }] };
    } else {
      where = { status: 'PUBLISHED' };
    }
    if (search) where.title = { contains: search, mode: 'insensitive' };

    const [courses, total] = await Promise.all([
      prisma.course.findMany({
        where, skip: (page - 1) * limit, take: limit,
        include: {
          subject: true,
          _count: { select: { lessons: true, enrollments: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.course.count({ where }),
    ]);
    return sendPaginated(res, courses, total, page, limit);
  } catch (err) { next(err); }
}

export async function createCourse(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const course = await prisma.course.create({
      data: { ...courseFields(req.body, true), authorId: req.user!.id },
      include: { subject: true },
    });
    return sendSuccess(res, course, 'Course created', 201);
  } catch (err) { next(err); }
}

export async function getCourse(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const course = await prisma.course.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        subject: true,
        lessons: { orderBy: { order: 'asc' } },
        _count: { select: { enrollments: true } },
      },
    });
    if (course.status !== 'PUBLISHED' && !isCourseManager(req, course.authorId)) {
      return sendError(res, 'Course not found', 404);
    }
    const enrollment = await prisma.courseEnrollment.findUnique({
      where: { courseId_userId: { courseId: course.id, userId: req.user!.id } },
    });
    return sendSuccess(res, { ...course, enrolled: !!enrollment });
  } catch (err) { next(err); }
}

export async function updateCourse(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await requireCourseManager(req, req.params.id);
    const course = await prisma.course.update({
      where: { id: req.params.id },
      data: courseFields(req.body),
      include: { subject: true },
    });
    return sendSuccess(res, course);
  } catch (err) { next(err); }
}

export async function deleteCourse(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await prisma.course.delete({ where: { id: req.params.id } });
    return sendSuccess(res, null, 'Course deleted');
  } catch (err) { next(err); }
}

export async function publishCourse(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await requireCourseManager(req, req.params.id);
    const course = await prisma.course.update({
      where: { id: req.params.id },
      data: { status: 'PUBLISHED' },
    });
    return sendSuccess(res, course, 'Course published');
  } catch (err) { next(err); }
}

export async function enroll(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const course = await prisma.course.findUnique({ where: { id: req.params.id }, select: { status: true } });
    if (!course || course.status !== 'PUBLISHED') return sendError(res, 'Course is not available for enrollment', 404);
    const enrollment = await prisma.courseEnrollment.upsert({
      where: { courseId_userId: { courseId: req.params.id, userId: req.user!.id } },
      update: {},
      create: { courseId: req.params.id, userId: req.user!.id },
    });
    return sendSuccess(res, enrollment, 'Enrolled');
  } catch (err) { next(err); }
}

export async function getCourseProgress(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const enrollment = await prisma.courseEnrollment.findUnique({
      where: { courseId_userId: { courseId: req.params.id, userId: req.user!.id } },
      select: { id: true },
    });
    if (!enrollment) return sendError(res, 'Course enrollment not found', 404);
    const totalLessons = await prisma.lesson.count({ where: { courseId: req.params.id } });
    const completed = await prisma.lessonProgress.count({
      where: { lesson: { courseId: req.params.id }, userId: req.user!.id, completed: true },
    });
    const percentage = totalLessons ? Math.round((completed / totalLessons) * 100) : 0;
    return sendSuccess(res, { totalLessons, completed, percentage });
  } catch (err) { next(err); }
}

export async function addLesson(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await requireCourseManager(req, req.params.id);
    const maxOrder = await prisma.lesson.aggregate({
      where: { courseId: req.params.id }, _max: { order: true },
    });
    const lesson = await prisma.lesson.create({
      data: { ...lessonFields(req.body, true), courseId: req.params.id, order: (maxOrder._max.order ?? -1) + 1 },
    });
    return sendSuccess(res, lesson, 'Lesson added', 201);
  } catch (err) { next(err); }
}

export async function updateLesson(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await requireLessonManager(req, req.params.lessonId);
    const lesson = await prisma.lesson.update({
      where: { id: req.params.lessonId },
      data: lessonFields(req.body),
    });
    return sendSuccess(res, lesson);
  } catch (err) { next(err); }
}

export async function deleteLesson(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await requireLessonManager(req, req.params.lessonId);
    await prisma.lesson.delete({ where: { id: req.params.lessonId } });
    return sendSuccess(res, null, 'Lesson deleted');
  } catch (err) { next(err); }
}

export async function markLessonComplete(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const lesson = await prisma.lesson.findUnique({
      where: { id: req.params.lessonId },
      select: { id: true, courseId: true, course: { select: { status: true } } },
    });
    if (!lesson || lesson.course.status !== 'PUBLISHED') return sendError(res, 'Lesson not found', 404);
    const enrollment = await prisma.courseEnrollment.findUnique({
      where: { courseId_userId: { courseId: lesson.courseId, userId: req.user!.id } },
      select: { id: true },
    });
    if (!enrollment) return sendError(res, 'Course enrollment not found', 404);
    const progress = await prisma.lessonProgress.upsert({
      where: { lessonId_userId: { lessonId: req.params.lessonId, userId: req.user!.id } },
      update: { completed: true, watchedSecs: req.body.watchedSecs ?? 0 },
      create: { lessonId: req.params.lessonId, userId: req.user!.id, completed: true, watchedSecs: req.body.watchedSecs ?? 0 },
    });
    return sendSuccess(res, progress, 'Lesson marked complete');
  } catch (err) { next(err); }
}

export async function myCourses(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const enrollments = await prisma.courseEnrollment.findMany({
      where: { userId: req.user!.id },
      include: { course: { include: { subject: true, _count: { select: { lessons: true } } } } },
      orderBy: { enrolledAt: 'desc' },
    });
    return sendSuccess(res, enrollments);
  } catch (err) { next(err); }
}
