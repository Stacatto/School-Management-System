jest.mock('../../config/database', () => ({
  __esModule: true,
  default: {
    student: { findFirst: jest.fn() },
    assignment: { findMany: jest.fn() },
    timetableSlot: { findMany: jest.fn() },
  },
}));

import prisma from '../../config/database';
import { getChildAssignments, getChildTimetable } from '../../modules/parent/parent.controller';

const db = prisma as any;

function response() {
  return {
    code: 200,
    body: undefined as any,
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}

async function invoke(handler: Function) {
  const res = response();
  await handler(
    { user: { id: 'parent-a', role: 'PARENT' }, params: { studentId: 'student-a' } } as any,
    res as any,
    jest.fn(),
  );
  return res;
}

describe('parent class schedule and assignment scope', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns empty results without querying school-wide data when the child has no class', async () => {
    db.student.findFirst.mockResolvedValue({ id: 'student-a', classId: null });

    const assignments = await invoke(getChildAssignments);
    const timetable = await invoke(getChildTimetable);

    expect(assignments.body.data).toEqual([]);
    expect(timetable.body.data).toEqual([]);
    expect(db.assignment.findMany).not.toHaveBeenCalled();
    expect(db.timetableSlot.findMany).not.toHaveBeenCalled();
  });

  it('filters both views to the linked child’s assigned class', async () => {
    db.student.findFirst.mockResolvedValue({ id: 'student-a', classId: 'class-a' });
    db.assignment.findMany.mockResolvedValue([]);
    db.timetableSlot.findMany.mockResolvedValue([]);

    await invoke(getChildAssignments);
    await invoke(getChildTimetable);

    expect(db.assignment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { classId: 'class-a' },
    }));
    expect(db.timetableSlot.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { classId: 'class-a' },
    }));
  });
});
