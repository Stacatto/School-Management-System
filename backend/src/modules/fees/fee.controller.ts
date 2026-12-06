import { Response, NextFunction } from 'express';
import Stripe from 'stripe';
import { Prisma } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { AuthRequest } from '../../middleware/auth';
import prisma from '../../config/database';
import { sendSuccess, sendError } from '../../utils/apiResponse';
import { notifyUsers } from '../../utils/inAppNotifications';
import { getIO } from '../../config/socket';
import {
  initFlutterwavePayment,
  verifyFlutterwavePayment,
  verifyFlutterwavePaymentByReference,
} from '../../utils/payments';

const SCHOOL_CURRENCY = 'NGN';

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY not configured');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

export async function list(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const fees = await prisma.fee.findMany({ orderBy: { createdAt: 'desc' } });
    return sendSuccess(res, fees);
  } catch (err) { next(err); }
}

export async function listAssignments(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const assignments = await prisma.feeAssignment.findMany({
      include: {
        fee: true,
        student: { include: { user: { select: { name: true, email: true } }, class: true } },
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });
    return sendSuccess(res, assignments);
  } catch (err) { next(err); }
}

export async function listMyAssignments(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const student = await prisma.student.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
    if (!student) return sendSuccess(res, []);
    const assignments = await prisma.feeAssignment.findMany({
      where: { studentId: student.id },
      include: { fee: true, payments: { where: { status: 'PAID' }, select: { amount: true, createdAt: true, method: true } } },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });
    return sendSuccess(res, assignments);
  } catch (err) { next(err); }
}

export async function assignFee(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { feeId, studentIds } = req.body;
    if (typeof feeId !== 'string' || !feeId || !Array.isArray(studentIds) || studentIds.length === 0 || studentIds.some((id: unknown) => typeof id !== 'string' || !id)) {
      return sendError(res, 'Choose a fee and at least one student', 400);
    }

    const uniqueStudentIds = [...new Set<string>(studentIds)];
    const [fee, students] = await Promise.all([
      prisma.fee.findUnique({ where: { id: feeId } }),
      prisma.student.findMany({ where: { id: { in: uniqueStudentIds } }, select: { id: true, userId: true, guardians: { select: { parentUserId: true } } } }),
    ]);
    if (!fee) return sendError(res, 'Fee structure not found', 404);
    if (students.length !== uniqueStudentIds.length) return sendError(res, 'One or more students could not be found', 400);

    const assignments = await prisma.$transaction(uniqueStudentIds.map(studentId =>
      prisma.feeAssignment.upsert({
        where: { feeId_studentId: { feeId, studentId } },
        update: {},
        create: { feeId, studentId, amount: fee.amount, dueDate: fee.dueDate },
      })
    ));
    const parents = [...new Set(students.flatMap(student => student.guardians.map(guardian => guardian.parentUserId)))];
    await notifyUsers([...students.map(student => student.userId), ...parents], 'Fee assigned', `${fee.name} has been assigned to your account.`, 'fees');
    return sendSuccess(res, assignments, `Fee assigned to ${assignments.length} student${assignments.length === 1 ? '' : 's'}`, 201);
  } catch (err) { next(err); }
}

