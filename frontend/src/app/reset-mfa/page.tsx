'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export default function ResetMfaPage() {
  const [token, setToken] = useState('');
  const [tokenReady, setTokenReady] = useState(false);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const recoveryToken = fragment.get('token') || '';
    window.history.replaceState(null, '', window.location.pathname);
    setToken(recoveryToken);
    setTokenReady(true);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/auth/mfa/recovery/complete', { token, password });
      setComplete(true);
    } catch (requestError: any) {
      setError(requestError.response?.data?.message || 'The recovery link or password is invalid. Request a new link and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#f0f2f8] p-6">
      <section className="w-full max-w-md rounded-3xl border border-gray-100 bg-white p-8 shadow-lg">
        <p className="mb-2 text-sm font-semibold text-primary-600">SchoolMS</p>
        <h1 className="text-2xl font-bold text-gray-900">Reset two-factor authentication</h1>
        {!tokenReady ? <p className="mt-5 text-sm text-gray-600">Checking your recovery link…</p> :
          complete ? (
            <div className="mt-5 space-y-4">
              <p role="status" className="text-sm leading-6 text-gray-600">
                Two-factor authentication is disabled and existing sessions were signed out. Sign in with your current password, then set up two-factor authentication again.
              </p>
              <Link href="/login" className="inline-flex font-semibold text-primary-600 hover:underline">Go to sign in</Link>
            </div>
          ) : !token ? (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-gray-600">This recovery link is missing its token or has expired.</p>
              <Link href="/recover-mfa" className="inline-flex font-semibold text-primary-600 hover:underline">Request a new recovery link</Link>
            </div>
          ) : (
            <form onSubmit={submit} autoComplete="off" className="mt-5 space-y-4">
              <p className="text-sm leading-6 text-gray-600">
                For your protection, confirm your current account password. The link expires 15 minutes after it was requested.
              </p>
              <label className="block text-sm font-medium text-gray-700" htmlFor="password">Current password</label>
              <input id="password" type="password" autoComplete="off" required maxLength={100}
                value={password} onChange={event => setPassword(event.target.value)} className="input w-full" />
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <button type="submit" disabled={loading}
                className="w-full rounded-xl bg-primary-600 px-4 py-3 font-semibold text-white disabled:opacity-60">
                {loading ? 'Recovering…' : 'Reset two-factor authentication'}
              </button>
            </form>
          )}
      </section>
    </main>
  );
}
