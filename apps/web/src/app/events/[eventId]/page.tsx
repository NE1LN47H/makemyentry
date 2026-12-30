'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Calendar,
  Clock,
  KeyRound,
  MapPin,
  Minus,
  Plus,
  Ticket,
  Users,
} from 'lucide-react';
import { AppShell } from '../../../components/app-shell';
import { useAuth } from '../../../components/auth-provider';
import { EventDetailSkeleton } from '../../../components/skeletons';
import {
  formatCountdownMmSs,
  useWaitlistCountdown,
} from '../../../components/waitlist-countdown';
import {
  ApiError,
  apiFetch,
  formatEventDate,
  formatEventTime,
  formatInr,
  type PublicEvent,
  type TicketTypeItem,
  type WaitlistEntry,
} from '../../../lib/api';

function OfferClaimBanner({
  entry,
  onExpire,
}: {
  entry: WaitlistEntry;
  onExpire: () => void;
}) {
  const secondsLeft = useWaitlistCountdown(entry.offerExpiresAt, onExpire);
  const expired = Boolean(entry.offerExpiresAt) && secondsLeft === 0;

  if (expired || !entry.offeredBookingId) {
    return (
      <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
        Your waitlist offer expired. Refreshing availability...
      </div>
    );
  }

  return (
    <div
      className="mt-4 rounded-2xl bg-obsidian text-white dark:bg-[#090F0B] border border-mint/50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2.5 text-xs font-semibold">
        <Clock className="w-4 h-4 text-mint shrink-0" />
        <span className="tabular-nums">
          Ticket Available — Claim in{' '}
          <span className="text-mint font-bold">
            {formatCountdownMmSs(secondsLeft)}
          </span>{' '}
          ({entry.quantity} {entry.quantity === 1 ? 'ticket' : 'tickets'})
        </span>
      </div>
      <Link
        href={`/checkout/${entry.offeredBookingId}`}
        className="inline-flex items-center justify-center rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-4 py-2 text-xs transition-colors shrink-0"
      >
        Claim &amp; Pay
      </Link>
    </div>
  );
}

