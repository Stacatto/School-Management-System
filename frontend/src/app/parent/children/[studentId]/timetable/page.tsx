'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, CalendarDays, Clock3, MapPin, UserRound } from 'lucide-react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { api } from '@/lib/api';

type TimetableSlot = {
  id: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  room?: string | null;
  subject?: { name?: string };
  teacher?: { user?: { name?: string } };
};

const days = [
  { key: 'MONDAY', label: 'Monday' },
  { key: 'TUESDAY', label: 'Tuesday' },
  { key: 'WEDNESDAY', label: 'Wednesday' },
  { key: 'THURSDAY', label: 'Thursday' },
  { key: 'FRIDAY', label: 'Friday' },
  { key: 'SATURDAY', label: 'Saturday' },
];

export default function ParentChildTimetablePage() {
  const { studentId } = useParams<{ studentId: string }>();

  const { data: slots = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['parent-child-timetable', studentId],
    queryFn: () => api.get(`/parent/children/${studentId}/timetable`).then(response => response.data.data as TimetableSlot[]),
    enabled: Boolean(studentId),
  });

  const { data: children = [] } = useQuery({
    queryKey: ['parent-children'],
    queryFn: () => api.get('/parent/children').then(response => response.data.data),
    enabled: Boolean(studentId),
    staleTime: 60_000,
  });

  const child = (children as any[]).find(item => item.id === studentId);
  const slotsByDay = days.map(day => ({
    ...day,
    slots: slots
      .filter((slot: TimetableSlot) => slot.dayOfWeek === day.key)
      .sort((a: TimetableSlot, b: TimetableSlot) => a.startTime.localeCompare(b.startTime)),
  }));

  return (
    <DashboardLayout
      title="Class Timetable"
      subtitle={child?.user?.name ? `Weekly schedule for ${child.user.name}` : 'Weekly schedule for your linked child'}
      allowedRoles={['PARENT', 'ADMIN']}
    >
      <div className="space-y-5">
        <Link href="/parent/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-violet-700 hover:text-violet-900">
          <ArrowLeft className="h-4 w-4" />
          Back to Parent Portal
        </Link>

        {isLoading ? (
          <div className="card py-12 text-center text-sm text-gray-500">Loading timetable…</div>
        ) : isError ? (
          <div className="card py-10 text-center">
            <p role="alert" className="text-sm text-red-600">We couldn’t load this timetable. It may not be linked to your parent account.</p>
            <button className="btn-secondary mt-4" onClick={() => refetch()}>Try again</button>
          </div>
        ) : slots.length ? (
          <div className="space-y-4">
            {slotsByDay.map(day => (
              <section key={day.key} aria-label={day.label} className="card">
                <div className="mb-3 flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-violet-600" />
                  <h2 className="font-semibold text-gray-900">{day.label}</h2>
                  <span className="ml-auto rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-600">
                    {day.slots.length} {day.slots.length === 1 ? 'class' : 'classes'}
                  </span>
                </div>
                {day.slots.length ? (
                  <div className="divide-y">
                    {day.slots.map(slot => (
                      <article key={slot.id} className="flex flex-col gap-3 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <div className="rounded-xl bg-violet-50 p-2.5"><BookOpen className="h-4 w-4 text-violet-600" /></div>
                          <div className="min-w-0">
                            <h3 className="font-medium text-gray-900">{slot.subject?.name || 'Class period'}</h3>
                            <p className="mt-1 flex items-center gap-1.5 text-sm text-gray-500">
                              <UserRound className="h-3.5 w-3.5" />{slot.teacher?.user?.name || 'Teacher not listed'}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-gray-600 sm:pl-12">
                          <span className="inline-flex items-center gap-1.5"><Clock3 className="h-4 w-4 text-gray-400" />{slot.startTime}–{slot.endTime}</span>
                          {slot.room && <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4 text-gray-400" />{slot.room}</span>}
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="py-2 text-sm text-gray-400">No classes scheduled.</p>
                )}
              </section>
            ))}
          </div>
        ) : (
          <div className="card py-12 text-center">
            <CalendarDays className="mx-auto h-10 w-10 text-gray-300" />
            <h2 className="mt-3 font-semibold text-gray-800">No timetable available yet</h2>
            <p className="mt-1 text-sm text-gray-500">A schedule will appear here when the child is assigned to a class and periods are added.</p>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
