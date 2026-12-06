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

async function ensureTeacherCanManageStudent(userId: string, studentId: string) {
  const teacher = await prisma.teacher.findUnique({ where: { userId }, select: { id: true } });
  const student = await prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } });
  if (!teacher || !student?.classId) throw new AppError('You can only manage loans for students in classes you teach', 403);
  const assignedClass = await prisma.class.findFirst({
    where: {
      id: student.classId,
      OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }],
    },
    select: { id: true },
  });
  if (!assignedClass) throw new AppError('You can only manage loans for students in classes you teach', 403);
}

export async function listBooks(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const search = (req.query.search as string) || '';
    const books = await prisma.book.findMany({
      where: search ? { OR: [{ title: { contains: search, mode: 'insensitive' } }, { author: { contains: search, mode: 'insensitive' } }] } : {},
      orderBy: { title: 'asc' },
    });
    return sendSuccess(res, books);
  } catch (err) { next(err); }
}

export async function addBook(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const totalCopies = Math.max(1, Number(req.body.totalCopies) || 1);
    const { title, author, isbn, category, publishedYear } = req.body;
    const book = await prisma.book.create({ data: { title, author, isbn: isbn || null, category: category || null, publishedYear: publishedYear ? Number(publishedYear) : null, totalCopies, availableCopies: totalCopies } });
    return sendSuccess(res, book, 'Book added', 201);
  } catch (err) { next(err); }
}

export async function updateBook(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const current = await prisma.book.findUniqueOrThrow({ where: { id: req.params.id } });
    const data: any = {};
    for (const field of ['title', 'author', 'isbn', 'category', 'publishedYear'] as const) {
      if (field in req.body) data[field] = req.body[field] || null;
    }
    if ('title' in req.body) data.title = String(req.body.title).trim();
    if ('author' in req.body) data.author = String(req.body.author).trim();

    let book;
    if ('totalCopies' in req.body) {
      const totalCopies = Number(req.body.totalCopies);
      const borrowedCopies = current.totalCopies - current.availableCopies;
      if (!Number.isInteger(totalCopies) || totalCopies < borrowedCopies) {
        return res.status(400).json({ success: false, message: `Total copies cannot be less than the ${borrowedCopies} copies currently borrowed` });
      }
      const updated = await prisma.book.updateMany({
        where: {
          id: req.params.id,
          totalCopies: current.totalCopies,
          availableCopies: current.availableCopies,
        },
        data: { ...data, totalCopies, availableCopies: totalCopies - borrowedCopies },
      });
      if (updated.count !== 1) throw new AppError('Book stock changed while you were editing it. Refresh and try again.', 409);
      book = await prisma.book.findUniqueOrThrow({ where: { id: req.params.id } });
    } else {
      book = await prisma.book.update({ where: { id: req.params.id }, data });
    }
    return sendSuccess(res, book);
  } catch (err) { next(err); }
}

export async function borrowBook(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { bookId, studentId, dueDate } = req.body;
    if (typeof bookId !== 'string' || !bookId || typeof studentId !== 'string' || !studentId) {
      throw new AppError('Choose a book and student', 400);
    }
    const dueAt = new Date(dueDate);
    if (!dueDate || Number.isNaN(dueAt.getTime())) throw new AppError('Choose a valid due date', 400);
    if (req.user!.role === 'TEACHER') await ensureTeacherCanManageStudent(req.user!.id, studentId);
    if (!(await prisma.book.findUnique({ where: { id: bookId }, select: { id: true } }))) {
      throw new AppError('Book not found', 404);
    }

    const borrowing = await prisma.$transaction(async tx => {
      const reserved = await tx.book.updateMany({
        where: { id: bookId, availableCopies: { gt: 0 } },
        data: { availableCopies: { decrement: 1 } },
      });
      if (reserved.count !== 1) throw new AppError('No copies available', 400);
      return tx.bookBorrowing.create({ data: { bookId, studentId, dueDate: dueAt } });
    });
    return sendSuccess(res, borrowing, 'Book borrowed', 201);
  } catch (err) { next(err); }
}

export async function returnBook(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const borrowing = await prisma.bookBorrowing.findUnique({
      where: { id: req.params.id },
      select: { id: true, bookId: true, studentId: true, returnedAt: true },
    });
    if (!borrowing) throw new AppError('Borrowing not found', 404);
    if (req.user!.role === 'TEACHER') await ensureTeacherCanManageStudent(req.user!.id, borrowing.studentId);

    const updated = await prisma.$transaction(async tx => {
      const markedReturned = await tx.bookBorrowing.updateMany({
        where: { id: borrowing.id, returnedAt: null },
        data: { returnedAt: new Date() },
      });
      if (markedReturned.count !== 1) throw new AppError('This borrowing has already been returned', 409);
      await tx.book.update({
        where: { id: borrowing.bookId },
        data: { availableCopies: { increment: 1 } },
      });
      return tx.bookBorrowing.findUniqueOrThrow({ where: { id: borrowing.id } });
    });
    return sendSuccess(res, updated, 'Book returned');
  } catch (err) { next(err); }
}

export async function listBorrowings(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    let where: any = {};
    const requestedStudentId = typeof req.query.studentId === 'string' ? req.query.studentId : undefined;

    if (req.user!.role === 'STUDENT') {
      const student = await prisma.student.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
      if (!student) return sendSuccess(res, []);
      if (requestedStudentId && requestedStudentId !== student.id) {
        throw new AppError('You can only view your own borrowing history', 403);
      }
      where = { studentId: student.id };
    } else if (req.user!.role === 'TEACHER') {
      const classIds = await getTeacherClassIds(req.user!.id);
      if (requestedStudentId) {
        const student = await prisma.student.findUnique({ where: { id: requestedStudentId }, select: { classId: true } });
        if (!student?.classId || !classIds.includes(student.classId)) {
          throw new AppError('You can only view borrowing history for students in classes you teach', 403);
        }
        where = { studentId: requestedStudentId };
      } else {
        where = { student: { classId: { in: classIds } } };
      }
    } else if (requestedStudentId) {
      where = { studentId: requestedStudentId };
    }

    const borrowings = await prisma.bookBorrowing.findMany({
      where,
      include: {
        book: true,
        student: {
          select: {
            id: true,
            admissionNo: true,
            classId: true,
            user: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, borrowings);
  } catch (err) { next(err); }
}
