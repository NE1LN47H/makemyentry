'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { ThemeToggle } from '../../components/app-shell';
import { apiFetch, ApiError } from '../../lib/api';

function VerifyEmailContent() {
  const params = useSearchParams();
  const token = params.get('token');
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(
    token ? 'loading' : 'error',
  );
  const [message, setMessage] = useState(
    token ? 'Verifying your email...' : 'Missing verification token.',
  );

  useEffect(() => {
    if (!token) return;
    void (async () => {
      try {
        await apiFetch('/auth/verify-email', {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ token }),
        });
        setStatus('success');
        setMessage('Your email has been verified!');
      } catch (err) {
        setStatus('error');
        setMessage(
          err instanceof ApiError
            ? err.message
            : 'Verification link is invalid or expired.',
        );
      }
    })();
  }, [token]);

  return (
    <div className="w-full max-w-md bg-surface rounded-3xl border border-line p-7 shadow-sm text-center relative">
      <div className="absolute top-5 right-5">
        <ThemeToggle />
      </div>
      <div className="w-12 h-12 rounded-2xl bg-surface-muted mx-auto mb-4 flex items-center justify-center">
        {status === 'error' ? (
          <AlertCircle className="w-6 h-6 text-red-500" />
        ) : (
          <CheckCircle2 className="w-6 h-6 text-mint" />
        )}
      </div>
      <h1 className="text-xl font-bold mb-2">Email Verification</h1>
      <p className="text-sm text-ink-muted mb-6">{message}</p>
      <Link
        href="/"
        className="inline-block rounded-full bg-mint text-[#0D1510] font-semibold px-6 py-3 text-sm"
      >
        Explore Events
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <Suspense fallback={<div className="text-sm text-ink-muted">Loading...</div>}>
        <VerifyEmailContent />
      </Suspense>
    </div>
  );
}
