'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, CalendarClock, CheckCircle2, CircleAlert, Clock3 } from 'lucide-react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';

type ParentAssignment = {
  id: string;
  title: string;
  description?: string | null;
  dueDate: string;
  totalPoints: number;
  submitted: boolean;
  subject?: { name?: string };
  mySubmission?: {
    submittedAt?: string | null;
    score?: number | null;
    feedback?: string | null;
  } | null;
};

function isOverdue(assignment: ParentAssignment) {
  return !assignment.submitted && new Date(assignment.dueDate).getTime() < Date.now();
}

export default function ParentChildAssignmentsPage() {
  const { studentId } = useParams<{ studentId: string }>();

  const { data: assignments = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['parent-child-assignments', studentId],
    queryFn: () => api.get(`/parent/children/${studentId}/assignments`).then(response => response.data.data as ParentAssignment[]),
    enabled: Boolean(studentId),
  });

  const { data: children = [] } = useQuery({
    queryKey: ['parent-children'],
    queryFn: () => api.get('/parent/children').then(response => response.data.data),
    enabled: Boolean(studentId),
    staleTime: 60_000,
  });

  const child = (children as any[]).find(item => item.id === studentId);

  return (
    <DashboardLayout
      title="Assignments"
      subtitle={child?.user?.name ? `Assignments for ${child.user.name}` : 'Assignments for your linked child'}
      allowedRoles={['PARENT', 'ADMIN']}
    >
      <div className="space-y-5">
        <Link href="/parent/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-violet-700 hover:text-violet-900">
          <ArrowLeft className="h-4 w-4" /> Back to Parent Portal
        </Link>

        {isLoading ? (
          <div className="card py-12 text-center text-sm text-gray-500">Loading assignments…</div>
        ) : isError ? (
          <div className="card py-10 text-center">
            <p role="alert" className="text-sm text-red-600">We couldn’t load these assignments. They may not be linked to your parent account.</p>
            <button className="btn-secondary mt-4" onClick={() => refetch()}>Try again</button>
          </div>
        ) : assignments.length ? (
          <section aria-label="Child assignments" className="card overflow-hidden !p-0">
            <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
              <div>
                <h2 className="font-semibold text-gray-900">All assignments</h2>
                <p className="mt-1 text-sm text-gray-500">{assignments.length} assignment{assignments.length === 1 ? '' : 's'}</p>
              </div>
              <BookOpen className="h-5 w-5 text-violet-500" />
            </div>
            <div className="divide-y">
              {assignments.map((assignment: ParentAssignment) => {
                const overdue = isOverdue(assignment);
                const status = assignment.submitted
                  ? { label: 'Submitted', className: 'bg-emerald-50 text-emerald-700', Icon: CheckCircle2 }
                  : overdue
                    ? { label: 'Overdue', className: 'bg-red-50 text-red-700', Icon: CircleAlert }
                    : { label: 'Not submitted', className: 'bg-amber-50 text-amber-700', Icon: Clock3 };

                return (
                  <article key={assignment.id} className="px-5 py-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <h3 className="font-semibold text-gray-900">{assignment.title}</h3>
                        <p className="mt-1 text-sm text-gray-500">
                          {assignment.subject?.name || 'Subject not listed'} · {assignment.totalPoints} points
                        </p>
                        {assignment.description && <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">{assignment.description}</p>}
                      </div>
                      <span className={`inline-flex w-fit flex-shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${status.className}`}>
                        <status.Icon className="h-3.5 w-3.5" />{status.label}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-gray-500">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarClock className="h-4 w-4 text-gray-400" />
                        Due {formatDate(assignment.dueDate)}
                      </span>
                      {assignment.submitted && assignment.mySubmission?.submittedAt && (
                        <span>Submitted {formatDate(assignment.mySubmission.submittedAt)}</span>
                      )}
                      {assignment.mySubmission?.score != null && (
                        <span className="font-medium text-gray-700">Score: {assignment.mySubmission.score}/{assignment.totalPoints}</span>
                      )}
                    </div>
                    {assignment.mySubmission?.feedback && (
                      <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-gray-600">
                        Teacher feedback: {assignment.mySubmission.feedback}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        ) : (
          <div className="card py-12 text-center">
            <BookOpen className="mx-auto h-10 w-10 text-gray-300" />
            <h2 className="mt-3 font-semibold text-gray-800">No assignments yet</h2>
            <p className="mt-1 text-sm text-gray-500">Assignments for this child’s class will appear here.</p>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
