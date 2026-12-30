import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/AuthContext';
import {
  ApiError,
  apiFetch,
  formatCountdownMmSs,
  formatEventDate,
  formatInr,
  getSecondsRemaining,
  type BookingSummary,
  type WaitlistEntry,
} from '../../src/lib/api';
import { useTheme } from '../../src/theme/tokens';

function WaitlistCard({
  entry,
  busy,
  onLeave,
  onClaim,
  onViewEvent,
  onExpire,
}: {
  entry: WaitlistEntry;
  busy: boolean;
  onLeave: (entry: WaitlistEntry) => void;
  onClaim: (bookingId: string) => void;
  onViewEvent: (eventId: string) => void;
  onExpire: () => void;
}) {
  const { colors } = useTheme();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (entry.status !== 'offered' || !entry.offerExpiresAt) return;
    const id = setInterval(() => {
      const tick = Date.now();
      setNowMs(tick);
      if (getSecondsRemaining(entry.offerExpiresAt, tick) === 0) {
        onExpire();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [entry.status, entry.offerExpiresAt, onExpire]);

  const secondsLeft =
    entry.status === 'offered'
      ? getSecondsRemaining(entry.offerExpiresAt, nowMs)
      : 0;
  const offerExpired =
    entry.status === 'offered' &&
    Boolean(entry.offerExpiresAt) &&
    secondsLeft === 0;
  const isActiveOffer = entry.status === 'offered' && !offerExpired;
  const displayStatus = offerExpired ? 'expired' : entry.status;

  return (
    <View
      style={[
        styles.bookingCard,
        {
          backgroundColor: isActiveOffer ? '#090F0B' : colors.surface,
          borderColor: isActiveOffer ? colors.mint : colors.line,
        },
      ]}
    >
      <View style={styles.rowBetween}>
        <View
          style={[
            styles.badge,
            {
              backgroundColor: isActiveOffer
                ? colors.mint
                : displayStatus === 'claimed'
                  ? colors.mint
                  : displayStatus === 'waiting'
                    ? colors.warningBg
                    : colors.surfaceMuted,
            },
          ]}
        >
          <Text
            style={[
              styles.badgeText,
              {
                color:
                  isActiveOffer || displayStatus === 'claimed'
                    ? '#0D1510'
                    : displayStatus === 'waiting'
                      ? colors.warningText
                      : colors.inkMuted,
              },
            ]}
          >
            {displayStatus.toUpperCase()}
          </Text>
        </View>
        {entry.status === 'waiting' && entry.queuePosition !== null && (
          <Text style={[styles.refText, { color: colors.inkMuted }]}>
            Queue #{entry.queuePosition}
          </Text>
        )}
        {isActiveOffer && (
          <Text style={{ color: '#4ADE80', fontSize: 12, fontWeight: '700' }}>
            Claim in {formatCountdownMmSs(secondsLeft)}
          </Text>
        )}
      </View>

      <Text
        style={[
          styles.eventTitle,
          { color: isActiveOffer ? '#FFFFFF' : colors.ink },
        ]}
      >
        {entry.event.title}
      </Text>
      <Text
        style={[
          styles.meta,
          {
            color: isActiveOffer ? 'rgba(255,255,255,0.75)' : colors.inkMuted,
          },
        ]}
      >
        {entry.ticketType.name} × {entry.quantity} ·{' '}
        {formatEventDate(entry.event.startsAt, entry.event.timezone)} ·{' '}
        {formatInr(entry.ticketType.priceInPaise * entry.quantity)}
      </Text>

      {isActiveOffer && entry.offeredBookingId && (
        <Pressable
          onPress={() => onClaim(entry.offeredBookingId!)}
          style={styles.mintBtn}
        >
          <Text style={styles.mintBtnText}>Claim &amp; Pay</Text>
        </Pressable>
      )}
      {entry.status === 'waiting' && (
        <Pressable
          disabled={busy}
          onPress={() => onLeave(entry)}
          style={[styles.outlineBtn, { borderColor: colors.line }]}
        >
          <Text style={[styles.outlineBtnText, { color: colors.ink }]}>
            {busy ? 'Leaving...' : 'Leave Waitlist'}
          </Text>
        </Pressable>
      )}
      {(displayStatus === 'expired' || displayStatus === 'cancelled') && (
        <Pressable
          onPress={() => onViewEvent(entry.event.id)}
          style={[styles.outlineBtn, { borderColor: colors.line }]}
        >
          <Text style={[styles.outlineBtnText, { color: colors.ink }]}>
            View Event
          </Text>
        </Pressable>
      )}
    </View>
  );
}

export default function BookingsScreen() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { colors } = useTheme();
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [waitlistEntries, setWaitlistEntries] = useState<WaitlistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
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
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) {
      void loadData();
    }
  }, [authLoading, loadData]);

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
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadData();
            }}
          />
        }
      >
        <Text style={[styles.title, { color: colors.ink }]}>My Bookings</Text>
        <Text style={[styles.sub, { color: colors.inkMuted }]}>
          Track pending reservations, confirmed orders, and waitlist offers.
        </Text>

        {!authLoading && !user ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
              Sign in to view your bookings and waitlist entries.
            </Text>
            <Pressable
              onPress={() => router.push('/login')}
              style={styles.mintBtn}
            >
              <Text style={styles.mintBtnText}>Sign In</Text>
            </Pressable>
          </View>
        ) : loading ? (
          <ActivityIndicator
            size="large"
            color={colors.mint}
            style={{ marginTop: 40 }}
          />
        ) : (
          <>
            {error && (
              <View style={[styles.alert, { backgroundColor: colors.dangerBg }]}>
                <Text style={{ color: colors.dangerText, fontSize: 13 }}>
                  {error}
                </Text>
              </View>
            )}

            <Text style={[styles.sectionTitle, { color: colors.inkMuted }]}>
              WAITLIST &amp; OFFERS
            </Text>
            {waitlistEntries.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  { backgroundColor: colors.surface, borderColor: colors.line },
                ]}
              >
                <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
                  No waitlist entries yet. Join a sold-out tier to get notified
                  when tickets open up.
                </Text>
              </View>
            ) : (
              waitlistEntries.map((entry) => (
                <WaitlistCard
                  key={entry.id}
                  entry={entry}
                  busy={leavingId === entry.id}
                  onLeave={(item) => void handleLeaveWaitlist(item)}
                  onClaim={(bookingId) => router.push(`/checkout/${bookingId}`)}
                  onViewEvent={(eventId) => router.push(`/events/${eventId}`)}
                  onExpire={() => void loadData()}
                />
              ))
            )}

            <Text style={[styles.sectionTitle, { color: colors.inkMuted }]}>
              ORDERS
            </Text>
            {bookings.length === 0 ? (
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.line },
                ]}
              >
                <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
                  No bookings yet. Explore events to reserve your passes.
                </Text>
              </View>
            ) : (
              bookings.map((bk) => (
                <View
                  key={bk.id}
                  style={[
                    styles.bookingCard,
                    { backgroundColor: colors.surface, borderColor: colors.line },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View
                      style={[
                        styles.badge,
                        {
                          backgroundColor:
                            bk.status === 'confirmed'
                              ? colors.mint
                              : bk.status === 'pending'
                                ? colors.warningBg
                                : colors.surfaceMuted,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          {
                            color:
                              bk.status === 'confirmed'
                                ? '#0D1510'
                                : bk.status === 'pending'
                                  ? colors.warningText
                                  : colors.inkMuted,
                          },
                        ]}
                      >
                        {bk.status.toUpperCase()}
                      </Text>
                    </View>
                    <Text style={[styles.refText, { color: colors.inkMuted }]}>
                      {bk.bookingReference}
                    </Text>
                  </View>

                  <Text style={[styles.eventTitle, { color: colors.ink }]}>
                    {bk.eventTitle ?? 'Event Booking'}
                  </Text>
                  <Text style={[styles.meta, { color: colors.inkMuted }]}>
                    {formatEventDate(
                      bk.eventStartsAt ?? bk.createdAt,
                      bk.eventTimezone,
                    )}{' '}
                    · {formatInr(bk.totalInPaise)}
                  </Text>

                  {bk.status === 'pending' && (
                    <Pressable
                      onPress={() => router.push(`/checkout/${bk.id}`)}
                      style={styles.mintBtn}
                    >
                      <Text style={styles.mintBtnText}>Complete Payment</Text>
                    </Pressable>
                  )}
                  {bk.status === 'confirmed' && (
                    <Pressable
                      onPress={() => router.push('/(tabs)/tickets')}
                      style={[styles.darkBtn, { backgroundColor: colors.ink }]}
                    >
                      <Text
                        style={[styles.darkBtnText, { color: colors.canvas }]}
                      >
                        View Tickets
                      </Text>
                    </Pressable>
                  )}
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontSize: 26, fontWeight: '800' },
  sub: { fontSize: 13, marginBottom: 4 },
  sectionTitle: { fontSize: 12, fontWeight: '700', marginTop: 8 },
  alert: { padding: 12, borderRadius: 14 },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 14,
  },
  emptyBox: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
  },
  emptyText: { fontSize: 14, textAlign: 'center' },
  bookingCard: { borderRadius: 22, borderWidth: 1, padding: 16, gap: 8 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  refText: { fontSize: 12, fontWeight: '600' },
  eventTitle: { fontSize: 17, fontWeight: '700' },
  meta: { fontSize: 13 },
  mintBtn: {
    marginTop: 4,
    backgroundColor: '#4ADE80',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  mintBtnText: { color: '#0D1510', fontSize: 13, fontWeight: '700' },
  outlineBtn: {
    marginTop: 4,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  outlineBtnText: { fontSize: 13, fontWeight: '700' },
  darkBtn: {
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  darkBtnText: { fontSize: 13, fontWeight: '700' },
});
