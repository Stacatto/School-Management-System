'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, CircleAlert, LoaderCircle } from 'lucide-react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { api } from '@/lib/api';

type Result = { state: 'checking' | 'success' | 'cancelled' | 'error'; message: string };

export default function FeePaymentVerificationPage() {
  const [params, setParams] = useState<URLSearchParams | null>(null);
  const provider = params?.get('provider') || null;
  const studentId = params?.get('studentId') || null;
  const cancelled = params?.get('payment') === 'cancelled' || params?.get('status') === 'cancelled';

  useEffect(() => {
    setParams(new URLSearchParams(window.location.search));
  }, []);
  const started = useRef(false);
  const [result, setResult] = useState<Result>({ state: 'checking', message: 'Confirming your payment with the provider…' });

  useEffect(() => {
    if (!params || started.current) return;
    const callbackParams = params as URLSearchParams;
    started.current = true;

    async function verify() {
      if (cancelled && provider !== 'flutterwave') {
        setResult({ state: 'cancelled', message: 'Checkout was cancelled. No fee balance was changed.' });
        return;
      }
      try {
        if (provider === 'paypal') {
          const orderId = callbackParams.get('token');
          if (!orderId) throw new Error('PayPal did not return an order reference.');
          await api.post('/fees/payments/paypal/capture', { orderId });
        } else if (provider === 'flutterwave') {
          const transactionId = callbackParams.get('transaction_id') || callbackParams.get('transactionId');
          const txRef = callbackParams.get('tx_ref') || callbackParams.get('txRef');
          if (!transactionId && !txRef) {
            if (cancelled) {
              setResult({ state: 'cancelled', message: 'Checkout was cancelled. No fee balance was changed.' });
              return;
            }
            throw new Error('Flutterwave did not return a transaction reference.');
          }
          const response = await api.get('/fees/payments/flutterwave/verify', {
            params: transactionId ? { transactionId, txRef } : { txRef },
          });
          const paymentStatus = response.data.data?.status;
          if (paymentStatus === 'PAID') {
            setResult({ state: 'success', message: 'Payment verified. Your child’s fee balance has been updated.' });
            return;
          }
          if (paymentStatus === 'FAILED' || cancelled) {
            setResult({ state: 'cancelled', message: 'Checkout was not completed. No fee balance was changed.' });
            return;
          }
          if (paymentStatus !== 'PAID') {
            setResult({ state: 'error', message: 'Payment is still processing. Your fee balance has not changed yet; check the fee account again shortly.' });
            return;
          }
        } else {
          throw new Error('Payment provider was not recognized.');
        }

        setResult({ state: 'success', message: 'Payment verified. Your child’s fee balance has been updated.' });
      } catch (error: any) {
        setResult({
          state: 'error',
          message: error?.response?.data?.message || error?.message || 'We could not verify this payment. Check the fee account before trying again.',
        });
      }
    }

    void verify();
  }, [cancelled, params, provider]);

  const feeHref = studentId ? `/parent/children/${encodeURIComponent(studentId)}/fees` : '/parent/dashboard';
  const Icon = result.state === 'success' ? CheckCircle2 : result.state === 'error' ? CircleAlert : LoaderCircle;

  return (
    <DashboardLayout title="Payment status" subtitle="School fee checkout" allowedRoles={['PARENT', 'ADMIN']}>
      <section className="card mx-auto max-w-xl py-10 text-center">
        <Icon className={`mx-auto h-10 w-10 ${result.state === 'success' ? 'text-green-600' : result.state === 'error' ? 'text-red-600' : 'text-violet-600'} ${result.state === 'checking' ? 'animate-spin' : ''}`} />
        <h1 className="mt-4 text-xl font-semibold text-gray-900">
          {result.state === 'checking' ? 'Verifying payment' : result.state === 'success' ? 'Payment confirmed' : result.state === 'cancelled' ? 'Checkout cancelled' : 'Payment not confirmed'}
        </h1>
        <p role={result.state === 'error' ? 'alert' : undefined} className="mx-auto mt-2 max-w-md text-sm text-gray-600">{result.message}</p>
        {result.state !== 'checking' && (
          <Link href={feeHref} className="btn-primary mt-6 inline-flex">
            Return to fee account
          </Link>
        )}
      </section>
    </DashboardLayout>
  );
}
