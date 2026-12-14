'use client';

import { useEffect, useState } from 'react';
import { Download, Ticket } from 'lucide-react';
import QRCode from 'qrcode';
import {
  formatEventDate,
  formatEventTime,
  type WalletTicket,
} from '../lib/api';

function formatDuration(startIso: string, endIso: string): string {
  const diffMs = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Live';
  const totalMinutes = Math.round(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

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
    return (
      <div className="w-28 h-28 rounded-xl bg-[#EEF2EE] animate-pulse shrink-0" />
    );
  }

  return (
    <div
      className="w-28 h-28 shrink-0 [&>svg]:w-full [&>svg]:h-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

const DECORATIVE_BARS_LEFT = [3, 1.5, 4, 2, 1.5, 3];
const DECORATIVE_BARS_RIGHT = [3, 1.5, 2, 4, 1.5, 3];

export function EventTicketPass({
  ticket,
  attendeeName,
}: {
  ticket: WalletTicket;
  attendeeName: string;
}) {
  const duration = formatDuration(ticket.eventStartsAt, ticket.eventEndsAt);
  const shortPassCode = ticket.ticketCode.replace(/^MME-TKT-/, '');
  const formatLabel =
    ticket.eventFormat === 'in_person'
      ? 'In Person'
      : ticket.eventFormat === 'online'
        ? 'Online'
        : 'Hybrid';

  return (
    <div
      data-ticket-code={ticket.ticketCode}
      className="w-full max-w-sm break-inside-avoid"
    >
      {/* Event Header Above Card */}
      <div className="mb-3 px-1">
        <p className="text-xs text-ink-muted font-medium">
          {formatEventDate(ticket.eventStartsAt, ticket.eventTimezone)},{' '}
          {formatEventTime(ticket.eventStartsAt, ticket.eventTimezone)}
        </p>
        <h2 className="text-xl font-bold text-ink tracking-tight truncate">
          {ticket.eventTitle}
        </h2>
      </div>

      {/* Stacked-Wallet Translucent Lip */}
      <div
        aria-hidden="true"
        className="w-[88%] mx-auto h-3 rounded-t-2xl bg-ink/15 dark:bg-white/20 -mb-1 print:hidden"
      />

      {/* Perforated White Ticket Card */}
      <div className="relative bg-white text-[#0D1510] rounded-3xl border border-line shadow-xl overflow-hidden print:border-[#D9E2DA] print:shadow-none">
        <div className="p-6 pb-5 space-y-5">
          {/* Attendee */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs text-[#5B6B60] font-medium">Attendee</p>
              <p className="text-xl font-bold tracking-tight mt-0.5">
                {attendeeName}
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                ticket.status === 'valid'
                  ? 'bg-mint/35 text-[#0D1510]'
                  : 'bg-[#E4EBE5] text-[#5B6B60]'
              }`}
            >
              {ticket.status}
            </span>
          </div>

          {/* 3-Point Duration Timeline */}
          <div>
            <div className="flex items-center justify-between text-xs text-[#5B6B60] font-medium mb-1.5 tabular-nums">
              <span>
                {formatEventTime(ticket.eventStartsAt, ticket.eventTimezone)}
              </span>
              <span className="font-bold text-[#0D1510]">{duration}</span>
              <span>
                {formatEventTime(ticket.eventEndsAt, ticket.eventTimezone)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 my-1">
              <span className="w-2 h-2 rounded-full bg-[#0D1510] shrink-0" />
              <span className="flex-1 border-t-2 border-[#0D1510]" />
              <Ticket className="w-4 h-4 text-[#0D1510] shrink-0" />
              <span className="flex-1 border-t-2 border-dashed border-[#5B6B60]/45" />
              <span className="w-2 h-2 rounded-full border-2 border-[#0D1510] shrink-0" />
            </div>

            <div className="flex items-start justify-between gap-3 mt-2">
              <div className="min-w-0">
                <p className="text-base font-bold leading-tight truncate">
                  {ticket.venueCity ??
                    (ticket.eventFormat === 'online' ? 'Online' : 'Venue TBA')}
                </p>
                <p className="text-xs text-[#5B6B60] truncate mt-0.5">
                  {ticket.venueName ?? 'Digital Entry'}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-base font-bold leading-tight">
                  {formatLabel}
                </p>
                <p className="text-xs text-[#5B6B60] mt-0.5">
                  General Admission
                </p>
              </div>
            </div>
          </div>

          {/* Booking Reference */}
          <div>
            <p className="text-xs text-[#5B6B60] font-medium">
              Booking Reference
            </p>
            <p className="text-lg font-bold tracking-tight font-mono mt-0.5">
              {ticket.bookingReference}
            </p>
          </div>

          {/* 3-Column Pass Metadata */}
          <div className="grid grid-cols-3 gap-2 text-center pt-1">
            <div>
              <p className="text-[11px] text-[#5B6B60] font-medium">Tier</p>
              <p className="text-base font-bold truncate mt-0.5">
                {ticket.ticketTypeName}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#5B6B60] font-medium">Pass</p>
              <p className="text-base font-bold font-mono truncate mt-0.5">
                {shortPassCode}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#5B6B60] font-medium">Entry</p>
              <p className="text-base font-bold uppercase mt-0.5">
                {ticket.status}
              </p>
            </div>
          </div>
        </div>

        {/* Semicircular Perforation Cutouts + Dashed Divider */}
        <div className="relative flex items-center">
          <div className="w-7 h-7 rounded-full bg-canvas border-r border-line -ml-3.5 shrink-0 print:bg-white print:border-[#D9E2DA]" />
          <div className="flex-1 border-t-2 border-dashed border-[#D9E2DA] mx-1" />
          <div className="w-7 h-7 rounded-full bg-canvas border-l border-line -mr-3.5 shrink-0 print:bg-white print:border-[#D9E2DA]" />
        </div>

        {/* Wide Scannable QR Stub */}
        <div className="px-6 py-5 flex items-center justify-center gap-3">
          <div aria-hidden="true" className="flex items-center gap-1 h-24">
            {DECORATIVE_BARS_LEFT.map((w, idx) => (
              <span
                key={idx}
                className="h-full bg-[#0D1510] rounded-xs"
                style={{ width: `${w}px` }}
              />
            ))}
          </div>

          <TicketQrSvg value={ticket.qrToken} />

          <div aria-hidden="true" className="flex items-center gap-1 h-24">
            {DECORATIVE_BARS_RIGHT.map((w, idx) => (
              <span
                key={idx}
                className="h-full bg-[#0D1510] rounded-xs"
                style={{ width: `${w}px` }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Mint Download PDF CTA */}
      <div className="mt-5 flex justify-center print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-7 py-3 text-sm shadow-lg transition-colors"
        >
          <Download className="w-4 h-4" />
          Download PDF
        </button>
      </div>
    </div>
  );
}
