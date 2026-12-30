'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CalendarCheck, Clock, Users } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { BookingsSkeleton } from '../../components/skeletons';
import {
  formatCountdownMmSs,
  useWaitlistCountdown,
} from '../../components/waitlist-countdown';
import {
  ApiError,
  apiFetch,
  formatEventDate,
  formatInr,
  type BookingSummary,
  type WaitlistEntry,
} from '../../lib/api';

const STATUS_BADGE: Record<string, string> = {
  confirmed: 'bg-mint text-[#0D1510]',
  claimed: 'bg-mint text-[#0D1510]',
  pending:
    'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  offered: 'bg-obsidian text-mint border border-mint/50',
  waiting:
    'bg-surface-muted text-ink border border-line',
  expired: 'bg-surface-muted text-ink-muted',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200',
  refunded: 'bg-surface-muted text-ink-muted',
};

function WaitlistEntryCard({
  entry,
  busy,
  onLeave,
  onExpire,
}: {
  entry: WaitlistEntry;
  busy: boolean;
  onLeave: (entry: WaitlistEntry) => void;
  onExpire: () => void;
}) {
  const secondsLeft = useWaitlistCountdown(
    entry.status === 'offered' ? entry.offerExpiresAt : null,
    onExpire,
  );
  const offerExpired =
    entry.status === 'offered' &&
    Boolean(entry.offerExpiresAt) &&
    secondsLeft === 0;

  return (
    <div
      className={`rounded-3xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs ${
        entry.status === 'offered' && !offerExpired
          ? 'bg-obsidian text-white border-mint/50 dark:bg-[#090F0B]'
          : 'bg-surface border-line text-ink'
      }`}
    >
      <div>
        <div className="flex items-center gap-2.5 flex-wrap mb-1.5">
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
              STATUS_BADGE[offerExpired ? 'expired' : entry.status] ??
              'bg-surface-muted'
            }`}
          >
            {offerExpired ? 'expired' : entry.status}
          </span>
          {entry.status === 'waiting' && entry.queuePosition !== null && (
            <span className="text-xs font-semibold text-ink-muted tabular-nums">
              Queue Position #{entry.queuePosition}
            </span>
          )}
          {entry.status === 'offered' && !offerExpired && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-mint tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              Ticket Available — Claim in {formatCountdownMmSs(secondsLeft)}
            </span>
          )}
        </div>
        <h3 className="font-bold text-base">{entry.event.title}</h3>
        <p
          className={`text-xs mt-1 tabular-nums ${
            entry.status === 'offered' && !offerExpired
              ? 'text-white/75'
              : 'text-ink-muted'
          }`}
        >
          {entry.ticketType.name} × {entry.quantity} ·{' '}
          {formatEventDate(entry.event.startsAt, entry.event.timezone)} ·{' '}
          <span className="font-semibold">
            {formatInr(entry.ticketType.priceInPaise * entry.quantity)}
          </span>
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {entry.status === 'offered' &&
          !offerExpired &&
          entry.offeredBookingId && (
            <Link
              href={`/checkout/${entry.offeredBookingId}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-4 py-2 text-xs transition-colors"
            >
              Claim &amp; Pay <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        {entry.status === 'waiting' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onLeave(entry)}
            className="rounded-full border border-line hover:bg-surface-muted text-ink font-semibold px-4 py-2 text-xs transition-colors disabled:opacity-50"
          >
            {busy ? 'Leaving...' : 'Leave Waitlist'}
          </button>
        )}
        {(entry.status === 'expired' || entry.status === 'cancelled' || offerExpired) && (
          <Link
            href={`/events/${entry.event.id}`}
            className="rounded-full border border-line hover:bg-surface-muted text-ink font-semibold px-4 py-2 text-xs transition-colors"
          >
            View Event
          </Link>
        )}
      </div>
    </div>
  );
}

