'use client';

import { FormEvent, useCallback, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ColumnDef } from '@tanstack/react-table';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { DataTable } from '@/components/ui/DataTable';
import { studentsAPI, classesAPI } from '@/lib/api';
import { Plus, Edit, Trash2, UserCheck, UserX, CheckCircle, Clock, XCircle, Link2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/authStore';

type Student = {
  id: string;
  admissionNo: string;
  enrolledAt: string;
  parentName?: string;
  gender?: string;
  user?: { name?: string; email?: string };
  class?: { name?: string };
  feePayments?: { status: string }[];
};

const EMPTY_FORM = { name: '', email: '', password: '', admissionNo: '', classId: '', parentName: '', parentPhone: '' };

export default function StudentsPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [guardianInviteStudent, setGuardianInviteStudent] = useState<Student | null>(null);
  const [guardianEmail, setGuardianEmail] = useState('');
  const [guardianInviteUrl, setGuardianInviteUrl] = useState('');
  const [guardianInviteLoading, setGuardianInviteLoading] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['students-all', user?.id],
    queryFn: () => studentsAPI.list({ limit: 500 }).then(r => r.data),
    enabled: !!user?.id,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => studentsAPI.delete(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['students-all', user?.id] }); toast.success('Student removed'); },
    onError: () => toast.error('Failed to delete'),
  });

  const createMutation = useMutation({
    mutationFn: (body: typeof form) => studentsAPI.create(body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students-all', user?.id] });
      toast.success('Student added');
      setShowAdd(false);
      setForm(EMPTY_FORM);
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || 'Failed to add student'),
  });

  const updateMutation = useMutation({
    mutationFn: (body: typeof form) => studentsAPI.update(editingStudent!.id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students-all', user?.id] });
      toast.success('Student updated');
      setShowAdd(false);
      setEditingStudent(null);
      setForm(EMPTY_FORM);
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || 'Failed to update student'),
  });

  const openGuardianInvite = useCallback((student: Student) => {
    setGuardianInviteStudent(student);
    setGuardianEmail('');
    setGuardianInviteUrl('');
  }, []);

  const submitGuardianInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!guardianInviteStudent) return;
    const email = guardianEmail.trim();
    try {
      setGuardianInviteLoading(true);
      const response = await studentsAPI.inviteGuardian(guardianInviteStudent.id, email);
      const invitationUrl = response.data.data?.acceptUrl;
      if (invitationUrl) {
        setGuardianInviteUrl(invitationUrl);
        toast.success('Guardian invitation created');
      } else toast.error('Invitation created, but no link was returned');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Could not create guardian invitation');
    } finally { setGuardianInviteLoading(false); }
  };

  const openEdit = useCallback((student: Student) => {
    setEditingStudent(student);
    studentsAPI.get(student.id).then(({ data: response }) => {
      const current = response.data;
      setForm({ name: current.user?.name || '', email: current.user?.email || '', password: '', admissionNo: current.admissionNo || '', classId: current.classId || '', parentName: current.parentName || '', parentPhone: current.parentPhone || '' });
      setShowAdd(true);
    }).catch(() => toast.error('Could not load this student'));
  }, []);

  const { data: classesData } = useQuery({
    queryKey: ['classes', user?.id],
    queryFn: () => classesAPI.list().then(r => r.data.data?.data ?? r.data.data ?? []),
    enabled: !!user?.id,
  });

  const students: Student[] = data?.data || [];

  const columns = useMemo<ColumnDef<Student, any>[]>(() => {
    const allColumns: ColumnDef<Student, any>[] = [
    {
      accessorFn: row => row.user?.name,
      id: 'name',
      header: 'Student',
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-sm font-bold flex-shrink-0">
            {row.original.user?.name?.[0] || '?'}
          </div>
          <div>
            <p className="font-medium text-gray-900 text-sm">{row.original.user?.name || '—'}</p>
            {user?.role === 'ADMIN' && <p className="text-xs text-gray-400">{row.original.user?.email}</p>}
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'admissionNo',
      header: 'Admission No.',
      cell: ({ getValue }) => <span className="font-mono text-sm text-gray-600">{getValue()}</span>,
    },
    {
      accessorFn: row => row.class?.name,
      id: 'class',
      header: 'Class',
      cell: ({ getValue }) => {
        const v = getValue() as string;
        return v ? <span className="badge badge-blue text-xs">{v}</span> : <span className="text-gray-300 text-sm">—</span>;
      },
    },
    {
      accessorKey: 'parentName',
      header: 'Parent / Guardian',
      cell: ({ getValue }) => <span className="text-sm text-gray-600">{(getValue() as string) || '—'}</span>,
    },
    {
      accessorKey: 'enrolledAt',
      header: 'Enrolled',
      cell: ({ getValue }) => <span className="text-sm text-gray-500">{formatDate(getValue() as string)}</span>,
    },
    {
      id: 'feeStatus',
      header: 'Fee Status',
      enableSorting: false,
      cell: ({ row }) => {
        const payments = row.original.feePayments ?? [];
        const hasPending = payments.some(p => p.status === 'PENDING');
        const hasPaid    = payments.some(p => p.status === 'PAID');
        if (payments.length === 0) return <span className="text-xs text-gray-300 font-medium">Not Applied</span>;
        if (hasPending) return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
            <Clock className="w-3 h-3" /> Pending
          </span>
        );
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle className="w-3 h-3" /> Paid
          </span>
        );
      },
    },
    {
      id: 'registration',
      header: 'Registration',
      enableSorting: false,
      cell: ({ row }) => {
        const enrolled = !!row.original.enrolledAt;
        const hasClass = !!row.original.class?.name;
        if (!enrolled) return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
            <XCircle className="w-3 h-3" /> Inactive
          </span>
        );
        return (
          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
            <CheckCircle className="w-3 h-3" /> {hasClass ? 'Approved' : 'Enrolled'}
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex items-center gap-0.5 justify-end">
          <button title="Edit" onClick={() => openEdit(row.original)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-blue-600 transition-colors">
            <Edit className="w-4 h-4" />
          </button>
          {user?.role === 'ADMIN' && <button type="button" title="Invite guardian" aria-label={`Invite guardian for ${row.original.user?.name || 'student'}`} onClick={() => openGuardianInvite(row.original)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-50 transition-colors">
            <Link2 className="w-4 h-4" /> <span>Invite</span>
          </button>}
          <button
            title="Delete"
            onClick={() => { if (confirm(`Remove ${row.original.user?.name}?`)) deleteMutation.mutate(row.original.id); }}
            className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-600 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ),
    },
    ];
    return user?.role === 'ADMIN'
      ? allColumns
      : allColumns.filter(column => !['feeStatus', 'actions', 'parentName'].includes(column.id || ''));
  }, [deleteMutation, openEdit, openGuardianInvite, user?.role]);

  const active = students.length;
  const classes = [...new Set(students.map(s => s.class?.name).filter(Boolean))].length;

  return (
    <>
    <DashboardLayout title="Students" allowedRoles={['ADMIN', 'TEACHER']}>
      <div className="space-y-5">
        {/* Quick stats */}
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Total Students', value: active, icon: UserCheck, color: 'text-indigo-600', bg: 'bg-indigo-50' },
            { label: 'Classes',        value: classes, icon: UserX, color: 'text-violet-600', bg: 'bg-violet-50' },
            { label: 'New This Month', value: students.filter(s => {
              const d = new Date(s.enrolledAt);
              const now = new Date();
              return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
            }).length, icon: Edit, color: 'text-green-600', bg: 'bg-green-50' },
          ].map(card => {
            const Icon = card.icon;
            return (
              <div key={card.label} className="card flex items-center gap-4 !py-4">
                <div className={`w-10 h-10 rounded-xl ${card.bg} flex items-center justify-center flex-shrink-0`}>
                  <Icon className={`w-5 h-5 ${card.color}`} />
                </div>
                <div>
                  <p className="text-xl font-bold text-gray-900 tabular-nums">{card.value}</p>
                  <p className="text-xs text-gray-500">{card.label}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* DataTable */}
        <div className="card">
          <DataTable
            data={students}
            columns={columns}
            searchPlaceholder="Search by name, email, class…"
            pageSize={15}
            isLoading={isLoading}
            toolbar={
              <button className="btn-primary flex items-center gap-2 text-sm" onClick={() => setShowAdd(true)}>
                <Plus className="w-4 h-4" /> Add Student
              </button>
            }
          />
        </div>
      </div>
    </DashboardLayout>

    {showAdd && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
        <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 animate-scale-in">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">{editingStudent ? 'Edit Student' : 'Add Student'}</h2>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Full Name</label>
                <input className="input" placeholder="John Doe" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
              </div>
              <div>
                <label className="label">Email</label>
                <input className="input" type="email" placeholder="john@school.com" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">{editingStudent ? 'Password (unchanged)' : 'Password'}</label>
                {!editingStudent && <input className="input" type="password" placeholder="Temporary password (8+ characters)" minLength={8} maxLength={100} value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} />}
              </div>
              <div>
                <label className="label">Admission No.</label>
                <input className="input" placeholder="S2024001" value={form.admissionNo} onChange={e => setForm(f => ({ ...f, admissionNo: e.target.value }))} />
              </div>
            </div>
            <div>
              <label className="label">Class</label>
              <select className="select" value={form.classId} onChange={e => setForm(f => ({ ...f, classId: e.target.value }))}>
                <option value="">Select class…</option>
                {(classesData || []).map((c: any) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Parent / Guardian Name</label>
                <input className="input" placeholder="Parent name" value={form.parentName} onChange={e => setForm(f => ({ ...f, parentName: e.target.value }))} />
              </div>
              <div>
                <label className="label">Parent Phone</label>
                <input className="input" placeholder="+1 555 000 0000" value={form.parentPhone} onChange={e => setForm(f => ({ ...f, parentPhone: e.target.value }))} />
              </div>
            </div>
          </div>
          <div className="flex gap-3 mt-6">
            <button className="btn-secondary flex-1" onClick={() => { setShowAdd(false); setEditingStudent(null); setForm(EMPTY_FORM); }}>Cancel</button>
            <button
              className="btn-primary flex-1"
              disabled={!form.name || !form.email || (!editingStudent && form.password.length < 8) || createMutation.isPending || updateMutation.isPending}
              onClick={() => editingStudent ? updateMutation.mutate(form) : createMutation.mutate(form)}
            >
              {createMutation.isPending || updateMutation.isPending ? 'Saving…' : editingStudent ? 'Save Changes' : 'Add Student'}
            </button>
          </div>
        </div>
      </div>
    )}

    {guardianInviteStudent && (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
        <div role="dialog" aria-modal="true" aria-labelledby="guardian-invite-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
          <h2 id="guardian-invite-title" className="text-lg font-semibold text-gray-900">Invite a guardian</h2>
          <p className="mt-1 text-sm text-gray-600">Create a private, one-time link for {guardianInviteStudent.user?.name || 'this student'}. It expires in seven days.</p>
          {!guardianInviteUrl ? (
            <form onSubmit={submitGuardianInvite} className="mt-5 space-y-4">
              <label className="block"><span className="label">Guardian email</span><input className="input" type="email" autoComplete="email" required value={guardianEmail} onChange={e => setGuardianEmail(e.target.value)} placeholder="guardian@example.com" /></label>
              <div className="flex gap-3">
                <button type="button" className="btn-secondary flex-1" onClick={() => setGuardianInviteStudent(null)}>Cancel</button>
                <button type="submit" className="btn-primary flex-1" disabled={guardianInviteLoading}>{guardianInviteLoading ? 'Creating link…' : 'Create invitation'}</button>
              </div>
            </form>
          ) : (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-gray-700">Share this link privately with the guardian. It can be used once.</p>
              <input aria-label="Guardian invitation link" className="input font-mono text-xs" readOnly value={guardianInviteUrl} onFocus={e => e.currentTarget.select()} />
              <div className="flex gap-3">
                <button type="button" className="btn-secondary flex-1" onClick={() => setGuardianInviteStudent(null)}>Close</button>
                <button type="button" className="btn-primary flex-1" onClick={async () => { try { await navigator.clipboard.writeText(guardianInviteUrl); toast.success('Invitation link copied'); } catch { toast.error('Copy failed. Select and copy the link above.'); } }}>Copy invitation link</button>
              </div>
            </div>
          )}
        </div>
      </div>
    )}
    </>
  );
}
