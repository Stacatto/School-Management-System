jest.mock('../../config/database', () => ({
  __esModule: true,
  default: {
    class: { findFirst: jest.fn() },
    exam: { findMany: jest.fn(), count: jest.fn(), findUnique: jest.fn() },
    student: { findUnique: jest.fn(), findMany: jest.fn() },
    teacher: { findUnique: jest.fn() },
    timetableSlot: { findFirst: jest.fn() },
  },
}));

import prisma from '../../config/database';
import { getOne, list } from '../../modules/exams/exam.controller';

const db = prisma as any;

function response() {
  return {
    code: 200,
    body: undefined as any,
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}

async function invoke(handler: Function, role: string, id = 'user-a', params = {}) {
  const res = response();
  const next = jest.fn();
  await handler({ user: { id, role }, query: {}, params } as any, res as any, next);
  expect(next).not.toHaveBeenCalled();
  return res;
}

describe('exam reads are limited to authorized classes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.exam.findMany.mockResolvedValue([]);
    db.exam.count.mockResolvedValue(0);
  });

  it('limits a parent exam list to classes of verified linked children', async () => {
    db.student.findMany.mockResolvedValue([{ classId: 'class-a' }, { classId: 'class-b' }, { classId: 'class-a' }]);

    await invoke(list, 'PARENT', 'parent-a');

    expect(db.exam.findMany.mock.calls[0][0].where).toEqual({ classId: { in: ['class-a', 'class-b'] } });
    expect(db.exam.count.mock.calls[0][0].where).toEqual({ classId: { in: ['class-a', 'class-b'] } });
  });

  it('returns no exams and avoids the exam query when a parent has no linked child class', async () => {
    db.student.findMany.mockResolvedValue([]);

    const res = await invoke(list, 'PARENT', 'parent-a');

    expect(res.body.data).toEqual([]);
    expect(db.exam.findMany).not.toHaveBeenCalled();
    expect(db.exam.count).not.toHaveBeenCalled();
  });

  it('fails closed for unsupported roles', async () => {
    const res = await invoke(list, 'UNKNOWN');

    expect(res.body.data).toEqual([]);
    expect(db.exam.findMany).not.toHaveBeenCalled();
  });

  it('allows a parent to read an exam only when its class is linked to their child', async () => {
    db.exam.findUnique
      .mockResolvedValueOnce({ id: 'exam-a', classId: 'class-a' })
      .mockResolvedValueOnce({ id: 'exam-a', classId: 'class-a' });
    db.class.findFirst.mockResolvedValue({ id: 'class-a' });

    const res = await invoke(getOne, 'PARENT', 'parent-a', { id: 'exam-a' });

    expect(res.code).toBe(200);
    expect(db.class.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'class-a', students: { some: { guardians: { some: { parentUserId: 'parent-a' } } } } },
    }));
  });

  it('hides an unrelated class exam from parents', async () => {
    db.exam.findUnique.mockResolvedValueOnce({ id: 'exam-b', classId: 'class-b' });
    db.class.findFirst.mockResolvedValue(null);

    const res = await invoke(getOne, 'PARENT', 'parent-a', { id: 'exam-b' });

    expect(res.code).toBe(404);
    expect(res.body.message).toBe('Exam not found');
    expect(db.exam.findUnique).toHaveBeenCalledTimes(1);
  });
});
