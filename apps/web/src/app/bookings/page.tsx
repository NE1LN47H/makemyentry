'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, CalendarCheck, Clock } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import {
  apiFetch,
  formatEventDate,
  formatInr,
  type BookingSummary,
} from '../../lib/api';

const STATUS_BADGE: Record<string, string> = {
  confirmed: 'bg-mint text-[#0D1510]',
  pending:
    'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  expired: 'bg-surface-muted text-ink-muted',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200',
  refunded: 'bg-surface-muted text-ink-muted',
};

export default function BookingsPage() {
  const { user, loading: authLoading } = useAuth();
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    void (async () => {
      try {
        const data = await apiFetch<{ bookings: BookingSummary[] }>('/bookings');
        if (active) setBookings(data.bookings ?? []);
      } catch {
        if (active) setBookings([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, authLoading]);

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 md:pt-9">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-1">
          My Bookings
        </h1>
        <p className="text-sm text-ink-muted mb-6">
          Track pending reservations and confirmed event orders.
        </p>

        {!authLoading && !user ? (
          <div className="bg-surface rounded-3xl border border-line p-8 text-center">
            <p className="text-sm text-ink-muted mb-4">
              Sign in to view your bookings.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-full bg-mint text-[#0D1510] font-semibold px-6 py-2.5 text-sm"
            >
              Sign In
            </Link>
          </div>
        ) : loading ? (
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-28 rounded-3xl bg-surface border border-line animate-pulse"
              />
            ))}
          </div>
        ) : bookings.length === 0 ? (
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
                  <h2 className="font-bold text-base text-ink">
                    {bk.eventTitle ?? 'Event Booking'}
                  </h2>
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
      </div>
    </AppShell>
  );
}
