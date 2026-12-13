'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  MapPin,
  Search,
  Sparkles,
  User,
} from 'lucide-react';
import { AppShell } from '../components/app-shell';
import { useAuth } from '../components/auth-provider';
import {
  apiFetch,
  formatEventDate,
  formatEventTime,
  type PublicEvent,
} from '../lib/api';

type FormatFilter = 'all' | 'in_person' | 'online' | 'hybrid';

const FORMAT_TABS: Array<{ id: FormatFilter; label: string }> = [
  { id: 'all', label: 'All Events' },
  { id: 'in_person', label: 'In Person' },
  { id: 'online', label: 'Online' },
  { id: 'hybrid', label: 'Hybrid' },
];

export default function DiscoverPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [format, setFormat] = useState<FormatFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedDay, setSelectedDay] = useState<string>('all');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const params = new URLSearchParams();
        if (format !== 'all') params.set('format', format);
        if (search.trim()) params.set('q', search.trim());
        const qs = params.toString();
        const data = await apiFetch<{ events: PublicEvent[] }>(
          `/events${qs ? `?${qs}` : ''}`,
          { auth: false },
        );
        if (active) setEvents(data.events ?? []);
      } catch {
        if (active) setEvents([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [format, search]);

  function toLocalDateKey(iso: string): string {
    const d = new Date(iso);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  const dateChips = useMemo(() => {
    const seen = new Map<string, { key: string; day: string; month: string }>();
    for (const ev of events) {
      const d = new Date(ev.startsAt);
      const key = toLocalDateKey(ev.startsAt);
      if (!seen.has(key)) {
        seen.set(key, {
          key,
          day: String(d.getDate()),
          month: d.toLocaleString('en-US', { month: 'short' }),
        });
      }
    }
    return Array.from(seen.values()).slice(0, 6);
  }, [events]);

  const filteredEvents = useMemo(() => {
    if (selectedDay === 'all') return events;
    return events.filter((ev) => toLocalDateKey(ev.startsAt) === selectedDay);
  }, [events, selectedDay]);

  const featured = filteredEvents[0] ?? null;
  const restEvents = filteredEvents.slice(1);

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 md:pt-8">
        {/* Greeting Bar (Desktop + Clean Mobile Subheader) */}
        <div className="hidden md:flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-ink text-mint flex items-center justify-center font-semibold text-sm shadow-sm">
              {user ? user.name.slice(0, 2).toUpperCase() : <User className="w-4 h-4" />}
            </div>
            <div>
              <p className="text-xs text-ink-muted font-medium">
                {user ? 'Welcome back,' : 'Discover live experiences'}
              </p>
              <p className="text-sm font-semibold text-ink">
                {user ? user.name : 'MakeMyEntry'}
              </p>
            </div>
          </div>
        </div>

        {/* Hero Heading + Segmented Format Tabs */}
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-5">
          <div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-ink">
              Book Tickets
            </h1>
            <p className="text-sm text-ink-muted mt-1">
              Curated concerts, summits, and community gatherings with instant QR passes.
            </p>
          </div>

          <div className="inline-flex p-1 rounded-full bg-surface border border-line self-start">
            {FORMAT_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFormat(tab.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  format === tab.id
                    ? 'bg-ink text-canvas'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search + Date Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 mb-7">
          <div className="lg:col-span-5 bg-surface rounded-3xl border border-line p-2 flex items-center gap-2 shadow-xs">
            <Search className="w-4 h-4 text-ink-muted ml-3 shrink-0" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search events, venues, or cities..."
              className="w-full bg-transparent py-2 pr-3 text-sm focus:outline-none"
            />
          </div>

          <div className="lg:col-span-7 flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedDay('all')}
                className={`shrink-0 px-4 py-2.5 rounded-2xl border text-xs font-semibold transition-colors ${
                  selectedDay === 'all'
                    ? 'bg-ink text-canvas border-ink'
                    : 'bg-surface text-ink-muted border-line hover:text-ink'
                }`}
            >
              All Dates
            </button>
            {dateChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setSelectedDay(chip.key)}
                className={`shrink-0 min-w-[60px] px-3 py-2 rounded-2xl border text-center transition-colors ${
                  selectedDay === chip.key
                    ? 'bg-surface border-obsidian shadow-xs text-ink'
                    : 'bg-surface/60 border-line text-ink-muted hover:bg-surface'
                }`}
              >
                <div className="text-sm font-bold leading-tight tabular-nums">
                  {chip.day}
                </div>
                <div className="text-[11px] font-medium">{chip.month}</div>
                {selectedDay === chip.key && (
                  <span className="block w-4 h-1 rounded-full bg-mint mx-auto mt-1" />
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-56 rounded-3xl bg-surface/70 border border-line animate-pulse"
              />
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="bg-surface rounded-3xl border border-line p-10 text-center">
            <Sparkles className="w-8 h-8 text-ink-muted mx-auto mb-3" />
            <h2 className="text-lg font-semibold mb-1">No matching events yet</h2>
            <p className="text-sm text-ink-muted mb-5">
              Try clearing your filters or publish your own event from the Organizer dashboard.
            </p>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-full bg-mint text-[#0D1510] font-semibold px-5 py-2.5 text-sm"
            >
              Host an Event
            </Link>
          </div>
        ) : (
          <div className="space-y-7">
            {/* Featured Obsidian Event Card (Screen 1 Dark Card) */}
            {featured && (
              <section>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-muted">
                    Featured Next
                  </h2>
                </div>
                <Link
                  href={`/events/${featured.id}`}
                  className="block rounded-3xl bg-[#0D1510] text-white dark:bg-surface dark:border dark:border-line p-6 sm:p-7 shadow-lg hover:opacity-95 transition-all"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-mint text-xs font-semibold uppercase tracking-wider">
                      {featured.format.replace('_', ' ')}
                    </span>
                    <span className="text-xs text-white/70 font-medium">
                      {formatEventDate(featured.startsAt, featured.timezone)}
                    </span>
                  </div>

                  <h3 className="text-xl sm:text-2xl font-bold tracking-tight mb-4">
                    {featured.title}
                  </h3>

                  <div className="grid grid-cols-3 items-center gap-2 py-4 border-y border-white/10 mb-5">
                    <div>
                      <div className="text-lg sm:text-xl font-bold tabular-nums">
                        {formatEventTime(featured.startsAt, featured.timezone)}
                      </div>
                      <div className="text-xs text-white/60">Doors Open</div>
                    </div>
                    <div className="flex items-center justify-center gap-1.5 text-mint">
                      <span className="h-2 w-2 rounded-full bg-mint" />
                      <span className="flex-1 border-t border-dashed border-white/25" />
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
                        Live
                      </span>
                      <span className="flex-1 border-t border-dashed border-white/25" />
                      <span className="h-2 w-2 rounded-full border border-mint" />
                    </div>
                    <div className="text-right">
                      <div className="text-lg sm:text-xl font-bold tabular-nums">
                        {formatEventTime(featured.endsAt, featured.timezone)}
                      </div>
                      <div className="text-xs text-white/60">Ends</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2 text-sm text-white/80 truncate">
                      <MapPin className="w-4 h-4 text-mint shrink-0" />
                      <span className="truncate">
                        {(featured.venue?.name ?? featured.venueName)
                          ? `${featured.venue?.name ?? featured.venueName}${(featured.venue?.city ?? featured.venueCity) ? `, ${featured.venue?.city ?? featured.venueCity}` : ''}`
                          : featured.format === 'online'
                            ? 'Online Stream'
                            : 'Venue TBA'}
                      </span>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-mint text-[#0D1510] font-semibold px-4 py-2 text-xs sm:text-sm">
                      Get Passes <ArrowUpRight className="w-4 h-4" />
                    </span>
                  </div>
                </Link>
              </section>
            )}

            {/* Remaining Events Grid */}
            {restEvents.length > 0 && (
              <section>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-ink-muted mb-3">
                  More Upcoming Events
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {restEvents.map((ev) => (
                    <Link
                      key={ev.id}
                      href={`/events/${ev.id}`}
                      className="group bg-surface rounded-3xl border border-line p-5 flex flex-col justify-between hover:border-obsidian/40 transition-all shadow-xs"
                    >
                      <div>
                        {ev.coverImageUrl &&
                          /^https?:\/\//i.test(ev.coverImageUrl) && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={ev.coverImageUrl}
                              alt={ev.title}
                              className="w-full h-36 object-cover rounded-2xl mb-3 border border-line"
                            />
                          )}
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span className="px-2.5 py-1 rounded-full bg-surface-muted text-[11px] font-semibold uppercase tracking-wider text-ink">
                            {ev.format.replace('_', ' ')}
                          </span>
                          <span className="text-xs text-ink-muted font-medium flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" />
                            {formatEventDate(ev.startsAt, ev.timezone)}
                          </span>
                        </div>
                        <h3 className="text-lg font-bold tracking-tight text-ink group-hover:underline mb-2">
                          {ev.title}
                        </h3>
                        {ev.summary && (
                          <p className="text-xs text-ink-muted line-clamp-2 mb-4">
                            {ev.summary}
                          </p>
                        )}
                      </div>

                      <div className="pt-3 border-t border-line flex items-center justify-between text-xs">
                        <span className="text-ink-muted truncate flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          {ev.venue?.city ?? ev.venueCity ?? ev.venue?.name ?? ev.venueName ?? 'Online'}
                        </span>
                        <span className="font-semibold text-ink shrink-0 inline-flex items-center gap-1">
                          Select Tier <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
