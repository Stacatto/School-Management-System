jest.mock('../../config/database', () => ({
  __esModule: true,
  default: {
    class: { findUnique: jest.fn(), findFirst: jest.fn() },
    student: { findUnique: jest.fn(), findMany: jest.fn() },
    teacher: { findUnique: jest.fn() },
    timetableSlot: { findMany: jest.fn() },
  },
}));

import prisma from '../../config/database';
import { getOne, getSubjects, getTimetable } from '../../modules/classes/class.controller';

const db = prisma as any;

function response() {
  return {
    code: 200,
    body: undefined as any,
    headers: {} as Record<string, string>,
    set(name: string, value: string) { this.headers[name] = value; return this; },
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}

async function invoke(handler: Function, user: { id: string; role: string }, id = 'class-a') {
  const res = response();
  const next = jest.fn();
  await handler({ user, params: { id } } as any, res as any, next);
  expect(next).not.toHaveBeenCalled();
  return res;
}

describe('class detail, subject, and schedule read authorization', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns the same 404 for unauthorized and nonexistent classes before reading details', async () => {
    db.class.findFirst.mockResolvedValue(null);
    const denied = await invoke(getOne, { id: 'student-a', role: 'STUDENT' });
    expect(denied.code).toBe(404);
    expect(denied.body.message).toBe('No Class found');
    expect(db.class.findUnique).not.toHaveBeenCalled();

    const unknown = await invoke(getOne, { id: 'other-role', role: 'UNKNOWN' }, 'missing');
    expect(unknown.code).toBe(404);
    expect(unknown.body.message).toBe(denied.body.message);
  });

  it('returns a minimal class detail projection with only a teacher display name', async () => {
    db.class.findUnique
      .mockResolvedValueOnce({ id: 'class-a' })
      .mockResolvedValueOnce({ id: 'class-a', name: 'Grade 7A', teacher: { id: 'teacher-a', user: { name: 'Alex' } }, subjects: [], _count: { students: 1 } });
    const res = await invoke(getOne, { id: 'admin-a', role: 'ADMIN' });
    expect(res.code).toBe(200);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    const detailQuery = db.class.findUnique.mock.calls[1][0];
    expect(detailQuery.select.teacher.select).toEqual({ id: true, user: { select: { name: true } } });
    expect(detailQuery.select).not.toHaveProperty('teacher.include');
    expect(res.body.data.teacher.user).toEqual({ name: 'Alex' });
  });

  it('checks class membership before returning timetable or subject data', async () => {
    db.class.findFirst.mockResolvedValue(null);
    const timetable = await invoke(getTimetable, { id: 'parent-a', role: 'PARENT' });
    const subjects = await invoke(getSubjects, { id: 'parent-a', role: 'PARENT' });
    expect(timetable.code).toBe(404);
    expect(subjects.code).toBe(404);
    expect(db.timetableSlot.findMany).not.toHaveBeenCalled();
    expect(db.class.findUnique).not.toHaveBeenCalled();
  });
});
