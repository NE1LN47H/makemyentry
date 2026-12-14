'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, ShieldAlert, User } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { SkeletonBlock } from '../../components/skeletons';
import { ApiError, apiFetch } from '../../lib/api';

export default function ProfilePage() {
  const { user, loading: authLoading, refreshSession, logout } = useAuth();
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resending, setResending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const displayName = nameInput ?? user?.name ?? '';

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ name: displayName.trim() }),
      });
      await refreshSession();
      setFeedback('Profile updated.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to update profile',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleResendVerification() {
    if (!user?.email) return;
    setResending(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/auth/resend-verification', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ email: user.email }),
      });
      setFeedback('Verification email sent. Check your inbox.');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to resend verification email',
      );
    } finally {
      setResending(false);
    }
  }

  return (
    <AppShell>
      <div className="max-w-xl mx-auto px-4 sm:px-6 pt-6 md:pt-9 space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Account Profile
          </h1>
          <p className="text-sm text-ink-muted">
            Manage your display name, email verification, and session.
          </p>
        </div>

        {!authLoading && !user ? (
          <div className="bg-surface rounded-3xl border border-line p-8 text-center">
            <p className="text-sm text-ink-muted mb-4">
              Sign in to view your profile settings.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-full bg-mint text-[#0D1510] font-semibold px-6 py-2.5 text-sm"
            >
              Sign In
            </Link>
          </div>
        ) : authLoading ? (
          <div className="bg-surface rounded-3xl border border-line p-6 sm:p-7 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-line">
              <div className="flex items-center gap-3">
                <SkeletonBlock className="w-11 h-11 rounded-2xl" />
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-3 w-12" />
                  <SkeletonBlock className="h-4 w-44" />
                </div>
              </div>
              <SkeletonBlock className="h-6 w-20 rounded-full" />
            </div>
            <SkeletonBlock className="h-11 w-full rounded-2xl" />
            <SkeletonBlock className="h-10 w-36 rounded-full" />
          </div>
        ) : (
          <div className="bg-surface rounded-3xl border border-line p-6 sm:p-7 space-y-5 shadow-xs">
            {error && (
              <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                {error}
              </div>
            )}
            {feedback && (
              <div className="rounded-2xl bg-surface-muted border border-line px-4 py-3 text-sm font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-mint shrink-0" />
                {feedback}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pb-4 border-b border-line">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-surface-muted flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5 text-ink" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-ink-muted font-medium">Email</p>
                  <p className="text-sm font-semibold truncate">{user?.email}</p>
                </div>
              </div>

              {user?.emailVerifiedAt ? (
                <span className="px-3 py-1 rounded-full bg-mint/30 text-[#0D1510] dark:text-mint text-xs font-semibold shrink-0">
                  Verified
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200 text-xs font-semibold shrink-0">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Unverified
                </span>
              )}
            </div>

            {!user?.emailVerifiedAt && (
              <div className="rounded-2xl bg-canvas/70 border border-line p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-ink-muted">
                  Verify your email to secure your bookings and organizer invites.
                </p>
                <button
                  type="button"
                  disabled={resending}
                  onClick={() => void handleResendVerification()}
                  className="rounded-full bg-ink text-canvas font-semibold px-4 py-2 text-xs disabled:opacity-50"
                >
                  {resending ? 'Sending...' : 'Resend Verification'}
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => void handleSaveProfile(e)}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={displayName}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="w-full rounded-2xl border border-line bg-canvas/50 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-ink/30"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-6 py-2.5 text-sm disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>

                <button
                  type="button"
                  onClick={() => void logout()}
                  className="rounded-full bg-surface-muted hover:bg-line text-ink font-semibold px-5 py-2.5 text-sm"
                >
                  Sign Out
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
