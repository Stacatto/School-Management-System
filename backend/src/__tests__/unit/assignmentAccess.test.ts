jest.mock('../../config/database', () => ({
  __esModule: true,
  default: {
    assignment: { findMany: jest.fn(), count: jest.fn(), findUnique: jest.fn() },
    class: { findFirst: jest.fn(), findUnique: jest.fn() },
    student: { findUnique: jest.fn(), findMany: jest.fn() },
    teacher: { findUnique: jest.fn() },
    timetableSlot: { findFirst: jest.fn() },
    user: { findUnique: jest.fn() },
  },
}));

import prisma from '../../config/database';
import { getOne, list } from '../../modules/assignments/assignment.controller';

const db = prisma as any;

function response() {
  return {
    code: 200,
    body: undefined as any,
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}

async function invoke(
  handler: Function,
  role: string,
  id = 'user-a',
  query: Record<string, string> = {},
  params: Record<string, string> = {},
) {
  const res = response();
  const next = jest.fn();
  await handler({ user: { id, role }, query, params } as any, res as any, next);
  expect(next).not.toHaveBeenCalled();
  return res;
}

describe('assignment reads are limited to authorized classes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.assignment.findMany.mockResolvedValue([]);
    db.assignment.count.mockResolvedValue(0);
  });

  it('limits a parent assignment list to classes of verified linked children', async () => {
    db.student.findMany.mockResolvedValue([{ classId: 'class-a' }, { classId: 'class-b' }, { classId: 'class-a' }]);

    await invoke(list, 'PARENT', 'parent-a');

    expect(db.assignment.findMany.mock.calls[0][0].where).toEqual({ classId: { in: ['class-a', 'class-b'] } });
    expect(db.assignment.count.mock.calls[0][0].where).toEqual({ classId: { in: ['class-a', 'class-b'] } });
  });

  it('does not query an assignment list for a class the parent is not linked to', async () => {
    db.student.findMany.mockResolvedValue([{ classId: 'class-a' }]);

    const res = await invoke(list, 'PARENT', 'parent-a', { classId: 'class-b' });

    expect(res.body.data).toEqual([]);
    expect(db.assignment.findMany).not.toHaveBeenCalled();
    expect(db.assignment.count).not.toHaveBeenCalled();
  });

  it('fails closed for unsupported roles', async () => {
    const res = await invoke(list, 'UNKNOWN');

    expect(res.body.data).toEqual([]);
    expect(db.assignment.findMany).not.toHaveBeenCalled();
  });

  it('allows a parent to read an assignment only when its class is linked to their child', async () => {
    db.assignment.findUnique
      .mockResolvedValueOnce({ classId: 'class-a' })
      .mockResolvedValueOnce({ id: 'assignment-a', classId: 'class-a' });
    db.class.findFirst.mockResolvedValue({ id: 'class-a' });

    const res = await invoke(getOne, 'PARENT', 'parent-a', {}, { id: 'assignment-a' });

    expect(res.code).toBe(200);
    expect(db.assignment.findUnique).toHaveBeenCalledTimes(2);
    expect(db.class.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'class-a', students: { some: { guardians: { some: { parentUserId: 'parent-a' } } } } },
    }));
  });

  it('hides an assignment in an unrelated class from parents before reading its details', async () => {
    db.assignment.findUnique.mockResolvedValueOnce({ classId: 'class-b' });
    db.class.findFirst.mockResolvedValue(null);

    const res = await invoke(getOne, 'PARENT', 'parent-a', {}, { id: 'assignment-b' });

    expect(res.code).toBe(404);
    expect(res.body.message).toBe('Assignment not found');
    expect(db.assignment.findUnique).toHaveBeenCalledTimes(1);
  });
});
