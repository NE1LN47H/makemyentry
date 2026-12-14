import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/context/AuthContext';
import {
  apiFetch,
  formatEventDate,
  formatEventTime,
  type PublicEvent,
} from '../../src/lib/api';
import { useTheme } from '../../src/theme/tokens';

type FormatFilter = 'all' | 'in_person' | 'online' | 'hybrid';

const FORMAT_TABS: Array<{ id: FormatFilter; label: string }> = [
  { id: 'all', label: 'All Events' },
  { id: 'in_person', label: 'In Person' },
  { id: 'online', label: 'Online' },
  { id: 'hybrid', label: 'Hybrid' },
];

export default function DiscoverScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { mode, colors, toggleTheme } = useTheme();

  const [events, setEvents] = useState<PublicEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [format, setFormat] = useState<FormatFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedDay, setSelectedDay] = useState<string>('all');

  async function fetchEvents() {
    try {
      const params = new URLSearchParams();
      if (format !== 'all') params.set('format', format);
      if (search.trim()) params.set('q', search.trim());
      const qs = params.toString();
      const data = await apiFetch<{ events: PublicEvent[] }>(
        `/events${qs ? `?${qs}` : ''}`,
        { auth: false },
      );
      setEvents(data.events ?? []);
    } catch {
      setEvents([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void fetchEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void fetchEvents();
            }}
          />
        }
      >
        {/* Top Bar */}
        <View style={styles.topRow}>
          <View style={styles.brandRow}>
            <View style={styles.logoBox}>
              <Text style={styles.logoLetter}>M</Text>
            </View>
            <View>
              <Text style={[styles.greetingMuted, { color: colors.inkMuted }]}>
                {user ? 'Welcome back,' : 'Discover live events'}
              </Text>
              <Text style={[styles.greetingName, { color: colors.ink }]}>
                {user ? user.name : 'MakeMyEntry'}
              </Text>
            </View>
          </View>

          <Pressable
            onPress={toggleTheme}
            style={[
              styles.iconBtn,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Ionicons
              name={mode === 'dark' ? 'sunny-outline' : 'moon-outline'}
              size={18}
              color={mode === 'dark' ? colors.mint : colors.ink}
            />
          </Pressable>
        </View>

        <Text style={[styles.heroTitle, { color: colors.ink }]}>
          Book Tickets
        </Text>

        {/* Format Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabsScroll}
          contentContainerStyle={[
            styles.tabsContainer,
            { backgroundColor: colors.surface, borderColor: colors.line },
          ]}
        >
          {FORMAT_TABS.map((tab) => {
            const active = format === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => setFormat(tab.id)}
                style={[
                  styles.tabPill,
                  active && { backgroundColor: colors.ink },
                ]}
              >
                <Text
                  style={[
                    styles.tabText,
                    { color: active ? colors.canvas : colors.inkMuted },
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Search Input */}
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.line },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={colors.inkMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search events, venues, or cities..."
            placeholderTextColor={colors.inkMuted}
            style={[styles.searchInput, { color: colors.ink }]}
          />
        </View>

        {/* Date Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.dateStrip}
        >
          <Pressable
            onPress={() => setSelectedDay('all')}
            style={[
              styles.allDatesChip,
              {
                backgroundColor:
                  selectedDay === 'all' ? colors.ink : colors.surface,
                borderColor: colors.line,
              },
            ]}
          >
            <Text
              style={[
                styles.allDatesText,
                { color: selectedDay === 'all' ? colors.canvas : colors.inkMuted },
              ]}
            >
              All Dates
            </Text>
          </Pressable>
          {dateChips.map((chip) => {
            const active = selectedDay === chip.key;
            return (
              <Pressable
                key={chip.key}
                onPress={() => setSelectedDay(chip.key)}
                style={[
                  styles.dateChip,
                  {
                    backgroundColor: colors.surface,
                    borderColor: active ? colors.ink : colors.line,
                  },
                ]}
              >
                <Text style={[styles.dateDay, { color: colors.ink }]}>
                  {chip.day}
                </Text>
                <Text style={[styles.dateMonth, { color: colors.inkMuted }]}>
                  {chip.month}
                </Text>
                {active && <View style={styles.mintDot} />}
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Events */}
        {loading ? (
          <ActivityIndicator
            size="large"
            color={colors.mint}
            style={{ marginTop: 40 }}
          />
        ) : filteredEvents.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Ionicons
              name="sparkles-outline"
              size={28}
              color={colors.inkMuted}
            />
            <Text style={[styles.emptyTitle, { color: colors.ink }]}>
              No matching events yet
            </Text>
            <Text style={[styles.emptySub, { color: colors.inkMuted }]}>
              Try clearing your filters or check back soon.
            </Text>
          </View>
        ) : (
          <View style={styles.listGap}>
            {featured && (
              <Pressable
                onPress={() => router.push(`/events/${featured.id}`)}
                style={[
                  styles.featuredCard,
                  {
                    backgroundColor: mode === 'dark' ? colors.surface : '#0D1510',
                    borderColor: colors.line,
                    borderWidth: mode === 'dark' ? 1 : 0,
                  },
                ]}
              >
                <View style={styles.featuredTop}>
                  <View style={styles.featuredBadge}>
                    <Text style={styles.featuredBadgeText}>
                      {featured.format.replace('_', ' ').toUpperCase()}
                    </Text>
                  </View>
                  <Text style={styles.featuredDate}>
                    {formatEventDate(featured.startsAt, featured.timezone)}
                  </Text>
                </View>

                <Text style={styles.featuredTitle}>{featured.title}</Text>

                <View style={styles.timelineBox}>
                  <View>
                    <Text style={styles.timelineTime}>
                      {formatEventTime(featured.startsAt, featured.timezone)}
                    </Text>
                    <Text style={styles.timelineSub}>Doors Open</Text>
                  </View>
                  <Text style={styles.timelineLive}>••• LIVE •••</Text>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.timelineTime}>
                      {formatEventTime(featured.endsAt, featured.timezone)}
                    </Text>
                    <Text style={styles.timelineSub}>Ends</Text>
                  </View>
                </View>

                <View style={styles.featuredFooter}>
                  <Text style={styles.featuredVenue} numberOfLines={1}>
                    {featured.venue?.name
                      ? `${featured.venue.name}${featured.venue.city ? `, ${featured.venue.city}` : ''}`
                      : featured.format === 'online'
                        ? 'Online Stream'
                        : 'Venue TBA'}
                  </Text>
                  <View style={styles.ctaPill}>
                    <Text style={styles.ctaPillText}>Get Passes</Text>
                  </View>
                </View>
              </Pressable>
            )}

            {restEvents.map((ev) => (
              <Pressable
                key={ev.id}
                onPress={() => router.push(`/events/${ev.id}`)}
                style={[
                  styles.eventCard,
                  { backgroundColor: colors.surface, borderColor: colors.line },
                ]}
              >
                {ev.coverImageUrl && /^https?:\/\//i.test(ev.coverImageUrl) && (
                  <Image
                    source={{ uri: ev.coverImageUrl }}
                    style={styles.coverImg}
                  />
                )}
                <View style={styles.cardMetaRow}>
                  <View
                    style={[
                      styles.formatTag,
                      { backgroundColor: colors.surfaceMuted },
                    ]}
                  >
                    <Text style={[styles.formatTagText, { color: colors.ink }]}>
                      {ev.format.replace('_', ' ').toUpperCase()}
                    </Text>
                  </View>
                  <Text style={[styles.cardDate, { color: colors.inkMuted }]}>
                    {formatEventDate(ev.startsAt, ev.timezone)}
                  </Text>
                </View>
                <Text style={[styles.cardTitle, { color: colors.ink }]}>
                  {ev.title}
                </Text>
                <Text style={[styles.cardVenue, { color: colors.inkMuted }]}>
                  {ev.venue?.city ?? ev.venue?.name ?? 'Online'}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 16, paddingBottom: 32, gap: 14 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#0D1510',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoLetter: { color: '#4ADE80', fontWeight: '700', fontSize: 16 },
  greetingMuted: { fontSize: 12, fontWeight: '500' },
  greetingName: { fontSize: 15, fontWeight: '700' },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  tabsScroll: { flexGrow: 0 },
  tabsContainer: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
    gap: 4,
  },
  tabPill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999 },
  tabText: { fontSize: 12, fontWeight: '700' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 46,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14 },
  dateStrip: { gap: 8, paddingVertical: 2 },
  allDatesChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: 'center',
  },
  allDatesText: { fontSize: 12, fontWeight: '700' },
  dateChip: {
    minWidth: 56,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
  },
  dateDay: { fontSize: 14, fontWeight: '700' },
  dateMonth: { fontSize: 11, fontWeight: '500' },
  mintDot: {
    width: 14,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#4ADE80',
    marginTop: 4,
  },
  emptyCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
  emptySub: { fontSize: 13, textAlign: 'center' },
  listGap: { gap: 14 },
  featuredCard: { borderRadius: 24, padding: 20, gap: 14 },
  featuredTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  featuredBadge: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  featuredBadgeText: { color: '#4ADE80', fontSize: 11, fontWeight: '700' },
  featuredDate: { color: 'rgba(255,255,255,0.7)', fontSize: 12 },
  featuredTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '700' },
  timelineBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  timelineTime: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  timelineSub: { color: 'rgba(255,255,255,0.6)', fontSize: 11 },
  timelineLive: { color: '#4ADE80', fontSize: 11, fontWeight: '700' },
  featuredFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  featuredVenue: { color: 'rgba(255,255,255,0.8)', fontSize: 13, flex: 1 },
  ctaPill: {
    backgroundColor: '#4ADE80',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
  },
  ctaPillText: { color: '#0D1510', fontSize: 13, fontWeight: '700' },
  eventCard: { borderRadius: 22, borderWidth: 1, padding: 16, gap: 8 },
  coverImg: { width: '100%', height: 140, borderRadius: 14, marginBottom: 4 },
  cardMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  formatTag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  formatTagText: { fontSize: 10, fontWeight: '700' },
  cardDate: { fontSize: 12 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  cardVenue: { fontSize: 12 },
});
