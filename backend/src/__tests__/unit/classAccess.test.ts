jest.mock('../../config/database', () => ({
  __esModule: true,
  default: {
    class: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    student: { findUnique: jest.fn(), findMany: jest.fn() },
    teacher: { findUnique: jest.fn() },
  },
}));

import prisma from '../../config/database';
import { canReadClass, getReadableClassIds } from '../../modules/classes/class.access';

const db = prisma as any;

describe('class read access policy', () => {
  beforeEach(() => jest.clearAllMocks());

  it('allows students only through their enrolled class relationship', async () => {
    db.class.findFirst.mockResolvedValue({ id: 'class-a' });
    expect(await canReadClass('student-a', 'STUDENT', 'class-a')).toBe(true);
    expect(db.class.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'class-a', students: { some: { userId: 'student-a' } } },
    }));
  });

  it('allows parents only through a linked child and fails closed otherwise', async () => {
    db.class.findFirst.mockResolvedValue(null);
    expect(await canReadClass('parent-a', 'PARENT', 'class-b')).toBe(false);
    expect(db.class.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'class-b', students: { some: { guardians: { some: { parentUserId: 'parent-a' } } } } },
    }));
  });

  it('allows a teacher assigned as homeroom teacher or on a period, and denies missing profiles', async () => {
    db.teacher.findUnique.mockResolvedValue({ id: 'teacher-a' });
    db.class.findFirst.mockResolvedValue({ id: 'class-b' });
    expect(await canReadClass('user-a', 'TEACHER', 'class-b')).toBe(true);
    expect(db.class.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'class-b', OR: [{ teacherId: 'teacher-a' }, { timetable: { some: { teacherId: 'teacher-a' } } }] },
    }));

    db.teacher.findUnique.mockResolvedValue(null);
    expect(await canReadClass('orphan-user', 'TEACHER', 'class-b')).toBe(false);
  });

  it('returns only deduplicated linked-child classes for parents', async () => {
    db.student.findMany.mockResolvedValue([{ classId: 'class-a' }, { classId: 'class-a' }, { classId: null }]);
    await expect(getReadableClassIds('parent-a', 'PARENT')).resolves.toEqual(['class-a']);
  });

  it('fails closed for unknown roles', async () => {
    expect(await canReadClass('user-a', 'UNKNOWN', 'class-a')).toBe(false);
    await expect(getReadableClassIds('user-a', 'UNKNOWN')).resolves.toEqual([]);
    expect(db.class.findFirst).not.toHaveBeenCalled();
  });
});
