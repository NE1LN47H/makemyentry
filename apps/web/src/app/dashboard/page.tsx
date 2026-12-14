'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  CalendarPlus,
  CheckCircle2,
  MapPin,
  Plus,
  QrCode,
  Ticket,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { DateTimePicker } from '../../components/date-time-picker';
import { CardListSkeleton } from '../../components/skeletons';
import {
  ApiError,
  apiFetch,
  formatEventDate,
  formatInr,
  type OrganizerSummary,
  type PublicEvent,
  type TicketTypeItem,
} from '../../lib/api';

interface VenueItem {
  id: string;
  name: string;
  city: string;
  country: string;
}

interface MemberItem {
  userId: string;
  name: string;
  email: string;
  role: string;
}

type TabKey = 'events' | 'venues' | 'team';

export default function OrganizerDashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const [orgs, setOrgs] = useState<OrganizerSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [tab, setTab] = useState<TabKey>('events');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Org creation
  const [showNewOrg, setShowNewOrg] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');

  // Tab data
  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [venues, setVenues] = useState<VenueItem[]>([]);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [tiersByEvent, setTiersByEvent] = useState<
    Record<string, TicketTypeItem[]>
  >({});

  // Event creation
  const [eventTitle, setEventTitle] = useState('');
  const [eventSlug, setEventSlug] = useState('');
  const [eventFormat, setEventFormat] = useState<
    'in_person' | 'online' | 'hybrid'
  >('in_person');
  const [eventVenueId, setEventVenueId] = useState('');
  const [eventVisibility, setEventVisibility] = useState<'public' | 'private'>(
    'public',
  );
  const [eventAccessCode, setEventAccessCode] = useState('');
  const [eventCoverImageUrl, setEventCoverImageUrl] = useState('');
  const [eventStartsAt, setEventStartsAt] = useState('');
  const [eventEndsAt, setEventEndsAt] = useState('');

  // Tier creation
  const [activeTierEventId, setActiveTierEventId] = useState<string | null>(
    null,
  );
  const [tierName, setTierName] = useState('');
  const [tierPriceRupees, setTierPriceRupees] = useState('499');
  const [tierQty, setTierQty] = useState('100');

  // Venue creation
  const [venueName, setVenueName] = useState('');
  const [venueCity, setVenueCity] = useState('');
  const [venueAddress, setVenueAddress] = useState('');

  // Invite
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<
    'admin' | 'event_manager' | 'staff'
  >('staff');

  const loadOrgs = useCallback(async () => {
    try {
      const data = await apiFetch<{ organizers: OrganizerSummary[] }>(
        '/organizers',
      );
      const list = data.organizers ?? [];
      setOrgs(list);
      if (list[0]) {
        setSelectedOrgId((prev) => prev || list[0]!.id);
      }
    } catch {
      setOrgs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    void (async () => {
      try {
        const data = await apiFetch<{ organizers: OrganizerSummary[] }>(
          '/organizers',
        );
        if (!active) return;
        const list = data.organizers ?? [];
        setOrgs(list);
        if (list[0]) {
          setSelectedOrgId((prev) => prev || list[0]!.id);
        }
      } catch {
        if (active) setOrgs([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, authLoading]);

  const loadOrgWorkspace = useCallback(async (orgId: string) => {
    if (!orgId) return;
    try {
      const [evRes, venRes, memRes] = await Promise.all([
        apiFetch<{ events: PublicEvent[] }>(`/organizers/${orgId}/events`),
        apiFetch<{ venues: VenueItem[] }>(`/organizers/${orgId}/venues`),
        apiFetch<{ members: MemberItem[] }>(`/organizers/${orgId}/members`),
      ]);
      setEvents(evRes.events ?? []);
      setVenues(venRes.venues ?? []);
      setMembers(memRes.members ?? []);
    } catch {
      // ignore partial permission errors (e.g. staff role)
    }
  }, []);

  useEffect(() => {
    if (!selectedOrgId) return;
    let active = true;
    void (async () => {
      try {
        const [evRes, venRes, memRes] = await Promise.all([
          apiFetch<{ events: PublicEvent[] }>(
            `/organizers/${selectedOrgId}/events`,
          ),
          apiFetch<{ venues: VenueItem[] }>(
            `/organizers/${selectedOrgId}/venues`,
          ),
          apiFetch<{ members: MemberItem[] }>(
            `/organizers/${selectedOrgId}/members`,
          ),
        ]);
        if (!active) return;
        setEvents(evRes.events ?? []);
        setVenues(venRes.venues ?? []);
        setMembers(memRes.members ?? []);
      } catch {
        // ignore partial permission errors
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedOrgId]);

  async function handleCreateOrg(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ organizer: OrganizerSummary }>('/organizers', {
        method: 'POST',
        body: JSON.stringify({ name: orgName, slug: orgSlug }),
      });
      setOrgName('');
      setOrgSlug('');
      setShowNewOrg(false);
      setSelectedOrgId(res.organizer.id);
      await loadOrgs();
      setFeedback('Organization created (pending platform admin approval to publish).');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create organization');
    }
  }

  async function handleCreateEvent(e: FormEvent) {
    e.preventDefault();
    if (!selectedOrgId) return;
    setError(null);
    setFeedback(null);
    if (!eventStartsAt || !eventEndsAt) {
      setError('Please select both start and end date/time.');
      return;
    }
    if (new Date(eventEndsAt) <= new Date(eventStartsAt)) {
      setError('End date/time must be after start date/time.');
      return;
    }
    try {
      await apiFetch(`/organizers/${selectedOrgId}/events`, {
        method: 'POST',
        body: JSON.stringify({
          title: eventTitle,
          slug: eventSlug,
          format: eventFormat,
          visibility: eventVisibility,
          ...(eventVenueId ? { venueId: eventVenueId } : {}),
          ...(eventVisibility === 'private' && eventAccessCode.trim()
            ? { accessCode: eventAccessCode.trim() }
            : {}),
          ...(eventCoverImageUrl.trim()
            ? { coverImageUrl: eventCoverImageUrl.trim() }
            : {}),
          startsAt: new Date(eventStartsAt).toISOString(),
          endsAt: new Date(eventEndsAt).toISOString(),
        }),
      });
      setEventTitle('');
      setEventSlug('');
      setEventAccessCode('');
      setEventCoverImageUrl('');
      setFeedback('Event draft created.');
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create event');
    }
  }

  async function handleCancelEvent(eventId: string) {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(
        `/organizers/${selectedOrgId}/events/${eventId}/cancel`,
        { method: 'POST' },
      );
      setFeedback('Event cancelled.');
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to cancel event');
    }
  }

  async function handlePublishEvent(eventId: string) {
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(
        `/organizers/${selectedOrgId}/events/${eventId}/publish`,
        { method: 'POST' },
      );
      setFeedback('Event published!');
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to publish event');
    }
  }

  async function loadTiers(eventId: string) {
    if (activeTierEventId === eventId) {
      setActiveTierEventId(null);
      return;
    }
    setActiveTierEventId(eventId);
    try {
      const res = await apiFetch<{ ticketTypes: TicketTypeItem[] }>(
        `/organizers/${selectedOrgId}/events/${eventId}/ticket-types`,
      );
      setTiersByEvent((prev) => ({
        ...prev,
        [eventId]: res.ticketTypes ?? [],
      }));
    } catch {
      // ignore
    }
  }

  async function handleCreateTier(e: FormEvent, eventId: string) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(
        `/organizers/${selectedOrgId}/events/${eventId}/ticket-types`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: tierName,
            priceInPaise: Math.round(Number(tierPriceRupees) * 100),
            quantity: Number(tierQty),
          }),
        },
      );
      setTierName('');
      const res = await apiFetch<{ ticketTypes: TicketTypeItem[] }>(
        `/organizers/${selectedOrgId}/events/${eventId}/ticket-types`,
      );
      setTiersByEvent((prev) => ({
        ...prev,
        [eventId]: res.ticketTypes ?? [],
      }));
      setFeedback('Ticket tier added.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to add ticket tier');
    }
  }

  async function handleCreateVenue(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/organizers/${selectedOrgId}/venues`, {
        method: 'POST',
        body: JSON.stringify({
          name: venueName,
          city: venueCity,
          addressLine1: venueAddress,
          countryCode: 'IN',
        }),
      });
      setVenueName('');
      setVenueCity('');
      setVenueAddress('');
      setFeedback('Venue added.');
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to add venue');
    }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/organizers/${selectedOrgId}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setInviteEmail('');
      setFeedback('Team invitation sent.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send invite');
    }
  }

  async function handleUpdateMemberRole(
    memberUserId: string,
    role: 'admin' | 'event_manager' | 'staff',
  ) {
    setError(null);
    try {
      await apiFetch(
        `/organizers/${selectedOrgId}/members/${memberUserId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role }),
        },
      );
      setFeedback('Member role updated.');
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to update member role',
      );
    }
  }

  async function handleRemoveMember(memberUserId: string) {
    setError(null);
    try {
      await apiFetch(
        `/organizers/${selectedOrgId}/members/${memberUserId}`,
        { method: 'DELETE' },
      );
      setFeedback('Member removed.');
      await loadOrgWorkspace(selectedOrgId);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to remove member',
      );
    }
  }

  const currentOrg = orgs.find((o) => o.id === selectedOrgId) ?? null;

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 md:pt-9">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Organizer Studio
            </h1>
            <p className="text-sm text-ink-muted">
              Manage organizations, venues, events, ticket tiers, and gate check-in.
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => setShowNewOrg((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full bg-obsidian text-white font-semibold px-4 py-2.5 text-xs"
            >
              <Plus className="w-4 h-4 text-mint" />
              New Organization
            </button>
          )}
        </div>

        {!authLoading && !user ? (
          <div className="bg-surface rounded-3xl border border-line p-8 text-center">
            <p className="text-sm text-ink-muted mb-4">
              Sign in to create or manage an organizer workspace.
            </p>
            <Link
              href="/login"
              className="inline-block rounded-full bg-mint text-obsidian font-semibold px-6 py-2.5 text-sm"
            >
              Sign In
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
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

            {showNewOrg && (
              <form
                onSubmit={(e) => void handleCreateOrg(e)}
                className="bg-surface rounded-3xl border border-line p-6 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1">
                    Organization Name
                  </label>
                  <input
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Indie Live Collective"
                    className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1">
                    URL Slug
                  </label>
                  <input
                    required
                    value={orgSlug}
                    onChange={(e) => setOrgSlug(e.target.value)}
                    placeholder="indie-live"
                    className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-full bg-mint text-obsidian font-semibold py-2.5 px-5 text-sm"
                >
                  Create
                </button>
              </form>
            )}

            {loading ? (
              <CardListSkeleton count={2} />
            ) : orgs.length === 0 ? (
              <div className="bg-surface rounded-3xl border border-line p-8 text-center">
                <Building2 className="w-8 h-8 text-ink-muted mx-auto mb-3" />
                <p className="font-semibold mb-1">No organizations yet</p>
                <p className="text-sm text-ink-muted mb-4">
                  Create your first organizer profile to start hosting events.
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewOrg(true)}
                  className="rounded-full bg-mint text-obsidian font-semibold px-5 py-2.5 text-sm"
                >
                  Create Organization
                </button>
              </div>
            ) : (
              <>
                {/* Organization Switcher & Status */}
                <div className="bg-[#0D1510] text-white dark:bg-surface dark:border dark:border-line rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <select
                      value={selectedOrgId}
                      onChange={(e) => setSelectedOrgId(e.target.value)}
                      className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-sm font-semibold text-white focus:outline-none"
                    >
                      {orgs.map((o) => (
                        <option
                          key={o.id}
                          value={o.id}
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          {o.name}
                        </option>
                      ))}
                    </select>
                    {currentOrg && (
                      <span className="px-3 py-1 rounded-full bg-white/10 text-mint text-xs font-semibold uppercase tracking-wider">
                        {currentOrg.approvalStatus}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 bg-white/10 p-1 rounded-full">
                    {(
                      [
                        { id: 'events', label: 'Events', icon: CalendarPlus },
                        { id: 'venues', label: 'Venues', icon: MapPin },
                        { id: 'team', label: 'Team', icon: Users },
                      ] as const
                    ).map((t) => {
                      const Icon = t.icon;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTab(t.id)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                            tab === t.id
                              ? 'bg-mint text-obsidian'
                              : 'text-white/75 hover:text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Tab: Events */}
                {tab === 'events' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={(e) => void handleCreateEvent(e)}
                      className="lg:col-span-4 bg-surface rounded-3xl border border-line p-5 space-y-3 h-fit"
                    >
                      <h2 className="font-bold text-base">Create Event Draft</h2>
                      <input
                        required
                        value={eventTitle}
                        onChange={(e) => setEventTitle(e.target.value)}
                        placeholder="Event title"
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                      />
                      <input
                        required
                        value={eventSlug}
                        onChange={(e) => setEventSlug(e.target.value)}
                        placeholder="event-slug"
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                      />
                      <select
                        value={eventFormat}
                        onChange={(e) =>
                          setEventFormat(
                            e.target.value as 'in_person' | 'online' | 'hybrid',
                          )
                        }
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm text-ink"
                      >
                        <option
                          value="in_person"
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          In Person
                        </option>
                        <option
                          value="online"
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          Online
                        </option>
                        <option
                          value="hybrid"
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          Hybrid
                        </option>
                      </select>
                      {eventFormat !== 'online' && (
                        <div>
                          <label className="block text-xs font-semibold text-ink-muted mb-1">
                            Venue (required to publish)
                          </label>
                          <select
                            value={eventVenueId}
                            onChange={(e) => setEventVenueId(e.target.value)}
                            className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm text-ink"
                          >
                            <option
                              value=""
                              className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                            >
                              Select a venue...
                            </option>
                            {venues.map((v) => (
                              <option
                                key={v.id}
                                value={v.id}
                                className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                              >
                                {v.name} ({v.city})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <select
                        value={eventVisibility}
                        onChange={(e) =>
                          setEventVisibility(
                            e.target.value as 'public' | 'private',
                          )
                        }
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm text-ink"
                      >
                        <option
                          value="public"
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          Public Discovery
                        </option>
                        <option
                          value="private"
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          Private (Access Code)
                        </option>
                      </select>
                      {eventVisibility === 'private' && (
                        <input
                          required
                          minLength={4}
                          value={eventAccessCode}
                          onChange={(e) => setEventAccessCode(e.target.value)}
                          placeholder="Access code (min 4 chars)"
                          className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                        />
                      )}
                      <input
                        type="url"
                        value={eventCoverImageUrl}
                        onChange={(e) => setEventCoverImageUrl(e.target.value)}
                        placeholder="Cover image URL (optional https://...)"
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                      />
                      <DateTimePicker
                        label="Starts At"
                        value={eventStartsAt}
                        onChange={setEventStartsAt}
                      />
                      <input
                        type="url"
                        value={eventCoverImageUrl}
                        onChange={(e) => setEventCoverImageUrl(e.target.value)}
                        placeholder="Cover image URL (optional https://...)"
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                      />
                      <DateTimePicker
                        label="Ends At"
                        value={eventEndsAt}
                        onChange={setEventEndsAt}
                        minDate={
                          eventStartsAt ? new Date(eventStartsAt) : undefined
                        }
                      />
                      <button
                        type="submit"
                        className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-2.5 text-sm"
                      >
                        Create Draft
                      </button>
                    </form>

                    <div className="lg:col-span-8 space-y-4">
                      {events.length === 0 ? (
                        <div className="bg-surface rounded-3xl border border-line p-8 text-center text-sm text-ink-muted">
                          No events yet for this organization.
                        </div>
                      ) : (
                        events.map((ev) => (
                          <div
                            key={ev.id}
                            className="bg-surface rounded-3xl border border-line p-5 space-y-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="px-2.5 py-0.5 rounded-full bg-surface-muted text-[11px] font-semibold uppercase">
                                    {ev.status}
                                  </span>
                                  <span className="text-xs text-ink-muted">
                                    {formatEventDate(ev.startsAt, ev.timezone)}
                                  </span>
                                </div>
                                <h3 className="font-bold text-lg">{ev.title}</h3>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {ev.status === 'draft' && (
                                  <button
                                    type="button"
                                    onClick={() => void handlePublishEvent(ev.id)}
                                    className="rounded-full bg-mint text-[#0D1510] font-semibold px-3.5 py-1.5 text-xs"
                                  >
                                    Publish
                                  </button>
                                )}
                                {ev.status === 'published' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCancelEvent(ev.id)}
                                    className="rounded-full bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200 font-semibold px-3.5 py-1.5 text-xs"
                                  >
                                    Cancel
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void loadTiers(ev.id)}
                                  className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-3.5 py-1.5 text-xs font-semibold"
                                >
                                  <Ticket className="w-3.5 h-3.5" />
                                  Tiers
                                </button>
                                <Link
                                  href={`/dashboard/events/${ev.id}/check-in?organizerId=${selectedOrgId}`}
                                  className="inline-flex items-center gap-1 rounded-full bg-obsidian text-white px-3.5 py-1.5 text-xs font-semibold"
                                >
                                  <QrCode className="w-3.5 h-3.5 text-mint" />
                                  Check-In
                                </Link>
                              </div>
                            </div>

                            {activeTierEventId === ev.id && (
                              <div className="pt-4 border-t border-line space-y-3">
                                <div className="space-y-2">
                                  {(tiersByEvent[ev.id] ?? []).map((tt) => (
                                    <div
                                      key={tt.id}
                                      className="flex items-center justify-between text-xs bg-canvas/70 rounded-2xl px-3.5 py-2.5"
                                    >
                                      <span className="font-semibold">
                                        {tt.name}
                                      </span>
                                      <span className="tabular-nums text-ink-muted">
                                        {formatInr(tt.priceInPaise)} ·{' '}
                                        {tt.quantitySold}/{tt.quantity} sold
                                      </span>
                                    </div>
                                  ))}
                                </div>

                                <form
                                  onSubmit={(e) => void handleCreateTier(e, ev.id)}
                                  className="grid grid-cols-1 sm:grid-cols-4 gap-2"
                                >
                                  <input
                                    required
                                    value={tierName}
                                    onChange={(e) => setTierName(e.target.value)}
                                    placeholder="Tier name"
                                    className="rounded-2xl border border-line bg-canvas/50 px-3 py-2 text-xs"
                                  />
                                  <input
                                    type="number"
                                    min={0}
                                    required
                                    value={tierPriceRupees}
                                    onChange={(e) =>
                                      setTierPriceRupees(e.target.value)
                                    }
                                    placeholder="Price (INR)"
                                    className="rounded-2xl border border-line bg-canvas/50 px-3 py-2 text-xs"
                                  />
                                  <input
                                    type="number"
                                    min={1}
                                    required
                                    value={tierQty}
                                    onChange={(e) => setTierQty(e.target.value)}
                                    placeholder="Quantity"
                                    className="rounded-2xl border border-line bg-canvas/50 px-3 py-2 text-xs"
                                  />
                                  <button
                                    type="submit"
                                    className="rounded-full bg-obsidian text-white font-semibold py-2 text-xs"
                                  >
                                    Add Tier
                                  </button>
                                </form>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* Tab: Venues */}
                {tab === 'venues' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={(e) => void handleCreateVenue(e)}
                      className="lg:col-span-4 bg-surface rounded-3xl border border-line p-5 space-y-3 h-fit"
                    >
                      <h2 className="font-bold text-base">Add Venue</h2>
                      <input
                        required
                        value={venueName}
                        onChange={(e) => setVenueName(e.target.value)}
                        placeholder="Venue name"
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                      />
                      <input
                        required
                        value={venueCity}
                        onChange={(e) => setVenueCity(e.target.value)}
                        placeholder="City"
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                      />
                      <input
                        required
                        value={venueAddress}
                        onChange={(e) => setVenueAddress(e.target.value)}
                        placeholder="Address"
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                      />
                      <button
                        type="submit"
                        className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-2.5 text-sm"
                      >
                        Save Venue
                      </button>
                    </form>
                    <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {venues.map((v) => (
                        <div
                          key={v.id}
                          className="bg-surface rounded-3xl border border-line p-5"
                        >
                          <h3 className="font-bold">{v.name}</h3>
                          <p className="text-xs text-ink-muted mt-1">{v.city}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tab: Team */}
                {tab === 'team' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={(e) => void handleInvite(e)}
                      className="lg:col-span-4 bg-surface rounded-3xl border border-line p-5 space-y-3 h-fit"
                    >
                      <h2 className="font-bold text-base">Invite Team Member</h2>
                      <input
                        type="email"
                        required
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="staff@example.com"
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm"
                      />
                      <select
                        value={inviteRole}
                        onChange={(e) =>
                          setInviteRole(
                            e.target.value as 'admin' | 'event_manager' | 'staff',
                          )
                        }
                        className="w-full rounded-2xl border border-line bg-canvas/50 px-3.5 py-2.5 text-sm text-ink"
                      >
                        <option
                          value="staff"
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          Staff (Gate Check-in)
                        </option>
                        <option
                          value="event_manager"
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          Event Manager
                        </option>
                        <option
                          value="admin"
                          className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                        >
                          Admin
                        </option>
                      </select>
                      <button
                        type="submit"
                        className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-2.5 text-sm"
                      >
                        Send Invitation
                      </button>
                    </form>
                    <div className="lg:col-span-8 space-y-3">
                      {members.map((m) => (
                        <div
                          key={m.userId}
                          className="bg-surface rounded-3xl border border-line p-4 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div>
                            <p className="font-semibold text-sm">{m.name}</p>
                            <p className="text-xs text-ink-muted">{m.email}</p>
                          </div>
                          {m.role === 'owner' ? (
                            <span className="px-3 py-1 rounded-full bg-surface-muted text-xs font-semibold uppercase">
                              owner
                            </span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <select
                                aria-label={`Role for ${m.name}`}
                                value={m.role}
                                onChange={(e) =>
                                  void handleUpdateMemberRole(
                                    m.userId,
                                    e.target.value as
                                      | 'admin'
                                      | 'event_manager'
                                      | 'staff',
                                  )
                                }
                                className="rounded-full border border-line bg-canvas px-3 py-1 text-xs font-semibold text-ink"
                              >
                                <option
                                  value="staff"
                                  className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                                >
                                  staff
                                </option>
                                <option
                                  value="event_manager"
                                  className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                                >
                                  event_manager
                                </option>
                                <option
                                  value="admin"
                                  className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                                >
                                  admin
                                </option>
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleRemoveMember(m.userId)}
                                className="rounded-full bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200 px-3 py-1 text-xs font-semibold"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
