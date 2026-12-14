'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  QrCode,
  Search,
} from 'lucide-react';
import { AppShell } from '../../../../../components/app-shell';
import { CardListSkeleton } from '../../../../../components/skeletons';
import { ApiError, apiFetch } from '../../../../../lib/api';

interface CheckInSummary {
  eventId: string;
  totalTickets: number;
  checkedInCount: number;
  remainingCount: number;
}

interface AttendeeRow {
  ticketId: string;
  ticketCode: string;
  status: 'valid' | 'used' | 'cancelled';
  checkedInAt: string | null;
  ticketTypeName: string;
  bookingReference: string;
  attendeeName: string;
  attendeeEmail: string;
}

function CheckInContent() {
  const { eventId } = useParams<{ eventId: string }>();
  const searchParams = useSearchParams();
  const organizerId = searchParams.get('organizerId') ?? '';

  const [summary, setSummary] = useState<CheckInSummary | null>(null);
  const [attendees, setAttendees] = useState<AttendeeRow[]>([]);
  const [query, setQuery] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [banner, setBanner] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refreshData = useCallback(async () => {
    if (!organizerId) return;
    try {
      const [sumRes, attRes] = await Promise.all([
        apiFetch<CheckInSummary>(
          `/organizers/${organizerId}/events/${eventId}/check-in/summary`,
        ),
        apiFetch<{ attendees: AttendeeRow[] }>(
          `/organizers/${organizerId}/events/${eventId}/check-in/attendees${
            query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''
          }`,
        ),
      ]);
      setSummary(sumRes);
      setAttendees(attRes.attendees ?? []);
    } catch {
      // ignore initial error if unauthenticated
    }
  }, [organizerId, eventId, query]);

  useEffect(() => {
    if (!organizerId) return;
    let active = true;
    void (async () => {
      try {
        const [sumRes, attRes] = await Promise.all([
          apiFetch<CheckInSummary>(
            `/organizers/${organizerId}/events/${eventId}/check-in/summary`,
          ),
          apiFetch<{ attendees: AttendeeRow[] }>(
            `/organizers/${organizerId}/events/${eventId}/check-in/attendees${
              query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''
            }`,
          ),
        ]);
        if (!active) return;
        setSummary(sumRes);
        setAttendees(attRes.attendees ?? []);
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, [organizerId, eventId, query]);

  async function submitCheckIn(payload: { qrToken?: string; ticketCode?: string }) {
    if (!organizerId) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await apiFetch<{
        ticketCode: string;
        attendeeName: string;
        ticketTypeName: string;
      }>(`/organizers/${organizerId}/events/${eventId}/check-in`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setBanner({
        kind: 'success',
        message: `Checked in ${res.attendeeName} (${res.ticketTypeName} · ${res.ticketCode})`,
      });
      setScanInput('');
      await refreshData();
    } catch (err) {
      setBanner({
        kind: 'error',
        message:
          err instanceof ApiError ? err.message : 'Unable to check in ticket',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleScanSubmit(e: FormEvent) {
    e.preventDefault();
    const val = scanInput.trim();
    if (!val) return;
    if (val.startsWith('mme_tkt_')) {
      void submitCheckIn({ qrToken: val });
    } else {
      void submitCheckIn({ ticketCode: val });
    }
  }

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 md:pt-9 space-y-6">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="w-10 h-10 rounded-full bg-surface border border-line flex items-center justify-center"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              Gate Check-In
            </h1>
            <p className="text-xs text-ink-muted">
              Scan QR pass tokens or look up attendees manually
            </p>
          </div>
        </div>

        {/* Live Summary Strip */}
        <div className="bg-obsidian text-white rounded-3xl p-6 grid grid-cols-3 gap-4 text-center">
          <div>
            <div className="text-2xl font-bold tabular-nums">
              {summary?.totalTickets ?? 0}
            </div>
            <div className="text-xs text-white/60">Total Issued</div>
          </div>
          <div>
            <div className="text-2xl font-bold tabular-nums text-mint">
              {summary?.checkedInCount ?? 0}
            </div>
            <div className="text-xs text-white/60">Checked In</div>
          </div>
          <div>
            <div className="text-2xl font-bold tabular-nums">
              {summary?.remainingCount ?? 0}
            </div>
            <div className="text-xs text-white/60">Remaining</div>
          </div>
        </div>

        {banner && (
          <div
            className={`rounded-2xl p-4 flex items-center gap-3 text-sm font-semibold ${
              banner.kind === 'success'
                ? 'bg-mint/25 text-ink border border-mint'
                : 'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200'
            }`}
          >
            {banner.kind === 'success' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0" />
            )}
            <span>{banner.message}</span>
          </div>
        )}

        {/* Scan / Manual Code Entry */}
        <form
          onSubmit={handleScanSubmit}
          className="bg-surface rounded-3xl border border-line p-5 flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <QrCode className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Paste QR token (mme_tkt_...) or ticket code (MME-TKT-...)"
              className="w-full rounded-2xl border border-line bg-canvas/50 pl-10 pr-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-obsidian"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-6 py-3 text-sm shrink-0"
          >
            {submitting ? 'Verifying...' : 'Check In'}
          </button>
        </form>

        {/* Attendee Lookup */}
        <div className="bg-surface rounded-3xl border border-line p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search attendee name, email, booking ref, or ticket code..."
              className="w-full rounded-2xl border border-line bg-canvas/50 pl-10 pr-4 py-2.5 text-sm focus:outline-none"
            />
          </div>

          <div className="space-y-2.5">
            {attendees.length === 0 ? (
              <p className="text-sm text-ink-muted text-center py-6">
                No matching attendees found.
              </p>
            ) : (
              attendees.map((att) => (
                <div
                  key={att.ticketId}
                  className="rounded-2xl border border-line p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold text-sm">{att.attendeeName}</p>
                    <p className="text-xs text-ink-muted">
                      {att.ticketTypeName} ·{' '}
                      <span className="font-mono">{att.ticketCode}</span>
                    </p>
                  </div>

                  {att.status === 'valid' ? (
                    <button
                      type="button"
                      onClick={() =>
                        void submitCheckIn({ ticketCode: att.ticketCode })
                      }
                      className="rounded-full bg-mint text-[#0D1510] font-semibold px-4 py-1.5 text-xs"
                    >
                      Check In
                    </button>
                  ) : (
                    <span className="px-3 py-1 rounded-full bg-surface-muted text-ink-muted text-xs font-semibold uppercase">
                      {att.status}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default function EventCheckInPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="max-w-4xl mx-auto px-4 pt-8">
            <CardListSkeleton count={2} />
          </div>
        </AppShell>
      }
    >
      <CheckInContent />
    </Suspense>
  );
}
