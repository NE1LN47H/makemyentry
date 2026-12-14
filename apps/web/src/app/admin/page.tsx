'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { CardListSkeleton } from '../../components/skeletons';
import { ApiError, apiFetch } from '../../lib/api';

type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

interface AdminOrganizer {
  id: string;
  name: string;
  slug: string;
  approvalStatus: ApprovalStatus;
  createdAt: string;
}

const FILTERS: Array<{ id: 'all' | ApprovalStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'suspended', label: 'Suspended' },
];

export default function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const [filter, setFilter] = useState<'all' | ApprovalStatus>('pending');
  const [organizers, setOrganizers] = useState<AdminOrganizer[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadOrganizers = useCallback(async (statusFilter: 'all' | ApprovalStatus) => {
    try {
      const qs = statusFilter === 'all' ? '' : `?status=${statusFilter}`;
      const res = await apiFetch<{ organizers: AdminOrganizer[] }>(
        `/admin/organizers${qs}`,
      );
      setOrganizers(res.organizers ?? []);
      setForbidden(false);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setForbidden(true);
      } else {
        setError(err instanceof ApiError ? err.message : 'Unable to load organizers');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    void (async () => {
      try {
        const qs = filter === 'all' ? '' : `?status=${filter}`;
        const res = await apiFetch<{ organizers: AdminOrganizer[] }>(
          `/admin/organizers${qs}`,
        );
        if (!active) return;
        setOrganizers(res.organizers ?? []);
        setForbidden(false);
        setError(null);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 403) {
          setForbidden(true);
        } else {
          setError(
            err instanceof ApiError ? err.message : 'Unable to load organizers',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, authLoading, filter]);

  async function handleUpdateApproval(id: string, approvalStatus: ApprovalStatus) {
    setUpdatingId(id);
    setError(null);
    try {
      await apiFetch(`/admin/organizers/${id}/approval`, {
        method: 'PATCH',
        body: JSON.stringify({ approvalStatus }),
      });
      await loadOrganizers(filter);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to update approval status',
      );
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 md:pt-9 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#0D1510] text-mint flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                Platform Administration
              </h1>
              <p className="text-xs text-ink-muted">
                Review and approve organizer accounts before publishing
              </p>
            </div>
          </div>

          <div className="inline-flex flex-wrap p-1 rounded-full bg-surface border border-line">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  filter === f.id
                    ? 'bg-ink text-canvas'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {!authLoading && !user ? (
          <div className="bg-surface rounded-3xl border border-line p-8 text-center">
            <p className="text-sm text-ink-muted mb-4">
              Sign in with a platform administrator account.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-full bg-mint text-[#0D1510] font-semibold px-6 py-2.5 text-sm"
            >
              Sign In
            </Link>
          </div>
        ) : forbidden ? (
          <div className="bg-surface rounded-3xl border border-line p-8 text-center space-y-3">
            <ShieldAlert className="w-8 h-8 text-red-500 mx-auto" />
            <h2 className="text-lg font-bold">
              Platform Administrator Access Required
            </h2>
            <p className="text-sm text-ink-muted">
              Your account does not have platform-admin privileges.
            </p>
          </div>
        ) : loading ? (
          <CardListSkeleton count={3} />
        ) : (
          <div className="space-y-4">
            {error && (
              <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                {error}
              </div>
            )}

            {organizers.length === 0 ? (
              <div className="bg-surface rounded-3xl border border-line p-8 text-center text-sm text-ink-muted">
                No organizers match the selected status filter.
              </div>
            ) : (
              organizers.map((org) => (
                <div
                  key={org.id}
                  className="bg-surface rounded-3xl border border-line p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="px-2.5 py-0.5 rounded-full bg-surface-muted text-[11px] font-semibold uppercase tracking-wider">
                        {org.approvalStatus}
                      </span>
                      <span className="text-xs font-mono text-ink-muted">
                        /{org.slug}
                      </span>
                    </div>
                    <h2 className="font-bold text-base">{org.name}</h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {org.approvalStatus !== 'approved' && (
                      <button
                        type="button"
                        disabled={updatingId === org.id}
                        onClick={() =>
                          void handleUpdateApproval(org.id, 'approved')
                        }
                        className="rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-4 py-1.5 text-xs disabled:opacity-50"
                      >
                        Approve
                      </button>
                    )}
                    {org.approvalStatus !== 'rejected' && (
                      <button
                        type="button"
                        disabled={updatingId === org.id}
                        onClick={() =>
                          void handleUpdateApproval(org.id, 'rejected')
                        }
                        className="rounded-full bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200 font-semibold px-4 py-1.5 text-xs disabled:opacity-50"
                      >
                        Reject
                      </button>
                    )}
                    {org.approvalStatus === 'approved' && (
                      <button
                        type="button"
                        disabled={updatingId === org.id}
                        onClick={() =>
                          void handleUpdateApproval(org.id, 'suspended')
                        }
                        className="rounded-full bg-surface-muted text-ink font-semibold px-4 py-1.5 text-xs disabled:opacity-50"
                      >
                        Suspend
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
