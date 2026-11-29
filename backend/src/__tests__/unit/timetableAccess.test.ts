jest.mock('../../config/database', () => ({
  __esModule: true,
  default: {
    class: { findMany: jest.fn() },
    student: { findUnique: jest.fn(), findMany: jest.fn() },
    teacher: { findUnique: jest.fn() },
    timetableSlot: { findMany: jest.fn() },
  },
}));

import prisma from '../../config/database';
import { list, listMy } from '../../modules/timetable/timetable.controller';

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

async function runList(role: string, id: string, query: Record<string, string> = {}) {
  const res = response();
  const next = jest.fn();
  await list({ user: { id, role }, query } as any, res as any, next);
  expect(next).not.toHaveBeenCalled();
  return res;
}

async function runListMy(role: string, id: string) {
  const res = response();
  const next = jest.fn();
  await listMy({ user: { id, role }, query: {} } as any, res as any, next);
  expect(next).not.toHaveBeenCalled();
  return res;
}

describe('GET timetable role scoping', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.timetableSlot.findMany.mockResolvedValue([]);
  });

  it('lets admins filter all schedules and selects only display-safe related fields', async () => {
    await runList('ADMIN', 'admin-a', { classId: 'class-b', teacherId: 'teacher-b' });
    const query = db.timetableSlot.findMany.mock.calls[0][0];
    expect(query.where).toEqual({ classId: 'class-b', teacherId: 'teacher-b' });
    expect(query.select.teacher.select).toEqual({ id: true, user: { select: { name: true } } });
    expect(query.select.class.select).toEqual({ id: true, name: true, grade: true, section: true });
  });

  it('forces teachers to their own schedule and does not query for a foreign teacher filter', async () => {
    db.teacher.findUnique.mockResolvedValue({ id: 'teacher-a' });
    await runList('TEACHER', 'user-a', { classId: 'class-b' });
    expect(db.timetableSlot.findMany.mock.calls[0][0].where).toEqual({ classId: 'class-b', teacherId: 'teacher-a' });

    db.timetableSlot.findMany.mockClear();
    const res = await runList('TEACHER', 'user-a', { teacherId: 'teacher-b' });
    expect(res.body.data).toEqual([]);
    expect(db.timetableSlot.findMany).not.toHaveBeenCalled();
  });

  it('limits students to their own class even when a teacher filter is supplied', async () => {
    db.student.findUnique.mockResolvedValue({ classId: 'class-a' });
    await runList('STUDENT', 'student-a', { teacherId: 'teacher-b' });
    expect(db.timetableSlot.findMany.mock.calls[0][0].where).toEqual({ classId: { in: ['class-a'] }, teacherId: 'teacher-b' });

    db.timetableSlot.findMany.mockClear();
    const res = await runList('STUDENT', 'student-a', { classId: 'class-b' });
    expect(res.body.data).toEqual([]);
    expect(db.timetableSlot.findMany).not.toHaveBeenCalled();
  });

  it('limits parents to linked children’s classes and fails closed with no links', async () => {
    db.student.findMany.mockResolvedValue([{ classId: 'class-a' }, { classId: 'class-c' }, { classId: 'class-a' }]);
    await runList('PARENT', 'parent-a');
    expect(db.timetableSlot.findMany.mock.calls[0][0].where).toEqual({ classId: { in: ['class-a', 'class-c'] } });

    db.student.findMany.mockResolvedValue([]);
    db.timetableSlot.findMany.mockClear();
    const res = await runList('PARENT', 'parent-empty');
    expect(res.body.data).toEqual([]);
    expect(db.timetableSlot.findMany).not.toHaveBeenCalled();
  });

  it('returns a parent’s linked children schedules from the personal timetable endpoint', async () => {
    db.student.findMany.mockResolvedValue([{ classId: 'class-a' }, { classId: 'class-c' }]);
    await runListMy('PARENT', 'parent-a');
    expect(db.timetableSlot.findMany.mock.calls[0][0].where).toEqual({ classId: { in: ['class-a', 'class-c'] } });
  });

  it('fails closed for unknown roles and marks scoped responses non-cacheable', async () => {
    const res = await runList('UNKNOWN', 'user-a');
    expect(res.body.data).toEqual([]);
    expect(db.timetableSlot.findMany).not.toHaveBeenCalled();
    expect(res.headers['Cache-Control']).toBe('private, no-store');
  });
});
