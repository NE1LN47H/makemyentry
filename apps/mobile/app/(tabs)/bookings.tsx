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
  apiFetch,
  formatEventDate,
  formatInr,
  type BookingSummary,
} from '../../src/lib/api';
import { useTheme } from '../../src/theme/tokens';

export default function BookingsScreen() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { colors } = useTheme();
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadBookings = useCallback(async () => {
    if (!user) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const data = await apiFetch<{ bookings: BookingSummary[] }>('/bookings');
      setBookings(data.bookings ?? []);
    } catch {
      setBookings([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) {
      void loadBookings();
    }
  }, [authLoading, loadBookings]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadBookings();
            }}
          />
        }
      >
        <Text style={[styles.title, { color: colors.ink }]}>My Bookings</Text>
        <Text style={[styles.sub, { color: colors.inkMuted }]}>
          Track pending reservations and confirmed event orders.
        </Text>

        {!authLoading && !user ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.emptyText, { color: colors.inkMuted }]}>
              Sign in to view your bookings.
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
        ) : bookings.length === 0 ? (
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
                {formatEventDate(bk.eventStartsAt ?? bk.createdAt, bk.eventTimezone)}{' '}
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
                  <Text style={[styles.darkBtnText, { color: colors.canvas }]}>
                    View Tickets
                  </Text>
                </Pressable>
              )}
            </View>
          ))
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
  card: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 14,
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
  darkBtn: {
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  darkBtnText: { fontSize: 13, fontWeight: '700' },
});
