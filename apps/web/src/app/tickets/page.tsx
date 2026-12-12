'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, Download, MapPin, Ticket } from 'lucide-react';
import QRCode from 'qrcode';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import {
  apiFetch,
  formatEventDate,
  formatEventTime,
  type WalletTicket,
} from '../../lib/api';

function TicketQrSvg({ value }: { value: string }) {
  const [svg, setSvg] = useState<string>('');

  useEffect(() => {
    let active = true;
    void QRCode.toString(value, {
      type: 'svg',
      margin: 1,
      color: { dark: '#0D1510', light: '#FFFFFF' },
    }).then((markup) => {
      if (active) setSvg(markup);
    });
    return () => {
      active = false;
    };
  }, [value]);

  if (!svg) {
    return <div className="w-40 h-40 mx-auto rounded-2xl bg-canvas animate-pulse" />;
  }

  return (
    <div
      className="w-40 h-40 mx-auto [&>svg]:w-full [&>svg]:h-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export default function TicketWalletPage() {
  const { user, loading: authLoading } = useAuth();
  const [tickets, setTickets] = useState<WalletTicket[]>([]);
  const [loading, setLoading] = useState(true);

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

  return (
    <AppShell dark>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 md:pt-9">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                Ticket Wallet
              </h1>
              <p className="text-xs text-white/60">
                Present your QR pass at the venue entrance
              </p>
            </div>
          </div>
        </div>

        {!authLoading && !user ? (
          <div className="rounded-3xl bg-white/5 border border-white/10 p-8 text-center">
            <p className="text-sm text-white/70 mb-4">
              Sign in to access your QR ticket wallet.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-full bg-mint text-obsidian font-semibold px-6 py-2.5 text-sm"
            >
              Sign In
            </Link>
          </div>
        ) : loading ? (
          <div className="h-80 max-w-md mx-auto rounded-3xl bg-white/10 animate-pulse" />
        ) : tickets.length === 0 ? (
          <div className="rounded-3xl bg-white/5 border border-white/10 p-8 text-center">
            <Ticket className="w-8 h-8 text-mint mx-auto mb-3" />
            <p className="font-semibold mb-1">No passes yet</p>
            <p className="text-sm text-white/60 mb-5">
              Confirmed event bookings will appear here with scannable QR codes.
            </p>
            <Link
              href="/"
              className="inline-block rounded-full bg-mint text-obsidian font-semibold px-6 py-2.5 text-sm"
            >
              Browse Events
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 justify-items-center">
            {tickets.map((t) => (
              <div key={t.id} className="w-full max-w-sm">
                <div className="mb-3 px-1">
                  <p className="text-xs text-white/60">
                    {formatEventDate(t.eventStartsAt, t.eventTimezone)},{' '}
                    {formatEventTime(t.eventStartsAt, t.eventTimezone)}
                  </p>
                  <h2 className="text-lg font-bold text-white truncate">
                    {t.eventTitle}
                  </h2>
                </div>

                {/* Perforated White Ticket Card (Screen 2) */}
                <div className="relative bg-white text-[#0D1510] rounded-3xl shadow-2xl overflow-hidden">
                  <div className="p-6 pb-5">
                    <div className="flex items-start justify-between gap-2 mb-4">
                      <div>
                        <p className="text-[11px] text-[#5B6B60] font-medium">
                          Attendee
                        </p>
                        <p className="text-base font-bold">{user?.name}</p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                          t.status === 'valid'
                            ? 'bg-mint/30 text-[#0D1510]'
                            : 'bg-[#E4EBE5] text-[#5B6B60]'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 items-center gap-2 py-3 border-y border-[#D9E2DA] mb-4">
                      <div>
                        <div className="text-sm font-bold tabular-nums">
                          {formatEventTime(t.eventStartsAt, t.eventTimezone)}
                        </div>
                        <div className="text-[11px] text-[#5B6B60]">Start</div>
                      </div>
                      <div className="flex items-center justify-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#0D1510]" />
                        <span className="flex-1 border-t border-dashed border-[#5B6B60]/40" />
                        <span className="h-1.5 w-1.5 rounded-full border border-[#0D1510]" />
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold tabular-nums">
                          {formatEventTime(t.eventEndsAt, t.eventTimezone)}
                        </div>
                        <div className="text-[11px] text-[#5B6B60]">End</div>
                      </div>
                    </div>

                    <div className="mb-4">
                      <p className="text-[11px] text-[#5B6B60]">
                        Booking Reference
                      </p>
                      <p className="text-base font-bold font-mono tracking-tight">
                        {t.bookingReference}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <p className="text-[#5B6B60] text-[11px]">Tier</p>
                        <p className="font-bold truncate">{t.ticketTypeName}</p>
                      </div>
                      <div>
                        <p className="text-[#5B6B60] text-[11px]">Pass Code</p>
                        <p className="font-bold font-mono text-[11px]">
                          {t.ticketCode}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[#5B6B60] text-[11px]">Venue</p>
                        <p className="font-bold truncate inline-flex items-center gap-0.5 justify-end">
                          <MapPin className="w-3 h-3 shrink-0" />
                          {t.venueCity ?? t.venueName ?? 'Online'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Semicircular Perforation Cutouts + Dashed Line */}
                  <div className="relative flex items-center">
                    <div className="w-6 h-6 rounded-full bg-[#0D1510] -ml-3 shrink-0" />
                    <div className="flex-1 border-t-2 border-dashed border-[#D9E2DA] mx-1" />
                    <div className="w-6 h-6 rounded-full bg-[#0D1510] -mr-3 shrink-0" />
                  </div>

                  <div className="p-6 pt-5 text-center">
                    <TicketQrSvg value={t.qrToken} />
                    <p className="mt-3 text-[11px] font-mono text-[#5B6B60]">
                      {t.ticketCode}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-2 rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-6 py-3 text-sm transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    Print / Save Pass
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
