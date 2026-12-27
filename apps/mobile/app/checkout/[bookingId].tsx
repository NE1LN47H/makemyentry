import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  ApiError,
  apiFetch,
  formatInr,
  type BookingSummary,
} from '../../src/lib/api';
import { useTheme } from '../../src/theme/tokens';

interface BookingDetailResponse {
  booking: BookingSummary;
  items: Array<{
    id: string;
    ticketTypeName?: string;
    quantity: number;
    totalPriceInPaise: number;
  }>;
}

export default function CheckoutScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const router = useRouter();
  const { colors } = useTheme();

  const [detail, setDetail] = useState<BookingDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [paying, setPaying] = useState(false);
  const [stubOrderId, setStubOrderId] = useState<string | null>(null);
  const [orderInfo, setOrderInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const data = await apiFetch<BookingDetailResponse>(
          `/bookings/${bookingId}`,
        );
        setDetail(data);
        if (data.booking.expiresAt) {
          const diff = Math.max(
            0,
            Math.floor(
              (new Date(data.booking.expiresAt).getTime() - Date.now()) / 1000,
            ),
          );
          setSecondsLeft(diff);
        }
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Unable to load booking',
        );
      } finally {
        setLoading(false);
      }
    })();
  }, [bookingId]);

  useEffect(() => {
    if (!detail || detail.booking.status !== 'pending' || !secondsLeft) return;
    const id = setInterval(() => {
      setSecondsLeft((s) => (s === null ? null : Math.max(0, s - 1)));
    }, 1000);
    return () => clearInterval(id);
  }, [detail, secondsLeft]);

  async function handleCreateOrder() {
    if (!detail) return;
    setPaying(true);
    setError(null);
    try {
      const order = await apiFetch<{
        providerOrderId: string;
        keyId?: string;
      }>('/payments/orders', {
        method: 'POST',
        body: JSON.stringify({ bookingId: detail.booking.id }),
      });
      if (order.keyId === 'rzp_test_stub') {
        setStubOrderId(order.providerOrderId);
        setOrderInfo(
          `Stub order ${order.providerOrderId} created (Mock Test Mode). Tap below to simulate payment success.`,
        );
      } else {
        setOrderInfo(
          `Order ${order.providerOrderId} initialized. Complete payment to receive your QR tickets.`,
        );
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to start payment',
      );
    } finally {
      setPaying(false);
    }
  }

  async function handleSimulateMockPayment() {
    if (!detail) return;
    setPaying(true);
    setError(null);
    try {
      await apiFetch('/payments/orders/mock-confirm', {
        method: 'POST',
        body: JSON.stringify({ bookingId: detail.booking.id }),
      });
      const updated = await apiFetch<BookingDetailResponse>(
        `/bookings/${bookingId}`,
      );
      setDetail(updated);
      setStubOrderId(null);
      setOrderInfo(null);
      router.replace('/(tabs)/tickets');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to confirm mock payment',
      );
    } finally {
      setPaying(false);
    }
  }

  const safeSeconds = secondsLeft ?? 0;
  const mm = String(Math.floor(safeSeconds / 60)).padStart(2, '0');
  const ss = String(safeSeconds % 60).padStart(2, '0');

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <View style={styles.topHeader}>
        <Pressable
          onPress={() => router.back()}
          style={[
            styles.backBtn,
            { backgroundColor: colors.surface, borderColor: colors.line },
          ]}
        >
          <Ionicons name="chevron-back" size={20} color={colors.ink} />
        </Pressable>
        <Text style={[styles.headerLabel, { color: colors.inkMuted }]}>
          Checkout & Reservation Hold
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.container}>
        {loading ? (
          <ActivityIndicator
            size="large"
            color={colors.mint}
            style={{ marginTop: 40 }}
          />
        ) : !detail ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Text style={{ color: colors.dangerText }}>
              {error ?? 'Booking not found'}
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
                  {detail.booking.bookingReference}
                </Text>
                <Text style={[styles.title, { color: colors.ink }]}>
                  {detail.booking.eventTitle ?? 'Complete Your Booking'}
                </Text>
              </View>
              {detail.booking.status === 'pending' && (
                <View style={styles.timerBadge}>
                  <Text style={styles.timerText}>
                    {mm}:{ss}
                  </Text>
                </View>
              )}
            </View>

            {error && (
              <View style={[styles.alert, { backgroundColor: colors.dangerBg }]}>
                <Text style={{ color: colors.dangerText, fontSize: 13 }}>
                  {error}
                </Text>
              </View>
            )}

            {orderInfo && (
              <View
                style={[styles.alert, { backgroundColor: colors.surfaceMuted }]}
              >
                <Text style={{ color: colors.ink, fontSize: 13 }}>
                  {orderInfo}
                </Text>
              </View>
            )}

            <View
              style={[
                styles.summaryBox,
                { backgroundColor: colors.canvas, borderColor: colors.line },
              ]}
            >
              {detail.items.map((item) => (
                <View key={item.id} style={styles.rowBetween}>
                  <Text style={{ color: colors.inkMuted, fontSize: 14 }}>
                    {item.ticketTypeName ?? 'Pass'} × {item.quantity}
                  </Text>
                  <Text
                    style={{
                      color: colors.ink,
                      fontSize: 14,
                      fontWeight: '600',
                    }}
                  >
                    {formatInr(item.totalPriceInPaise)}
                  </Text>
                </View>
              ))}
              <View style={[styles.totalRow, { borderTopColor: colors.line }]}>
                <Text
                  style={{ color: colors.ink, fontSize: 16, fontWeight: '700' }}
                >
                  Total
                </Text>
                <Text
                  style={{ color: colors.ink, fontSize: 18, fontWeight: '800' }}
                >
                  {formatInr(detail.booking.totalInPaise)}
                </Text>
              </View>
            </View>

            {detail.booking.status === 'confirmed' ? (
              <Pressable
                onPress={() => router.replace('/(tabs)/tickets')}
                style={styles.mintBtn}
              >
                <Text style={styles.mintBtnText}>Open Ticket Wallet</Text>
              </Pressable>
            ) : detail.booking.status !== 'pending' ||
              (Boolean(detail.booking.expiresAt) && secondsLeft === 0) ? (
              <View style={[styles.alert, { backgroundColor: colors.dangerBg }]}>
                <Text style={{ color: colors.dangerText, fontSize: 13 }}>
                  This reservation has expired.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {stubOrderId && (
                  <Pressable
                    disabled={paying}
                    onPress={() => void handleSimulateMockPayment()}
                    style={styles.mockBtn}
                  >
                    <Text style={styles.mockBtnText}>
                      {paying
                        ? 'Confirming Mock Payment...'
                        : 'Simulate Mock Payment Success'}
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  disabled={paying}
                  onPress={() => void handleCreateOrder()}
                  style={styles.mintBtn}
                >
                  <Text style={styles.mintBtnText}>
                    {paying
                      ? 'Preparing Order...'
                      : `Pay ${formatInr(detail.booking.totalInPaise)}`}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerLabel: { fontSize: 13, fontWeight: '600' },
  container: { padding: 16 },
  card: { borderRadius: 24, borderWidth: 1, padding: 18, gap: 14 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { fontSize: 19, fontWeight: '800', marginTop: 2 },
  timerBadge: {
    backgroundColor: '#0D1510',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  timerText: { color: '#4ADE80', fontSize: 12, fontWeight: '700' },
  alert: { padding: 12, borderRadius: 14 },
  summaryBox: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  totalRow: {
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  mintBtn: {
    backgroundColor: '#4ADE80',
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
  },
  mintBtnText: { color: '#0D1510', fontSize: 14, fontWeight: '700' },
  mockBtn: {
    backgroundColor: '#0D1510',
    paddingVertical: 13,
    borderRadius: 999,
    alignItems: 'center',
  },
  mockBtnText: { color: '#4ADE80', fontSize: 14, fontWeight: '700' },
});
