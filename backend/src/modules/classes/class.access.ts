import prisma from '../../config/database';

/** Resolve whether a user may read a class. Keep this check server-side and fail closed. */
export async function canReadClass(userId: string, role: string, classId: string): Promise<boolean> {
  if (role === 'ADMIN') return Boolean(await prisma.class.findUnique({ where: { id: classId }, select: { id: true } }));

  if (role === 'STUDENT') {
    return Boolean(await prisma.class.findFirst({ where: { id: classId, students: { some: { userId } } }, select: { id: true } }));
  }

  if (role === 'PARENT') {
    return Boolean(await prisma.class.findFirst({ where: { id: classId, students: { some: { guardians: { some: { parentUserId: userId } } } } }, select: { id: true } }));
  }

  if (role === 'TEACHER') {
    const teacher = await prisma.teacher.findUnique({ where: { userId }, select: { id: true } });
    if (!teacher) return false;
    return Boolean(await prisma.class.findFirst({
      where: { id: classId, OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }] },
      select: { id: true },
    }));
  }

  return false;
}

/** Return class IDs visible to a non-admin timetable reader. */
export async function getReadableClassIds(userId: string, role: string): Promise<string[]> {
  if (role === 'STUDENT') {
    const student = await prisma.student.findUnique({ where: { userId }, select: { classId: true } });
    return student?.classId ? [student.classId] : [];
  }
  if (role === 'PARENT') {
    const students = await prisma.student.findMany({ where: { guardians: { some: { parentUserId: userId } } }, select: { classId: true } });
    return [...new Set(students.map(student => student.classId).filter((id): id is string => Boolean(id)))];
  }
  if (role === 'TEACHER') {
    const teacher = await prisma.teacher.findUnique({ where: { userId }, select: { id: true } });
    if (!teacher) return [];
    const classes = await prisma.class.findMany({
      where: { OR: [{ teacherId: teacher.id }, { timetable: { some: { teacherId: teacher.id } } }] },
      select: { id: true },
    });
    return classes.map(cls => cls.id);
  }
  return [];
}
