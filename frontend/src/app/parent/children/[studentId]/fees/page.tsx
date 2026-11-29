'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CalendarDays, CheckCircle2, Clock, DollarSign, Receipt } from 'lucide-react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { api } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';

type FeeAssignment = {
  id: string;
  feeId: string;
  amount: number;
  amountPaid: number;
  dueDate?: string | null;
  fee?: { name?: string; description?: string | null; academicYear?: string };
};

type FeePayment = {
  id: string;
  amount: number;
  status: string;
  method?: string | null;
  createdAt: string;
  fee?: { name?: string };
};

function getBalance(assignment: FeeAssignment) {
  return Math.max(0, Number(assignment.amount || 0) - Number(assignment.amountPaid || 0));
}

function getStatus(assignment: FeeAssignment) {
  const balance = getBalance(assignment);
  if (balance === 0) return { label: 'Paid', className: 'bg-green-50 text-green-700', Icon: CheckCircle2 };
  if (assignment.dueDate && new Date(assignment.dueDate).getTime() < Date.now()) {
    return { label: 'Overdue', className: 'bg-red-50 text-red-700', Icon: AlertTriangle };
  }
  if (Number(assignment.amountPaid || 0) > 0) return { label: 'Part paid', className: 'bg-blue-50 text-blue-700', Icon: Clock };
  return { label: 'Due', className: 'bg-amber-50 text-amber-700', Icon: Clock };
}

