'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await api.post('/auth/forgot-password', { email });
      setSent(true);
    } catch {
      setError('We could not process that request right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#f0f2f8] p-6">
      <section className="w-full max-w-md rounded-3xl border border-gray-100 bg-white p-8 shadow-lg">
        <p className="mb-2 text-sm font-semibold text-primary-600">SchoolMS</p>
        <h1 className="text-2xl font-bold text-gray-900">Forgot your password?</h1>
        {sent ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm leading-6 text-gray-600">
              If an account exists for that email, we have sent a password reset link. The link expires in one hour.
            </p>
            <Link href="/login" className="inline-flex font-semibold text-primary-600 hover:underline">Back to sign in</Link>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4">
            <p className="text-sm leading-6 text-gray-600">Enter your account email and we’ll send a reset link if it matches an account.</p>
            <label className="block text-sm font-medium text-gray-700" htmlFor="email">Email address</label>
            <input id="email" name="email" type="email" autoComplete="email" required maxLength={254}
              value={email} onChange={event => setEmail(event.target.value)}
              className="input w-full" placeholder="you@school.com" />
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <button type="submit" disabled={loading}
              className="w-full rounded-xl bg-primary-600 px-4 py-3 font-semibold text-white disabled:opacity-60">
              {loading ? 'Sending…' : 'Send reset link'}
            </button>
            <Link href="/login" className="block text-center text-sm text-primary-600 hover:underline">Back to sign in</Link>
          </form>
        )}
      </section>
    </main>
  );
}
