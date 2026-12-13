'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { CheckCircle2, Users } from 'lucide-react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/auth-provider';
import { ApiError, apiFetch, type OrganizerSummary } from '../../../lib/api';

function AcceptInvitationContent() {
  const params = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const [token, setToken] = useState(params.get('token') ?? '');
  const [acceptedOrg, setAcceptedOrg] = useState<OrganizerSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleAccept(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ organizer: OrganizerSummary }>(
        '/organizers/invitations/accept',
        {
          method: 'POST',
          body: JSON.stringify({ token: token.trim() }),
        },
      );
      setAcceptedOrg(res.organizer);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to accept invitation',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="max-w-md mx-auto px-4 pt-10">
        <div className="bg-surface rounded-3xl border border-line p-7 shadow-sm space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-surface-muted flex items-center justify-center">
            <Users className="w-6 h-6 text-ink" />
          </div>

          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Team Invitation
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              Join an organizer workspace on MakeMyEntry to manage events or gate check-in.
            </p>
          </div>

          {!authLoading && !user ? (
            <div className="space-y-3">
              <p className="text-sm text-ink-muted">
                Sign in with the invited email address to accept this invitation.
              </p>
              <Link
                href={`/login?next=${encodeURIComponent(`/invitations/accept${token ? `?token=${token}` : ''}`)}`}
                className="block text-center w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-3 text-sm"
              >
                Sign In to Accept
              </Link>
            </div>
          ) : acceptedOrg ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-surface-muted p-4 flex items-start gap-3 text-sm">
                <CheckCircle2 className="w-5 h-5 text-mint shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Joined {acceptedOrg.name}
                  </p>
                  <p className="text-ink-muted text-xs mt-0.5">
                    Role: {acceptedOrg.role ?? 'member'}
                  </p>
                </div>
              </div>
              <Link
                href="/dashboard"
                className="block text-center w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-3 text-sm"
              >
                Open Organizer Studio
              </Link>
            </div>
          ) : (
            <form onSubmit={(e) => void handleAccept(e)} className="space-y-4">
              {error && (
                <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                  {error}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted mb-1.5">
                  Invitation Token
                </label>
                <input
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste invitation token"
                  className="w-full rounded-2xl border border-line bg-canvas/50 px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-ink/30"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-3 text-sm transition-colors disabled:opacity-60"
              >
                {submitting ? 'Accepting...' : 'Accept Invitation'}
              </button>
            </form>
          )}
        </div>
      </div>
    </AppShell>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="max-w-md mx-auto px-4 pt-10">
            <div className="h-64 rounded-3xl bg-surface border border-line animate-pulse" />
          </div>
        </AppShell>
      }
    >
      <AcceptInvitationContent />
    </Suspense>
  );
}