function EventDetailContent() {
  const { eventId } = useParams<{ eventId: string }>();
  const router = useRouter();
  const { user } = useAuth();

  const [event, setEvent] = useState<PublicEvent | null>(null);
  const [tiers, setTiers] = useState<TicketTypeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsAccessCode, setNeedsAccessCode] = useState(false);
  const [accessCode, setAccessCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [waitlistQty, setWaitlistQty] = useState<Record<string, number>>({});
  const [waitlistEntries, setWaitlistEntries] = useState<WaitlistEntry[]>([]);
  const [waitlistBusyId, setWaitlistBusyId] = useState<string | null>(null);
  const [waitlistMessage, setWaitlistMessage] = useState<string | null>(null);
  const [loadedAtMs, setLoadedAtMs] = useState<number>(() => Date.now());
  const [selectedTierId, setSelectedTierId] = useState<string | null>(null);
  const [bookingLoading, setBookingLoading] = useState(false);

  const loadWaitlist = useCallback(async () => {
    if (!user) {
      setWaitlistEntries([]);
      return;
    }
    try {
      const data = await apiFetch<{ entries: WaitlistEntry[] }>('/waitlist/me');
      setWaitlistEntries(data.entries ?? []);
      setLoadedAtMs(Date.now());
    } catch {
      // Keep event page usable even if waitlist status fetch fails
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      try {
        const data = await apiFetch<{ entries: WaitlistEntry[] }>(
          '/waitlist/me',
        );
        if (!active) return;
        setWaitlistEntries(data.entries ?? []);
        setLoadedAtMs(Date.now());
      } catch {
        // Keep event page usable even if waitlist status fetch fails
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  const activeWaitlistByTier = useMemo(() => {
    const map = new Map<string, WaitlistEntry>();
    if (!user) return map;
    for (const entry of waitlistEntries) {
      if (
        entry.event.id === eventId &&
        (entry.status === 'waiting' || entry.status === 'offered')
      ) {
        map.set(entry.ticketType.id, entry);
      }
    }
    return map;
  }, [user, waitlistEntries, eventId]);

  const loadEvent = useCallback(
    async (code?: string) => {
      setLoading(true);
      setError(null);
      try {
        const headers: Record<string, string> = {};
        if (code?.trim()) {
          headers['x-event-access-code'] = code.trim();
        }
        const data = await apiFetch<{
          event: PublicEvent;
          ticketTypes: TicketTypeItem[];
        }>(`/events/${eventId}`, { auth: false, headers });

        setEvent(data.event);
        setTiers(data.ticketTypes ?? []);
        setNeedsAccessCode(false);
        if (data.ticketTypes?.[0]) {
          setSelectedTierId(data.ticketTypes[0].id);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          setNeedsAccessCode(true);
          if (code) setError('Invalid event access code.');
        } else {
          setError(err instanceof ApiError ? err.message : 'Event not found');
        }
      } finally {
        setLoading(false);
      }
    },
    [eventId],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await apiFetch<{
          event: PublicEvent;
          ticketTypes: TicketTypeItem[];
        }>(`/events/${eventId}`, { auth: false });
        if (!active) return;
        setEvent(data.event);
        setTiers(data.ticketTypes ?? []);
        setNeedsAccessCode(false);
        if (data.ticketTypes?.[0]) {
          setSelectedTierId(data.ticketTypes[0].id);
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 403) {
          setNeedsAccessCode(true);
        } else {
          setError(err instanceof ApiError ? err.message : 'Event not found');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [eventId]);

  const { totalCount, totalInPaise } = useMemo(() => {
    let count = 0;
    let sum = 0;
    for (const tier of tiers) {
      const qty = quantities[tier.id] ?? 0;
      count += qty;
      sum += qty * tier.priceInPaise;
    }
    return { totalCount: count, totalInPaise: sum };
  }, [tiers, quantities]);

  function adjustQty(tier: TicketTypeItem, delta: number) {
    const remaining = Math.max(
      0,
      tier.quantity - tier.quantityReserved - tier.quantitySold,
    );
    const minOrder = Math.max(1, tier.minPerOrder || 1);
    const maxAllowed = Math.min(tier.maxPerOrder || 10, remaining);
    setSelectedTierId(tier.id);
    setQuantities((prev) => {
      const current = prev[tier.id] ?? 0;
      let next = current + delta;
      if (delta > 0 && current === 0) {
        next = Math.min(maxAllowed, minOrder);
      } else if (delta < 0 && next < minOrder) {
        next = 0;
      } else {
        next = Math.max(0, Math.min(maxAllowed, next));
      }
      return { ...prev, [tier.id]: next };
    });
  }

  async function handleReserve() {
    if (!user) {
      router.push('/login');
      return;
    }
    if (totalCount === 0 || !event) return;

    setBookingLoading(true);
    setError(null);
    try {
      const items = Object.entries(quantities)
        .filter(([, qty]) => qty > 0)
        .map(([ticketTypeId, quantity]) => ({ ticketTypeId, quantity }));

      const res = await apiFetch<{
        booking: { id: string; status: string; totalInPaise: number };
      }>('/bookings', {
        method: 'POST',
        body: JSON.stringify({
          eventId: event.id,
          items,
          ...(accessCode.trim() ? { accessCode: accessCode.trim() } : {}),
        }),
      });

      if (res.booking.status === 'confirmed') {
        router.push('/tickets');
      } else {
        router.push(`/checkout/${res.booking.id}`);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to reserve tickets',
      );
    } finally {
      setBookingLoading(false);
    }
  }

  function adjustWaitlistQty(tier: TicketTypeItem, delta: number) {
    const minOrder = Math.max(1, tier.minPerOrder || 1);
    const maxOrder = Math.max(minOrder, tier.maxPerOrder || 4);
    setWaitlistQty((prev) => {
      const current = prev[tier.id] ?? minOrder;
      const next = Math.max(minOrder, Math.min(maxOrder, current + delta));
      return { ...prev, [tier.id]: next };
    });
  }

  async function handleJoinWaitlist(tier: TicketTypeItem) {
    if (!user) {
      router.push('/login');
      return;
    }
    if (!event) return;
    const minOrder = Math.max(1, tier.minPerOrder || 1);
    const qty = waitlistQty[tier.id] ?? minOrder;

    setWaitlistBusyId(tier.id);
    setError(null);
    setWaitlistMessage(null);
    try {
      const headers: Record<string, string> = {};
      if (accessCode.trim()) {
        headers['x-event-access-code'] = accessCode.trim();
      }
      const res = await apiFetch<{ entry: WaitlistEntry }>(
        `/events/${event.id}/ticket-types/${tier.id}/waitlist`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            quantity: qty,
            ...(accessCode.trim() ? { accessCode: accessCode.trim() } : {}),
          }),
        },
      );
      setWaitlistEntries((prev) => [
        res.entry,
        ...prev.filter((e) => e.id !== res.entry.id),
      ]);
      setWaitlistMessage(
        `Joined the waitlist for ${tier.name} (Position #${res.entry.queuePosition ?? 1}).`,
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to join waitlist',
      );
    } finally {
      setWaitlistBusyId(null);
    }
  }

  async function handleLeaveWaitlist(tier: TicketTypeItem) {
    if (!event) return;
    setWaitlistBusyId(tier.id);
    setError(null);
    setWaitlistMessage(null);
    try {
      await apiFetch(`/events/${event.id}/ticket-types/${tier.id}/waitlist`, {
        method: 'DELETE',
      });
      await loadWaitlist();
      setWaitlistMessage(`Removed from the waitlist for ${tier.name}.`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to leave waitlist',
      );
    } finally {
      setWaitlistBusyId(null);
    }
  }

  function handleUnlockSubmit(e: FormEvent) {
    e.preventDefault();
    void loadEvent(accessCode);
  }

  return (
    <AppShell hideBottomNav={totalCount > 0}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 md:pt-8 pb-28">
        <div className="flex items-center gap-3 mb-6">
          <Link
            href="/"
            className="w-10 h-10 rounded-full bg-surface border border-line flex items-center justify-center hover:bg-surface-muted transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <span className="text-sm font-semibold text-ink-muted">
            Select General-Admission Passes
          </span>
        </div>

        {loading ? (
          <EventDetailSkeleton />
        ) : needsAccessCode ? (
          <div className="max-w-md mx-auto bg-surface rounded-3xl border border-line p-7 shadow-xs">
            <div className="w-11 h-11 rounded-2xl bg-obsidian text-mint flex items-center justify-center mb-4">
              <KeyRound className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-bold mb-1">Private Event</h1>
            <p className="text-sm text-ink-muted mb-5">
              Enter the organizer access code to view event details and ticket tiers.
            </p>
            {error && (
              <div className="mb-4 rounded-2xl bg-red-50 border border-red-200 px-4 py-2.5 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                {error}
              </div>
            )}
            <form onSubmit={handleUnlockSubmit} className="space-y-3">
              <input
                type="text"
                required
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="Access code"
                className="w-full rounded-2xl border border-line bg-canvas/50 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-obsidian"
              />
              <button
                type="submit"
                className="w-full rounded-full bg-mint text-obsidian font-semibold py-3 text-sm"
              >
                Unlock Event
              </button>
            </form>
          </div>
        ) : !event ? (
          <div className="bg-surface rounded-3xl border border-line p-8 text-center">
            <p className="font-semibold mb-2">{error ?? 'Event not found'}</p>
            <Link href="/" className="text-sm underline">
              Return to Discovery
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Event Summary */}
            <div className="lg:col-span-6 space-y-5">
              <div className="bg-surface rounded-3xl border border-line p-6 shadow-xs">
                {event.coverImageUrl &&
                  /^https?:\/\//i.test(event.coverImageUrl) && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={event.coverImageUrl}
                      alt={event.title}
                      className="w-full h-52 object-cover rounded-2xl mb-4 border border-line"
                    />
                  )}
                <div className="flex items-center gap-2 mb-3">
                  <span className="px-3 py-1 rounded-full bg-surface-muted text-xs font-semibold uppercase tracking-wider">
                    {event.format.replace('_', ' ')}
                  </span>
                  {(event.organizer?.name ?? event.organizerName) && (
                    <span className="text-xs text-ink-muted font-medium">
                      by {event.organizer?.name ?? event.organizerName}
                    </span>
                  )}
                </div>

                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-4">
                  {event.title}
                </h1>

                <div className="space-y-2.5 text-sm text-ink-muted">
                  <div className="flex items-center gap-2.5">
                    <Calendar className="w-4 h-4 text-obsidian shrink-0" />
                    <span>
                      {formatEventDate(event.startsAt, event.timezone)} •{' '}
                      {formatEventTime(event.startsAt, event.timezone)} –{' '}
                      {formatEventTime(event.endsAt, event.timezone)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <MapPin className="w-4 h-4 text-obsidian shrink-0" />
                    <span>
                      {(event.venue?.name ?? event.venueName)
                        ? `${event.venue?.name ?? event.venueName}${(event.venue?.city ?? event.venueCity) ? `, ${event.venue?.city ?? event.venueCity}` : ''}`
                        : event.format === 'online'
                          ? 'Online Event'
                          : 'Venue TBA'}
                    </span>
                  </div>
                </div>

                {(event.description || event.summary) && (
                  <div className="mt-5 pt-5 border-t border-line text-sm text-ink-muted leading-relaxed whitespace-pre-line">
                    {event.description ?? event.summary}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: General-Admission Ticket Tiers (Screen 3 Style) */}
            <div className="lg:col-span-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
                  Ticket Tiers (General Admission)
                </h2>
                <span className="text-xs text-ink-muted">
                  15-min hold at checkout
                </span>
              </div>

              {error && (
                <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                  {error}
                </div>
              )}

              {waitlistMessage && (
                <div className="rounded-2xl bg-mint/20 border border-mint/50 px-4 py-3 text-sm text-ink dark:bg-mint/15">
                  {waitlistMessage}
                </div>
              )}

              {tiers.length === 0 ? (
                <div className="bg-surface rounded-3xl border border-line p-6 text-sm text-ink-muted">
                  Tickets are not on sale yet for this event.
                </div>
              ) : (
                <div className="space-y-3">
                  {tiers.map((tier) => {
                    const remaining =
                      typeof tier.available === 'number'
                        ? Math.max(0, tier.available)
                        : Math.max(
                            0,
                            tier.quantity -
                              tier.quantityReserved -
                              tier.quantitySold,
                          );
                    const qty = quantities[tier.id] ?? 0;
                    const isSelected = selectedTierId === tier.id || qty > 0;
                    const eventUpcoming =
                      new Date(event.startsAt).getTime() > loadedAtMs;
                    const salesEnded =
                      tier.salesEndAt !== null &&
                      new Date(tier.salesEndAt).getTime() <= loadedAtMs;
                    const salesNotStarted =
                      tier.salesStartAt !== null &&
                      new Date(tier.salesStartAt).getTime() > loadedAtMs;
                    const canWaitlist =
                      remaining === 0 &&
                      eventUpcoming &&
                      tier.status !== 'paused' &&
                      !salesEnded &&
                      !salesNotStarted;
                    const waitlistEntry = activeWaitlistByTier.get(tier.id);
                    const desiredWlQty =
                      waitlistQty[tier.id] ?? Math.max(1, tier.minPerOrder || 1);
                    const isBusy = waitlistBusyId === tier.id;

                    return (
                      <div
                        key={tier.id}
                        onClick={() => setSelectedTierId(tier.id)}
                        className={`rounded-3xl p-5 border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#0D1510] text-white border-[#0D1510] dark:bg-surface-muted dark:border-mint shadow-md'
                            : 'bg-surface text-ink border-line hover:border-ink/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <Ticket
                                className={`w-4 h-4 ${isSelected ? 'text-mint' : 'text-ink-muted'}`}
                              />
                              <h3 className="font-bold text-base">{tier.name}</h3>
                              {remaining === 0 && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                    isSelected
                                      ? 'bg-white/15 text-white'
                                      : 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'
                                  }`}
                                >
                                  Sold Out
                                </span>
                              )}
                            </div>
                            <p
                              className={`text-xs mt-1 tabular-nums ${
                                isSelected ? 'text-mint' : 'text-ink-muted'
                              }`}
                            >
                              {remaining} / {tier.quantity} available
                            </p>
                            {tier.description && (
                              <p
                                className={`text-xs mt-2 ${
                                  isSelected ? 'text-white/70' : 'text-ink-muted'
                                }`}
                              >
                                {tier.description}
                              </p>
                            )}
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-xl font-bold tabular-nums">
                              {formatInr(tier.priceInPaise)}
                            </div>
                            {remaining > 0 && (
                              <div
                                className="flex items-center gap-2 mt-3 justify-end"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  disabled={qty === 0}
                                  onClick={() => adjustQty(tier, -1)}
                                  className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors disabled:opacity-40 ${
                                    isSelected
                                      ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                                      : 'border-line bg-canvas text-ink hover:bg-surface-muted'
                                  }`}
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="w-6 text-center text-sm font-bold tabular-nums">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  disabled={qty >= (tier.maxPerOrder || 10)}
                                  onClick={() => adjustQty(tier, 1)}
                                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 ${
                                    isSelected
                                      ? 'bg-mint text-[#0D1510] hover:bg-mint-hover'
                                      : 'bg-ink text-canvas hover:opacity-90'
                                  }`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {waitlistEntry?.status === 'offered' ? (
                          <OfferClaimBanner
                            entry={waitlistEntry}
                            onExpire={() => void loadWaitlist()}
                          />
                        ) : waitlistEntry?.status === 'waiting' ? (
                          <div
                            className={`mt-4 pt-3.5 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              isSelected ? 'border-white/15' : 'border-line'
                            }`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-2 text-xs font-semibold">
                              <Users
                                className={`w-4 h-4 ${isSelected ? 'text-mint' : 'text-ink-muted'}`}
                              />
                              <span className="tabular-nums">
                                Waitlist #{waitlistEntry.queuePosition ?? '—'} ·{' '}
                                {waitlistEntry.quantity}{' '}
                                {waitlistEntry.quantity === 1
                                  ? 'ticket'
                                  : 'tickets'}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleLeaveWaitlist(tier)}
                              className={`rounded-full px-4 py-1.5 text-xs font-semibold border transition-colors disabled:opacity-50 ${
                                isSelected
                                  ? 'border-white/30 text-white hover:bg-white/10'
                                  : 'border-line text-ink hover:bg-surface-muted'
                              }`}
                            >
                              {isBusy ? 'Leaving...' : 'Leave Waitlist'}
                            </button>
                          </div>
                        ) : canWaitlist ? (
                          <div
                            className={`mt-4 pt-3.5 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              isSelected ? 'border-white/15' : 'border-line'
                            }`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {user ? (
                              <>
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`text-xs ${
                                      isSelected
                                        ? 'text-white/75'
                                        : 'text-ink-muted'
                                    }`}
                                  >
                                    Qty
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Decrease waitlist quantity for ${tier.name}`}
                                    disabled={
                                      desiredWlQty <=
                                      Math.max(1, tier.minPerOrder || 1)
                                    }
                                    onClick={() => adjustWaitlistQty(tier, -1)}
                                    className={`w-7 h-7 rounded-full flex items-center justify-center border disabled:opacity-40 ${
                                      isSelected
                                        ? 'border-white/25 bg-white/10 text-white'
                                        : 'border-line bg-canvas text-ink'
                                    }`}
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="w-5 text-center text-xs font-bold tabular-nums">
                                    {desiredWlQty}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Increase waitlist quantity for ${tier.name}`}
                                    disabled={
                                      desiredWlQty >=
                                      Math.max(1, tier.maxPerOrder || 4)
                                    }
                                    onClick={() => adjustWaitlistQty(tier, 1)}
                                    className={`w-7 h-7 rounded-full flex items-center justify-center border disabled:opacity-40 ${
                                      isSelected
                                        ? 'border-white/25 bg-white/10 text-white'
                                        : 'border-line bg-canvas text-ink'
                                    }`}
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleJoinWaitlist(tier)}
                                  className="rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-4 py-2 text-xs transition-colors disabled:opacity-60"
                                >
                                  {isBusy ? 'Joining...' : 'Join Waitlist'}
                                </button>
                              </>
                            ) : (
                              <div className="flex items-center justify-between gap-3 w-full">
                                <span
                                  className={`text-xs ${
                                    isSelected
                                      ? 'text-white/75'
                                      : 'text-ink-muted'
                                  }`}
                                >
                                  Sold out — join the waitlist for releases.
                                </span>
                                <Link
                                  href="/login"
                                  className="rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-4 py-2 text-xs transition-colors shrink-0"
                                >
                                  Sign in to Join
                                </Link>
                              </div>
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Bottom Checkout Bar (Screen 3 Style) */}
      {totalCount > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-surface/95 backdrop-blur-lg border-t border-line p-4">
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
            <div>
              <div className="text-xl font-bold tabular-nums text-ink">
                {formatInr(totalInPaise)}
              </div>
              <div className="text-xs text-ink-muted">
                {totalCount} {totalCount === 1 ? 'Ticket' : 'Tickets'} selected
              </div>
            </div>
            <button
              type="button"
              disabled={bookingLoading}
              onClick={() => void handleReserve()}
              className="rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold px-7 py-3.5 text-sm transition-colors disabled:opacity-60"
            >
              {bookingLoading ? 'Reserving...' : 'Buy Ticket'}
            </button>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function EventDetailPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8">
            <EventDetailSkeleton />
          </div>
        </AppShell>
      }
    >
      <EventDetailContent />
    </Suspense>
  );
}
