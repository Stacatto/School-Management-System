'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, CheckCircle2, Clock3, CircleHelp, XCircle } from 'lucide-react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';

type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
type AttendanceRecord = { id: string; date: string; status: AttendanceStatus; note?: string | null };

const statusStyles: Record<AttendanceStatus, { label: string; className: string; Icon: typeof CheckCircle2 }> = {
  PRESENT: { label: 'Present', className: 'bg-emerald-50 text-emerald-700', Icon: CheckCircle2 },
  ABSENT: { label: 'Absent', className: 'bg-red-50 text-red-700', Icon: XCircle },
  LATE: { label: 'Late', className: 'bg-amber-50 text-amber-700', Icon: Clock3 },
  EXCUSED: { label: 'Excused', className: 'bg-blue-50 text-blue-700', Icon: CircleHelp },
};

export default function ParentChildAttendancePage() {
  const { studentId } = useParams<{ studentId: string }>();
  const { data: records = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['parent-child-attendance', studentId],
    queryFn: () => api.get(`/parent/children/${studentId}/attendance`).then(response => response.data.data as AttendanceRecord[]),
    enabled: Boolean(studentId),
  });
  const { data: children = [] } = useQuery({
    queryKey: ['parent-children'],
    queryFn: () => api.get('/parent/children').then(response => response.data.data),
    enabled: Boolean(studentId),
    staleTime: 60_000,
  });

  const child = (children as any[]).find(item => item.id === studentId);
  const counts = records.reduce((total: Record<AttendanceStatus, number>, record: AttendanceRecord) => {
    if (record.status in total) total[record.status] += 1;
    return total;
  }, { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 });

  return (
    <DashboardLayout
      title="Attendance History"
      subtitle={child?.user?.name ? `Attendance for ${child.user.name}` : 'Attendance records for your linked child'}
      allowedRoles={['PARENT', 'ADMIN']}
    >
      <div className="space-y-5">
        <Link href="/parent/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-violet-700 hover:text-violet-900">
          <ArrowLeft className="h-4 w-4" /> Back to Parent Portal
        </Link>

        {isLoading ? (
          <div className="card py-12 text-center text-sm text-gray-500">Loading attendance…</div>
        ) : isError ? (
          <div className="card py-10 text-center">
            <p role="alert" className="text-sm text-red-600">We couldn’t load this attendance history. It may not be linked to your parent account.</p>
            <button className="btn-secondary mt-4" onClick={() => refetch()}>Try again</button>
          </div>
        ) : (
          <>
            <section aria-label="Attendance totals" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(Object.keys(statusStyles) as AttendanceStatus[]).map(status => {
                const { label, className, Icon } = statusStyles[status];
                return (
                  <div key={status} className="card flex items-center gap-3">
                    <div className={`rounded-xl p-3 ${className}`}><Icon className="h-5 w-5" /></div>
                    <div><p className="text-xs text-gray-500">{label}</p><p className="text-xl font-bold text-gray-900">{counts[status]}</p></div>
                  </div>
                );
              })}
            </section>

            <section className="card overflow-hidden !p-0">
              <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
                <div>
                  <h2 className="font-semibold text-gray-900">Recent records</h2>
                  <p className="mt-1 text-sm text-gray-500">Showing the latest {records.length} record{records.length === 1 ? '' : 's'}.</p>
                </div>
                <CalendarDays className="h-5 w-5 text-violet-500" />
              </div>
              {records.length ? (
                <div className="divide-y">
                  {records.map((record: AttendanceRecord) => {
                    const { label, className, Icon } = statusStyles[record.status] || statusStyles.EXCUSED;
                    return (
                      <article key={record.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="font-medium text-gray-900">{formatDate(record.date)}</p>
                          {record.note && <p className="mt-1 text-sm text-gray-500">{record.note}</p>}
                        </div>
                        <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${className}`}>
                          <Icon className="h-3.5 w-3.5" />{label}
                        </span>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="px-5 py-12 text-center">
                  <CalendarDays className="mx-auto h-10 w-10 text-gray-300" />
                  <h3 className="mt-3 font-semibold text-gray-800">No attendance records yet</h3>
                  <p className="mt-1 text-sm text-gray-500">Records will appear here after the school marks attendance.</p>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