async function lockFeeAssignment(tx: Prisma.TransactionClient, assignmentId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM fee_assignments WHERE id = ${assignmentId} FOR UPDATE`;
  return rows.length === 1;
}

export async function removeAssignment(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await prisma.$transaction(async tx => {
      const locked = await lockFeeAssignment(tx, req.params.id);
      if (!locked) return { error: 'not-found' as const };
      const assignment = await tx.feeAssignment.findUnique({ where: { id: req.params.id }, select: { id: true, amountPaid: true } });
      if (!assignment) return { error: 'not-found' as const };
      const pending = await tx.feePayment.aggregate({
        where: { feeAssignmentId: assignment.id, status: 'PENDING' },
        _sum: { amount: true },
      });
      if (assignment.amountPaid > 0 || Number(pending._sum.amount || 0) > 0) return { error: 'in-use' as const };
      await tx.feeAssignment.delete({ where: { id: assignment.id } });
      return { error: null };
    });
    if (result.error === 'not-found') return sendError(res, 'Fee assignment not found', 404);
    if (result.error === 'in-use') return sendError(res, 'A fee assignment with paid or pending payments cannot be removed', 409);
    return sendSuccess(res, null, 'Fee assignment removed');
  } catch (err) { next(err); }
}

export async function recordAssignmentPayment(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const amount = Number(req.body.amount);
    const method = req.body.method;
    if (!Number.isFinite(amount) || amount <= 0) return sendError(res, 'Enter a payment amount greater than zero', 400);
    if (!['CASH', 'BANK_TRANSFER', 'MOBILE_MONEY'].includes(method)) return sendError(res, 'Choose a supported payment method', 400);

    const result = await prisma.$transaction(async tx => {
      const locked = await lockFeeAssignment(tx, req.params.id);
      if (!locked) return { error: 'not-found' as const };
      const assignment = await tx.feeAssignment.findUnique({ where: { id: req.params.id }, include: { fee: true, student: { select: { id: true, userId: true } } } });
      if (!assignment) return { error: 'not-found' as const };
      const pending = await tx.feePayment.aggregate({
        where: { feeAssignmentId: assignment.id, status: 'PENDING' },
        _sum: { amount: true },
      });
      const available = assignment.amount - assignment.amountPaid - Number(pending._sum.amount || 0);
      if (Math.round(amount * 100) > Math.round(available * 100)) return { error: 'reserved' as const };

      await tx.feeAssignment.update({
        where: { id: assignment.id },
        data: { amountPaid: { increment: amount } },
      });
      const payment = await tx.feePayment.create({
        data: { studentId: assignment.studentId, feeId: assignment.feeId, feeAssignmentId: assignment.id, amount, method, status: 'PAID' },
        include: { student: { include: { user: { select: { name: true } } } }, fee: true },
      });
      return { payment, assignment: { ...assignment, amountPaid: assignment.amountPaid + amount } };
    });

    if ('error' in result) {
      if (result.error === 'not-found') return sendError(res, 'Fee assignment not found', 404);
      return sendError(res, 'That amount is already reserved by a pending online checkout. Reconcile the checkout before recording another payment.', 409);
    }
    return sendSuccess(res, result, 'Payment recorded');
  } catch (err) { next(err); }
}

export async function create(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { name, amount, dueDate, description, academicYear } = req.body;
    const parsedAmount = Number(amount);
    const parsedDueDate = dueDate ? new Date(dueDate) : null;
    if (typeof name !== 'string' || !name.trim()) return sendError(res, 'Enter a fee name', 400);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return sendError(res, 'Fee amount must be greater than zero', 400);
    if (dueDate && Number.isNaN(parsedDueDate!.getTime())) return sendError(res, 'Choose a valid due date', 400);
    if (typeof academicYear !== 'string' || !academicYear.trim()) return sendError(res, 'Enter the academic year', 400);
    const fee = await prisma.fee.create({
      data: { name: name.trim(), amount: parsedAmount, dueDate: parsedDueDate, description: typeof description === 'string' ? description.trim() || null : null, academicYear: academicYear.trim() },
    });
    return sendSuccess(res, fee, 'Fee structure created', 201);
  } catch (err) { next(err); }
}

export async function update(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { name, amount, dueDate, description, academicYear } = req.body;
    const parsedAmount = Number(amount);
    const parsedDueDate = dueDate ? new Date(dueDate) : null;
    if (typeof name !== 'string' || !name.trim()) return sendError(res, 'Enter a fee name', 400);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return sendError(res, 'Fee amount must be greater than zero', 400);
    if (dueDate && Number.isNaN(parsedDueDate!.getTime())) return sendError(res, 'Choose a valid due date', 400);
    if (typeof academicYear !== 'string' || !academicYear.trim()) return sendError(res, 'Enter the academic year', 400);
    const fee = await prisma.fee.update({
      where: { id: req.params.id },
      data: { name: name.trim(), amount: parsedAmount, dueDate: parsedDueDate, description: typeof description === 'string' ? description.trim() || null : null, academicYear: academicYear.trim() },
    });
    return sendSuccess(res, fee, 'Fee structure updated');
  } catch (err) { next(err); }
}

export async function listPayments(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const payments = await prisma.feePayment.findMany({
      include: { student: true, fee: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return sendSuccess(res, payments);
  } catch (err) { next(err); }
}

export async function listMyPayments(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const student = await prisma.student.findUnique({
      where: { userId: req.user!.id },
      select: { id: true },
    });
    if (!student) return sendSuccess(res, []);

    const payments = await prisma.feePayment.findMany({
      where: { studentId: student.id },
      include: { fee: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, payments);
  } catch (err) { next(err); }
}

export async function recordPayment(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { studentId, feeId, amount, method } = req.body;

    let stripePaymentIntentId: string | undefined;
    if (method === 'STRIPE') {
      const intent = await getStripe().paymentIntents.create({
        amount: Math.round(amount * 100),
        currency: SCHOOL_CURRENCY.toLowerCase(),
        metadata: { studentId, feeId },
      });
      stripePaymentIntentId = intent.id;
    }

    const payment = await prisma.feePayment.create({
      data: { studentId, feeId, amount, method, stripePaymentIntentId, status: method === 'STRIPE' ? 'PENDING' : 'PAID' },
      include: { student: true },
    });

    try { getIO().to(`user:${studentId}`).emit('fee:payment', payment); } catch { /* socket not init */ }

    return sendSuccess(res, payment, 'Payment recorded', 201);
  } catch (err) { next(err); }
}

export async function stripeWebhook(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const sig = req.headers['stripe-signature'] as string;
    const event = getStripe().webhooks.constructEvent(
      (req as any).rawBody,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!
    );

    if (event.type === 'payment_intent.succeeded') {
      const intent = event.data.object as Stripe.PaymentIntent;
      const payment = await prisma.feePayment.findFirst({
        where: { stripePaymentIntentId: intent.id },
        select: { id: true, amount: true },
      });
      if (payment && intent.currency === SCHOOL_CURRENCY.toLowerCase() && intent.amount_received === Math.round(payment.amount * 100)) {
        await settleOnlineFeePayment(payment.id);
      }
    }

    return res.json({ received: true });
  } catch (err) { next(err); }
}

// ─── Student and parent online fee payments ────────────────────────────────

type PayableAssignmentResult =
  | { ok: false; error: string; status: number }
  | { ok: true; assignment: { id: string; amount: number; amountPaid: number } };

async function getPayableAssignment(req: AuthRequest, studentId: string, feeId: string, amount: number): Promise<PayableAssignmentResult> {
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Enter a payment amount greater than zero', status: 400 };
  if (req.user!.role !== 'STUDENT' && req.user!.role !== 'PARENT') return { ok: false, error: 'Only the student or linked parent can pay this fee', status: 403 };

  const student = req.user!.role === 'STUDENT'
    ? await prisma.student.findUnique({ where: { userId: req.user!.id }, select: { id: true } })
    : req.user!.email
      ? await prisma.student.findFirst({ where: { id: studentId, guardians: { some: { parentUserId: req.user!.id } } }, select: { id: true } })
      : null;
  if (!student || student.id !== studentId) return { ok: false, error: 'You cannot pay fees for this student', status: 403 };

  const assignment = await prisma.feeAssignment.findUnique({
    where: { feeId_studentId: { feeId, studentId } },
    select: { id: true, amount: true, amountPaid: true },
  });
  if (!assignment) return { ok: false, error: 'No matching fee is assigned to this student', status: 404 };

  const remaining = Math.max(0, assignment.amount - assignment.amountPaid);
  if (Math.round(amount * 100) > Math.round(remaining * 100)) {
    return { ok: false, error: 'Payment exceeds the remaining fee balance', status: 409 };
  }
  return { ok: true, assignment };
}

async function canPayForStudent(req: AuthRequest, studentId: string) {
  if (req.user!.role === 'STUDENT') {
    const student = await prisma.student.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
    return student?.id === studentId;
  }
  if (req.user!.role === 'PARENT' && req.user!.email) {
    const student = await prisma.student.findFirst({ where: { id: studentId, guardians: { some: { parentUserId: req.user!.id } }, }, select: { id: true } });
    return Boolean(student);
  }
  return false;
}

async function settleOnlineFeePayment(paymentId: string) {
  return prisma.$transaction(async tx => {
    const payment = await tx.feePayment.findUnique({
      where: { id: paymentId },
      select: { id: true, amount: true, status: true, feeAssignmentId: true },
    });
    if (!payment || payment.status === 'PAID') return false;

    let assignment: { amount: number; amountPaid: number } | null = null;
    if (payment.feeAssignmentId) {
      const locked = await lockFeeAssignment(tx, payment.feeAssignmentId);
      if (!locked) throw new Error('Fee assignment for verified payment was not found');
      assignment = await tx.feeAssignment.findUnique({
        where: { id: payment.feeAssignmentId },
        select: { amount: true, amountPaid: true },
      });
      if (!assignment) throw new Error('Fee assignment for verified payment was not found');
      const otherPending = await tx.feePayment.aggregate({
        where: { feeAssignmentId: payment.feeAssignmentId, status: 'PENDING', id: { not: payment.id } },
        _sum: { amount: true },
      });
      const reserved = Number(otherPending._sum.amount || 0);
      if (Math.round((assignment.amountPaid + payment.amount + reserved) * 100) > Math.round(assignment.amount * 100)) {
        throw new Error('Verified payment exceeds the unreserved fee balance');
      }
    }

    const claimed = await tx.feePayment.updateMany({
      where: { id: payment.id, status: 'PENDING' },
      data: { status: 'PAID' },
    });
    if (claimed.count !== 1) return false;

    if (payment.feeAssignmentId && assignment) {
      await tx.feeAssignment.update({
        where: { id: payment.feeAssignmentId },
        data: { amountPaid: { increment: payment.amount } },
      });
    }
    return true;
  });
}

export async function createPayPalOrder(_req: AuthRequest, res: Response, _next: NextFunction) {
  return sendError(res, 'PayPal checkout is unavailable for NGN school fees. Use Flutterwave for naira payments.', 409);
}

export async function capturePayPalOrder(_req: AuthRequest, res: Response, _next: NextFunction) {
  return sendError(res, 'PayPal checkout is unavailable for NGN school fees. Use Flutterwave for naira payments.', 409);
}

async function reconcileExpiredFlutterwavePayments(assignmentId: string) {
  const expiredBefore = new Date(Date.now() - 30 * 60 * 1000);
  const pendingPayments = await prisma.feePayment.findMany({
    where: { feeAssignmentId: assignmentId, method: 'FLUTTERWAVE', status: 'PENDING', createdAt: { lte: expiredBefore } },
    select: { id: true, amount: true, flutterwaveRef: true },
  });

  for (const payment of pendingPayments) {
    if (!payment.flutterwaveRef) continue;
    try {
      const verified = await verifyFlutterwavePaymentByReference(payment.flutterwaveRef);
      if (verified.tx_ref !== payment.flutterwaveRef) continue;
      if (verified.status === 'successful') {
        if (
          verified.currency !== SCHOOL_CURRENCY ||
          Math.round(Number(verified.amount) * 100) !== Math.round(payment.amount * 100)
        ) continue;
        await prisma.feePayment.updateMany({
          where: { id: payment.id, status: 'PENDING' },
          data: { transactionRef: String(verified.id) },
        });
        await settleOnlineFeePayment(payment.id);
      } else if (verified.status === 'failed' || verified.status === 'cancelled') {
        await prisma.feePayment.updateMany({
          where: { id: payment.id, status: 'PENDING' },
          data: { status: 'FAILED' },
        });
      }
    } catch {
      // Keep the reservation when Flutterwave cannot confirm a final state.
    }
  }
}

async function reserveOnlineFeePayment(input: {
  assignmentId: string;
  studentId: string;
  feeId: string;
  amount: number;
  method: 'FLUTTERWAVE';
  txRef: string;
}) {
  return prisma.$transaction(async tx => {
    const locked = await lockFeeAssignment(tx, input.assignmentId);
    if (!locked) return { error: 'not-found' as const };
    const assignment = await tx.feeAssignment.findUnique({
      where: { id: input.assignmentId },
      select: { amount: true, amountPaid: true },
    });
    if (!assignment) return { error: 'not-found' as const };
    const pending = await tx.feePayment.aggregate({
      where: { feeAssignmentId: input.assignmentId, status: 'PENDING' },
      _sum: { amount: true },
    });
    const remaining = assignment.amount - assignment.amountPaid - Number(pending._sum.amount || 0);
    if (Math.round(input.amount * 100) > Math.round(remaining * 100)) return { error: 'reserved' as const };

    const payment = await tx.feePayment.create({
      data: {
        studentId: input.studentId,
        feeId: input.feeId,
        amount: input.amount,
        method: input.method,
        flutterwaveRef: input.txRef,
        feeAssignmentId: input.assignmentId,
        status: 'PENDING',
      },
      select: { id: true },
    });
    return { error: null, payment };
  });
}

export async function initFlutterwave(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { studentId, feeId } = req.body;
    const amount = Number(req.body.amount);
    if (typeof studentId !== 'string' || !studentId || typeof feeId !== 'string' || !feeId) {
      return sendError(res, 'Choose a student and assigned fee', 400);
    }
    let payable = await getPayableAssignment(req, studentId, feeId, amount);
    if ('error' in payable) return sendError(res, payable.error, payable.status);
    await reconcileExpiredFlutterwavePayments(payable.assignment.id);
    payable = await getPayableAssignment(req, studentId, feeId, amount);
    if ('error' in payable) return sendError(res, payable.error, payable.status);

    const payer = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { email: true, name: true, phone: true },
    });
    if (!payer) return sendError(res, 'Payment account not found', 404);
    if (!process.env.FRONTEND_URL) return sendError(res, 'Payment checkout is not configured', 503);

    const txRef = `SMS-${uuidv4()}`;
    const reservation = await reserveOnlineFeePayment({
      assignmentId: payable.assignment.id, studentId, feeId, amount, method: 'FLUTTERWAVE', txRef,
    });
    if (reservation.error === 'not-found') return sendError(res, 'Fee assignment not found', 404);
    if (reservation.error === 'reserved') {
      return sendError(res, 'A checkout for this fee is already pending. Complete it in its original Flutterwave tab, or wait up to 30 minutes for an abandoned checkout to expire before refreshing and trying again.', 409);
    }

    try {
      const result = await initFlutterwavePayment({
        amount, currency: SCHOOL_CURRENCY, email: payer.email, name: payer.name, phone: payer.phone || undefined, txRef,
        redirectUrl: `${process.env.FRONTEND_URL}/fees/verify?provider=flutterwave&studentId=${encodeURIComponent(studentId)}`,
        meta: { studentId, feeId, feeAssignmentId: payable.assignment.id },
        sessionDuration: 30,
      });
      return sendSuccess(res, { paymentLink: result.link, txRef });
    } catch (err) {
      await prisma.feePayment.updateMany({
        where: { id: reservation.payment.id, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
      throw err;
    }
  } catch (err) { next(err); }
}

export async function verifyFlutterwave(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const transactionId = req.query.transactionId ?? req.query.transaction_id;
    const txRef = req.query.txRef ?? req.query.tx_ref;
    if ((!transactionId || typeof transactionId !== 'string') && (!txRef || typeof txRef !== 'string')) {
      return sendError(res, 'Payment transaction is required', 400);
    }
    const result = typeof transactionId === 'string'
      ? await verifyFlutterwavePayment(transactionId)
      : await verifyFlutterwavePaymentByReference(txRef as string);

    const payment = typeof result.tx_ref === 'string'
      ? await prisma.feePayment.findFirst({
          where: { flutterwaveRef: result.tx_ref },
          select: { id: true, studentId: true, amount: true, status: true, createdAt: true },
        })
      : null;
    if (!payment) return sendError(res, 'Payment record not found', 404);
    if (!(await canPayForStudent(req, payment.studentId))) return sendError(res, 'You cannot verify this payment', 403);
    if (result.tx_ref !== txRef && typeof txRef === 'string') return sendError(res, 'Payment reference could not be verified', 402);

    if (result.status !== 'successful') {
      if (result.status === 'failed' || result.status === 'cancelled') {
        const expired = Date.now() - payment.createdAt.getTime() >= 30 * 60 * 1000;
        if (expired) {
          await prisma.feePayment.updateMany({
            where: { id: payment.id, status: 'PENDING' },
            data: { status: 'FAILED' },
          });
        }
        return sendSuccess(res, { status: 'FAILED' }, 'Flutterwave did not complete this payment');
      }
      return sendSuccess(res, { status: 'PENDING' }, 'Payment is still processing');
    }

    if (
      result.currency !== SCHOOL_CURRENCY ||
      Math.round(Number(result.amount) * 100) !== Math.round(payment.amount * 100)
    ) return sendError(res, 'Payment amount could not be verified', 402);

    await prisma.feePayment.updateMany({
      where: { id: payment.id, status: 'PENDING' },
      data: { transactionRef: String(result.id) },
    });
    await settleOnlineFeePayment(payment.id);
    return sendSuccess(res, { status: 'PAID' }, 'Payment verified');
  } catch (err) { next(err); }
}

export async function getStatement(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (req.user!.role !== 'ADMIN') {
      const student = await prisma.student.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
      if (!student || student.id !== req.params.studentId) return sendError(res, 'Not authorized to view this statement', 403);
    }
    const payments = await prisma.feePayment.findMany({
      where: { studentId: req.params.studentId },
      include: { fee: true },
      orderBy: { createdAt: 'desc' },
    });
    const totalPaid = payments.filter(p => p.status === 'PAID').reduce((s, p) => s + p.amount, 0);
    const totalPending = payments.filter(p => p.status === 'PENDING').reduce((s, p) => s + p.amount, 0);
    return sendSuccess(res, { payments, totalPaid, totalPending });
  } catch (err) { next(err); }
}
