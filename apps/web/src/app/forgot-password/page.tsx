'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import { ThemeToggle } from '../../components/app-shell';
import { apiFetch, ApiError } from '../../lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/forgot-password', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ email }),
      });
      setSent(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to send reset email',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-surface rounded-3xl border border-line p-7 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold tracking-tight">
            Reset your password
          </h1>
          <ThemeToggle />
        </div>
        <p className="text-sm text-ink-muted mb-6">
          Enter your email and we will send you a password reset link.
        </p>

        {sent ? (
          <div className="rounded-2xl bg-surface-muted p-4 flex items-start gap-3 text-sm">
            <CheckCircle2 className="w-5 h-5 text-mint shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Check your inbox</p>
              <p className="text-ink-muted mt-1">
                If an account exists for {email}, a reset link has been sent.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {error && (
              <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                {error}
              </div>
            )}
            <div className="relative">
              <Mail className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-2xl border border-line bg-canvas/50 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-obsidian"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-3.5 text-sm"
            >
              {submitting ? 'Sending...' : 'Send Reset Link'}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-ink-muted">
          <Link href="/login" className="font-semibold text-ink underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