export default function ParentChildFeesPage() {
  const { studentId } = useParams<{ studentId: string }>();
  const [startingPaymentFor, setStartingPaymentFor] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  async function startOnlinePayment(assignment: FeeAssignment, provider: 'paypal' | 'flutterwave') {
    const amount = getBalance(assignment);
    if (!assignment.feeId || amount <= 0) return;
    setStartingPaymentFor(assignment.id);
    setPaymentError(null);
    try {
      const payload = { studentId, feeId: assignment.feeId, amount };
      if (provider === 'paypal') {
        const response = await api.post('/fees/payments/paypal/create', payload);
        const approvalUrl = response.data.data?.approvalUrl;
        if (!approvalUrl) throw new Error('PayPal did not return a checkout link.');
        window.location.assign(approvalUrl);
      } else {
        const response = await api.post('/fees/payments/flutterwave/init', payload);
        const paymentLink = response.data.data?.paymentLink;
        if (!paymentLink) throw new Error('Flutterwave did not return a checkout link.');
        window.location.assign(paymentLink);
      }
    } catch (error: any) {
      setPaymentError(error?.response?.data?.message || error?.message || 'Could not start the payment. Please try again.');
      setStartingPaymentFor(null);
    }
  }

  const { data: feeData, isLoading, isError, refetch } = useQuery({
    queryKey: ['parent-child-fees', studentId],
    queryFn: () => api.get(`/parent/children/${studentId}/fees`).then(response => response.data.data),
    enabled: Boolean(studentId),
  });

  const { data: children = [] } = useQuery({
    queryKey: ['parent-children'],
    queryFn: () => api.get('/parent/children').then(response => response.data.data),
    enabled: Boolean(studentId),
    staleTime: 60_000,
  });

  const child = (children as any[]).find(item => item.id === studentId);
  const assignments = (feeData?.assignments || []) as FeeAssignment[];
  const payments = (feeData?.payments || []) as FeePayment[];
  const totalAssigned = assignments.reduce((sum, assignment) => sum + Number(assignment.amount || 0), 0);
  const totalPaid = assignments.reduce((sum, assignment) => sum + Number(assignment.amountPaid || 0), 0);
  const totalDue = assignments.reduce((sum, assignment) => sum + getBalance(assignment), 0);

  return (
    <DashboardLayout
      title="Fees"
      subtitle={child?.user?.name ? `Fee account for ${child.user.name}` : 'Fee account for your linked child'}
      allowedRoles={['PARENT', 'ADMIN']}
    >
      <div className="space-y-5">
        <p className="text-xs text-gray-500">Online checkout is processed in USD by the selected payment provider. Your balance changes only after payment verification.</p>
        {paymentError && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{paymentError}</p>}
        <Link href="/parent/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-violet-700 hover:text-violet-900">
          <ArrowLeft className="h-4 w-4" />
          Back to Parent Portal
        </Link>

        {isLoading ? (
          <div className="card py-12 text-center text-sm text-gray-500">Loading fee details…</div>
        ) : isError ? (
          <div className="card py-10 text-center">
            <p role="alert" className="text-sm text-red-600">We couldn’t load this fee account. It may not be linked to your parent account.</p>
            <button className="btn-secondary mt-4" onClick={() => refetch()}>Try again</button>
          </div>
        ) : (
          <>
            <section aria-label="Fee totals" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="card flex items-center gap-3">
                <div className="rounded-xl bg-violet-50 p-3"><Receipt className="h-5 w-5 text-violet-600" /></div>
                <div><p className="text-xs text-gray-500">Assigned</p><p className="text-xl font-bold text-gray-900">{formatCurrency(totalAssigned)}</p></div>
              </div>
              <div className="card flex items-center gap-3">
                <div className="rounded-xl bg-green-50 p-3"><CheckCircle2 className="h-5 w-5 text-green-600" /></div>
                <div><p className="text-xs text-gray-500">Paid</p><p className="text-xl font-bold text-gray-900">{formatCurrency(totalPaid)}</p></div>
              </div>
              <div className="card flex items-center gap-3">
                <div className={`rounded-xl p-3 ${totalDue > 0 ? 'bg-amber-50' : 'bg-green-50'}`}>
                  <DollarSign className={`h-5 w-5 ${totalDue > 0 ? 'text-amber-600' : 'text-green-600'}`} />
                </div>
                <div><p className="text-xs text-gray-500">Balance due</p><p className="text-xl font-bold text-gray-900">{formatCurrency(totalDue)}</p></div>
              </div>
            </section>

            <section className="card">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-gray-900">Assigned fees</h2>
                  <p className="mt-1 text-sm text-gray-500">Charges recorded for {child?.user?.name || 'this student'}.</p>
                </div>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">{assignments.length}</span>
              </div>
              {assignments.length ? (
                <div className="divide-y">
                  {assignments.map(assignment => {
                    const status = getStatus(assignment);
                    const StatusIcon = status.Icon;
                    return (
                      <article key={assignment.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <h3 className="font-medium text-gray-900">{assignment.fee?.name || 'School fee'}</h3>
                          {assignment.fee?.description && <p className="mt-1 text-sm text-gray-500">{assignment.fee.description}</p>}
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-500">
                            {assignment.fee?.academicYear && <span>{assignment.fee.academicYear}</span>}
                            {assignment.dueDate && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />Due {formatDate(assignment.dueDate)}</span>}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-4 sm:justify-end">
                          <div className="text-left sm:text-right">
                            <p className="font-semibold text-gray-900">{formatCurrency(Number(assignment.amount || 0))}</p>
                            <p className="text-xs text-gray-500">{formatCurrency(getBalance(assignment))} remaining</p>
                          </div>
                          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${status.className}`}>
                            <StatusIcon className="h-3.5 w-3.5" />{status.label}
                          </span>
                          {getBalance(assignment) > 0 && (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="btn-secondary text-xs"
                                disabled={startingPaymentFor === assignment.id}
                                onClick={() => startOnlinePayment(assignment, 'paypal')}
                              >
                                {startingPaymentFor === assignment.id ? 'Opening…' : 'Pay with PayPal'}
                              </button>
                              <button
                                type="button"
                                className="btn-primary text-xs"
                                disabled={startingPaymentFor === assignment.id}
                                onClick={() => startOnlinePayment(assignment, 'flutterwave')}
                              >
                                {startingPaymentFor === assignment.id ? 'Opening…' : 'Pay with Flutterwave'}
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl bg-gray-50 py-8 text-center text-sm text-gray-500">No fees have been assigned to this student.</p>
              )}
            </section>

            <section className="card">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-gray-900">Payment history</h2>
                  <p className="mt-1 text-sm text-gray-500">Recorded payments and their current status.</p>
                </div>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">{payments.length}</span>
              </div>
              {payments.length ? (
                <div className="divide-y">
                  {payments.map(payment => (
                    <article key={payment.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="font-medium text-gray-900">{payment.fee?.name || 'Fee payment'}</p>
                        <p className="mt-1 text-xs text-gray-500">{payment.createdAt ? formatDate(payment.createdAt) : 'Date unavailable'}{payment.method ? ` · ${payment.method.replace(/_/g, ' ')}` : ''}</p>
                      </div>
                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${payment.status === 'PAID' ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
                          {payment.status === 'PAID' ? 'Paid' : payment.status === 'PENDING' ? 'Pending' : payment.status}
                        </span>
                        <span className="font-semibold text-gray-900">{formatCurrency(Number(payment.amount || 0))}</span>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl bg-gray-50 py-8 text-center text-sm text-gray-500">No payments recorded yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