export default function BookingsPage() {
  const { user, loading: authLoading } = useAuth();
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [waitlistEntries, setWaitlistEntries] = useState<WaitlistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const [bookingsRes, waitlistRes] = await Promise.all([
        apiFetch<{ bookings: BookingSummary[] }>('/bookings'),
        apiFetch<{ entries: WaitlistEntry[] }>('/waitlist/me'),
      ]);
      setBookings(bookingsRes.bookings ?? []);
      setWaitlistEntries(waitlistRes.entries ?? []);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load bookings and waitlist entries',
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    void (async () => {
      try {
        const [bookingsRes, waitlistRes] = await Promise.all([
          apiFetch<{ bookings: BookingSummary[] }>('/bookings'),
          apiFetch<{ entries: WaitlistEntry[] }>('/waitlist/me'),
        ]);
        if (!active) return;
        setBookings(bookingsRes.bookings ?? []);
        setWaitlistEntries(waitlistRes.entries ?? []);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load bookings and waitlist entries',
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, authLoading]);

  async function handleLeaveWaitlist(entry: WaitlistEntry) {
    setLeavingId(entry.id);
    setError(null);
    try {
      await apiFetch(
        `/events/${entry.event.id}/ticket-types/${entry.ticketType.id}/waitlist`,
        { method: 'DELETE' },
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to leave waitlist',
      );
    } finally {
      setLeavingId(null);
    }
  }

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 md:pt-9 pb-16 space-y-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-1">
            My Bookings
          </h1>
          <p className="text-sm text-ink-muted">
            Track pending reservations, confirmed orders, and waitlist offers.
          </p>
        </div>

        {!authLoading && !user ? (
          <div className="bg-surface rounded-3xl border border-line p-8 text-center">
            <p className="text-sm text-ink-muted mb-4">
              Sign in to view your bookings and waitlist entries.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-full bg-mint text-[#0D1510] font-semibold px-6 py-2.5 text-sm"
            >
              Sign In
            </Link>
          </div>
        ) : loading ? (
          <BookingsSkeleton />
        ) : (
          <>
            {error && (
              <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                {error}
              </div>
            )}

            {/* Waitlist Section */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                  <Users className="w-4 h-4" />
                  Waitlist &amp; Offers
                </h2>
                {waitlistEntries.length > 0 && (
                  <span className="text-xs text-ink-muted tabular-nums">
                    {waitlistEntries.length}{' '}
                    {waitlistEntries.length === 1 ? 'entry' : 'entries'}
                  </span>
                )}
              </div>

              {waitlistEntries.length === 0 ? (
                <div className="bg-surface rounded-3xl border border-line p-6 text-sm text-ink-muted">
                  No waitlist entries yet. Join a sold-out event tier to get
                  notified when tickets open up.
                </div>
              ) : (
                <div className="space-y-3">
                  {waitlistEntries.map((entry) => (
                    <WaitlistEntryCard
                      key={entry.id}
                      entry={entry}
                      busy={leavingId === entry.id}
                      onLeave={(item) => void handleLeaveWaitlist(item)}
                      onExpire={() => void loadData()}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Bookings Section */}
            <section className="space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                <CalendarCheck className="w-4 h-4" />
                Orders
              </h2>

              {bookings.length === 0 ? (
                <div className="bg-surface rounded-3xl border border-line p-8 text-center">
                  <CalendarCheck className="w-8 h-8 text-ink-muted mx-auto mb-3" />
                  <p className="font-semibold mb-1">No bookings yet</p>
                  <p className="text-sm text-ink-muted mb-5">
                    Browse upcoming events and reserve your passes.
                  </p>
                  <Link
                    href="/"
                    className="inline-block rounded-full bg-mint text-[#0D1510] font-semibold px-5 py-2.5 text-sm"
                  >
                    Discover Events
                  </Link>
                </div>
              ) : (
                <div className="space-y-4">
                  {bookings.map((bk) => (
                    <div
                      key={bk.id}
                      className="bg-surface rounded-3xl border border-line p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2.5 mb-1.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
                              STATUS_BADGE[bk.status] ?? 'bg-surface-muted'
                            }`}
                          >
                            {bk.status}
                          </span>
                          <span className="text-xs font-mono text-ink-muted">
                            {bk.bookingReference}
                          </span>
                        </div>
                        <h3 className="font-bold text-base text-ink">
                          {bk.eventTitle ?? 'Event Booking'}
                        </h3>
                        <p className="text-xs text-ink-muted mt-1">
                          {bk.eventStartsAt
                            ? formatEventDate(bk.eventStartsAt, bk.eventTimezone)
                            : formatEventDate(bk.createdAt)}
                          {' · '}
                          <span className="font-semibold text-ink tabular-nums">
                            {formatInr(bk.totalInPaise)}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {bk.status === 'pending' && (
                          <Link
                            href={`/checkout/${bk.id}`}
                            className="inline-flex items-center gap-1.5 rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-4 py-2 text-xs"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            Complete Payment
                          </Link>
                        )}
                        {bk.status === 'confirmed' && (
                          <Link
                            href="/tickets"
                            className="inline-flex items-center gap-1.5 rounded-full bg-ink text-canvas font-semibold px-4 py-2 text-xs"
                          >
                            View Tickets <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
