'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { CheckCircle2, Lock } from 'lucide-react';
import { ThemeToggle } from '../../components/app-shell';
import { apiFetch, ApiError } from '../../lib/api';

function ResetPasswordForm() {
  const params = useSearchParams();
  const [token, setToken] = useState(params.get('token') ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ token, newPassword }),
      });
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to reset password',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="w-full max-w-md bg-surface rounded-3xl border border-line p-7 shadow-sm">
      <div className="flex items-center justify-between mb-1">
        <h1 className="text-2xl font-bold tracking-tight">
          Set a new password
        </h1>
        <ThemeToggle />
      </div>
      <p className="text-sm text-ink-muted mb-6">
        Choose a strong password for your MakeMyEntry account.
      </p>

      {done ? (
        <div className="space-y-4">
          <div className="rounded-2xl bg-surface-muted p-4 flex items-start gap-3 text-sm">
            <CheckCircle2 className="w-5 h-5 text-mint shrink-0 mt-0.5" />
            <p>Your password has been updated. All old sessions were signed out.</p>
          </div>
          <Link
            href="/login"
            className="block text-center w-full rounded-full bg-mint text-[#0D1510] font-semibold py-3.5 text-sm"
          >
            Sign In
          </Link>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {error && (
            <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
              {error}
            </div>
          )}
          <input
            type="text"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Reset token"
            className="w-full rounded-2xl border border-line bg-canvas/50 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-obsidian"
          />
          <div className="relative">
            <Lock className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="w-full rounded-2xl border border-line bg-canvas/50 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-obsidian"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-3.5 text-sm"
          >
            {submitting ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <Suspense fallback={<div className="text-sm text-ink-muted">Loading...</div>}>
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
