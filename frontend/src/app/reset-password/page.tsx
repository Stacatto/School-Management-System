'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export default function ResetPasswordPage() {
  const [token, setToken] = useState('');
  const [tokenReady, setTokenReady] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const resetToken = fragment.get('token') || '';
    window.history.replaceState(null, '', window.location.pathname);
    setToken(resetToken);
    setTokenReady(true);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (password.length < 12) {
      setError('Use at least 12 characters for your new password.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/reset-password', { token, newPassword: password });
      setComplete(true);
    } catch (requestError: any) {
      setError(requestError.response?.data?.message || 'The reset link is invalid or expired. Request a new one.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#f0f2f8] p-6">
      <section className="w-full max-w-md rounded-3xl border border-gray-100 bg-white p-8 shadow-lg">
        <p className="mb-2 text-sm font-semibold text-primary-600">SchoolMS</p>
        <h1 className="text-2xl font-bold text-gray-900">Reset your password</h1>
        {!tokenReady ? <p className="mt-5 text-sm text-gray-600">Checking your reset link…</p> :
          complete ? (
            <div className="mt-5 space-y-4">
              <p role="status" className="text-sm text-gray-600">Your password has been changed. You can now sign in with it.</p>
              <Link href="/login" className="inline-flex font-semibold text-primary-600 hover:underline">Go to sign in</Link>
            </div>
          ) : !token ? (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-gray-600">This reset link is missing its token or has already been used.</p>
              <Link href="/forgot-password" className="inline-flex font-semibold text-primary-600 hover:underline">Request a new reset link</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-5 space-y-4">
              <p className="text-sm text-gray-600">Choose a new password with at least 12 characters.</p>
              <label className="block text-sm font-medium text-gray-700" htmlFor="password">New password</label>
              <input id="password" type="password" autoComplete="new-password" required minLength={12} maxLength={100}
                value={password} onChange={event => setPassword(event.target.value)} className="input w-full" />
              <label className="block text-sm font-medium text-gray-700" htmlFor="confirm-password">Confirm new password</label>
              <input id="confirm-password" type="password" autoComplete="new-password" required minLength={12} maxLength={100}
                value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="input w-full" />
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <button type="submit" disabled={loading}
                className="w-full rounded-xl bg-primary-600 px-4 py-3 font-semibold text-white disabled:opacity-60">
                {loading ? 'Updating…' : 'Update password'}
              </button>
            </form>
          )}
      </section>
    </main>
  );
}
