'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Ticket } from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { EventTicketPass } from '../../components/event-ticket-pass';
import { apiFetch, type WalletTicket } from '../../lib/api';

type TicketFilter = 'all' | 'valid' | 'used';

export default function TicketWalletPage() {
  const { user, loading: authLoading } = useAuth();
  const [tickets, setTickets] = useState<WalletTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<TicketFilter>('all');

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    void (async () => {
      try {
        const data = await apiFetch<{ tickets: WalletTicket[] }>('/tickets');
        if (active) setTickets(data.tickets ?? []);
      } catch {
        if (active) setTickets([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, authLoading]);

  const filteredTickets = useMemo(() => {
    if (filter === 'all') return tickets;
    return tickets.filter((t) => t.status === filter);
  }, [tickets, filter]);

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 md:pt-9">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-7 print:hidden">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="w-10 h-10 rounded-full bg-surface border border-line hover:bg-surface-muted text-ink flex items-center justify-center transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
                Upcoming Events
              </h1>
              <p className="text-xs text-ink-muted">
                Present your QR pass at the venue entrance
              </p>
            </div>
          </div>

          {tickets.length > 0 && (
            <div className="inline-flex p-1 rounded-full bg-surface border border-line">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'valid', label: 'Valid' },
                  { id: 'used', label: 'Used' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    filter === tab.id
                      ? 'bg-ink text-canvas'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {!authLoading && !user ? (
          <div className="rounded-3xl bg-surface border border-line p-8 text-center">
            <p className="text-sm text-ink-muted mb-4">
              Sign in to access your QR ticket wallet.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-full bg-mint text-[#0D1510] font-semibold px-6 py-2.5 text-sm"
            >
              Sign In
            </Link>
          </div>
        ) : loading ? (
          <div className="h-96 max-w-sm mx-auto rounded-3xl bg-surface border border-line animate-pulse" />
        ) : filteredTickets.length === 0 ? (
          <div className="rounded-3xl bg-surface border border-line p-8 text-center">
            <Ticket className="w-8 h-8 text-mint mx-auto mb-3" />
            <p className="font-semibold text-ink mb-1">No passes found</p>
            <p className="text-sm text-ink-muted mb-5">
              Confirmed event bookings will appear here with scannable QR codes.
            </p>
            <Link
              href="/"
              className="inline-block rounded-full bg-mint text-[#0D1510] font-semibold px-6 py-2.5 text-sm"
            >
              Browse Events
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-10 justify-items-center">
            {filteredTickets.map((t) => (
              <EventTicketPass
                key={t.id}
                ticket={t}
                attendeeName={user?.name ?? 'Attendee'}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
