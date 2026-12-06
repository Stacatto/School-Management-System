jest.mock('../../config/database', () => ({
  __esModule: true,
  default: {
    assignmentSubmission: { findFirst: jest.fn() },
    student: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    class: { findUnique: jest.fn() },
    timetableSlot: { findFirst: jest.fn() },
  },
}));

jest.mock('../../modules/assignments/assignment-files', () => ({
  AssignmentFileError: class AssignmentFileError extends Error { status = 503; },
  assignmentSubmissionUpload: jest.fn(),
  deleteAssignmentFile: jest.fn(),
  getAssignmentFile: jest.fn(),
  isPrivateAssignmentFileKey: jest.fn((key: unknown) => typeof key === 'string' && key.startsWith('private/')),
  sanitizeAssignmentFilename: jest.fn((name: string) => name),
  storeAssignmentFile: jest.fn(),
  validateAssignmentFile: jest.fn(),
}));

import prisma from '../../config/database';
import { downloadSubmissionFile } from '../../modules/assignments/assignment.controller';
import { getAssignmentFile } from '../../modules/assignments/assignment-files';

const db = prisma as any;
const getFile = getAssignmentFile as jest.Mock;

function response() {
  return {
    code: 200,
    body: undefined as any,
    headers: {} as Record<string, string>,
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; },
    setHeader(name: string, value: string) { this.headers[name] = value; return this; },
  };
}

async function invoke(role: string, userId = 'user-a') {
  const res = response();
  const next = jest.fn();
  await downloadSubmissionFile({
    user: { id: userId, role },
    params: { id: 'assignment-a', subId: 'submission-a' },
  } as any, res as any, next);
  expect(next).not.toHaveBeenCalled();
  return res;
}

describe('assignment attachment download access', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.assignmentSubmission.findFirst.mockResolvedValue({
      id: 'submission-a',
      studentId: 'student-a',
      fileUrl: 'private/assignment-a/student-a/homework.pdf',
      assignment: { classId: 'class-a', subjectId: 'subject-a' },
    });
    getFile.mockResolvedValue({ fileName: 'homework.pdf', stream: { on: jest.fn().mockReturnThis(), pipe: jest.fn() } });
  });

  it('hides another student’s attachment and never reads it from storage', async () => {
    db.student.findUnique.mockResolvedValue({ id: 'student-b' });

    const res = await invoke('STUDENT', 'user-b');

    expect(res.code).toBe(404);
    expect(getFile).not.toHaveBeenCalled();
  });

  it('does not allow parent accounts to download submission attachments', async () => {
    const res = await invoke('PARENT', 'parent-a');

    expect(res.code).toBe(404);
    expect(getFile).not.toHaveBeenCalled();
    expect(db.student.findUnique).not.toHaveBeenCalled();
  });

  it('allows a student to download their own attachment through private no-store headers', async () => {
    db.student.findUnique.mockResolvedValue({ id: 'student-a' });
    const res = response();
    const stream = { on: jest.fn().mockReturnThis(), pipe: jest.fn() };
    getFile.mockResolvedValue({ fileName: 'homework.pdf', stream });

    await downloadSubmissionFile({
      user: { id: 'user-a', role: 'STUDENT' },
      params: { id: 'assignment-a', subId: 'submission-a' },
    } as any, res as any, jest.fn());

    expect(getFile).toHaveBeenCalledWith('private/assignment-a/student-a/homework.pdf');
    expect(res.headers['Content-Disposition']).toContain('homework.pdf');
    expect(res.headers['Cache-Control']).toBe('private, no-store');
    expect(stream.pipe).toHaveBeenCalledWith(res);
  });

  it('hides attachments from teachers who do not manage the class and subject', async () => {
    db.user.findUnique.mockResolvedValue({ role: 'TEACHER', teacher: { id: 'teacher-b' } });
    db.class.findUnique.mockResolvedValue({ teacherId: 'teacher-a' });
    db.timetableSlot.findFirst.mockResolvedValue(null);

    const res = await invoke('TEACHER');

    expect(res.code).toBe(404);
    expect(getFile).not.toHaveBeenCalled();
    expect(db.timetableSlot.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { classId: 'class-a', teacherId: 'teacher-b', subjectId: 'subject-a' },
    }));
  });
});
