import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/context/AuthContext';
import {
  ApiError,
  apiFetch,
  formatEventDate,
  formatEventTime,
  formatInr,
  type PublicEvent,
  type TicketTypeItem,
} from '../../src/lib/api';
import { useTheme } from '../../src/theme/tokens';

export default function EventDetailScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { mode, colors } = useTheme();

  const [event, setEvent] = useState<PublicEvent | null>(null);
  const [tiers, setTiers] = useState<TicketTypeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsCode, setNeedsCode] = useState(false);
  const [accessCode, setAccessCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [selectedTierId, setSelectedTierId] = useState<string | null>(null);
  const [reserving, setReserving] = useState(false);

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
        setNeedsCode(false);
        if (data.ticketTypes?.[0]) {
          setSelectedTierId(data.ticketTypes[0].id);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          setNeedsCode(true);
          if (code) setError('Invalid access code.');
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
    void loadEvent();
  }, [loadEvent]);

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
    setReserving(true);
    setError(null);
    try {
      const items = Object.entries(quantities)
        .filter(([, qty]) => qty > 0)
        .map(([ticketTypeId, quantity]) => ({ ticketTypeId, quantity }));
      const res = await apiFetch<{
        booking: { id: string; status: string };
      }>('/bookings', {
        method: 'POST',
        body: JSON.stringify({
          eventId: event.id,
          items,
          ...(accessCode.trim() ? { accessCode: accessCode.trim() } : {}),
        }),
      });
      if (res.booking.status === 'confirmed') {
        router.replace('/(tabs)/tickets');
      } else {
        router.push(`/checkout/${res.booking.id}`);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to reserve tickets',
      );
    } finally {
      setReserving(false);
    }
  }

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
          Select General-Admission Passes
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.container}>
        {loading ? (
          <ActivityIndicator
            size="large"
            color={colors.mint}
            style={{ marginTop: 40 }}
          />
        ) : needsCode ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.title, { color: colors.ink }]}>
              Private Event
            </Text>
            <Text style={[styles.sub, { color: colors.inkMuted }]}>
              Enter the organizer access code to unlock this event.
            </Text>
            {error && (
              <Text style={{ color: colors.dangerText, fontSize: 13 }}>
                {error}
              </Text>
            )}
            <TextInput
              value={accessCode}
              onChangeText={setAccessCode}
              placeholder="Access code"
              placeholderTextColor={colors.inkMuted}
              style={[
                styles.input,
                {
                  backgroundColor: colors.canvas,
                  borderColor: colors.line,
                  color: colors.ink,
                },
              ]}
            />
            <Pressable
              onPress={() => void loadEvent(accessCode)}
              style={styles.mintBtn}
            >
              <Text style={styles.mintBtnText}>Unlock Event</Text>
            </Pressable>
          </View>
        ) : !event ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Text style={{ color: colors.ink }}>
              {error ?? 'Event not found'}
            </Text>
          </View>
        ) : (
          <>
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.line },
              ]}
            >
              {event.coverImageUrl && /^https?:\/\//i.test(event.coverImageUrl) && (
                <Image
                  source={{ uri: event.coverImageUrl }}
                  style={styles.coverImg}
                />
              )}
              <Text style={[styles.formatPill, { color: colors.inkMuted }]}>
                {event.format.replace('_', ' ').toUpperCase()}
              </Text>
              <Text style={[styles.title, { color: colors.ink }]}>
                {event.title}
              </Text>
              <Text style={[styles.sub, { color: colors.inkMuted }]}>
                {formatEventDate(event.startsAt, event.timezone)} ·{' '}
                {formatEventTime(event.startsAt, event.timezone)} –{' '}
                {formatEventTime(event.endsAt, event.timezone)}
              </Text>
              <Text style={[styles.sub, { color: colors.inkMuted }]}>
                {event.venue?.name
                  ? `${event.venue.name}${event.venue.city ? `, ${event.venue.city}` : ''}`
                  : event.format === 'online'
                    ? 'Online Event'
                    : 'Venue TBA'}
              </Text>
            </View>

            <Text style={[styles.sectionTitle, { color: colors.inkMuted }]}>
              TICKET TIERS
            </Text>

            {error && (
              <View
                style={[styles.alert, { backgroundColor: colors.dangerBg }]}
              >
                <Text style={{ color: colors.dangerText, fontSize: 13 }}>
                  {error}
                </Text>
              </View>
            )}

            {tiers.map((tier) => {
              const remaining = Math.max(
                0,
                tier.quantity - tier.quantityReserved - tier.quantitySold,
              );
              const qty = quantities[tier.id] ?? 0;
              const isSelected = selectedTierId === tier.id || qty > 0;

              return (
                <Pressable
                  key={tier.id}
                  onPress={() => setSelectedTierId(tier.id)}
                  style={[
                    styles.tierCard,
                    {
                      backgroundColor: isSelected
                        ? mode === 'dark'
                          ? colors.surfaceMuted
                          : '#0D1510'
                        : colors.surface,
                      borderColor: isSelected
                        ? mode === 'dark'
                          ? colors.mint
                          : '#0D1510'
                        : colors.line,
                    },
                  ]}
                >
                  <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text
                      style={[
                        styles.tierName,
                        { color: isSelected ? '#FFFFFF' : colors.ink },
                      ]}
                    >
                      {tier.name}
                    </Text>
                    <Text
                      style={{
                        color: isSelected ? '#4ADE80' : colors.inkMuted,
                        fontSize: 12,
                        marginTop: 2,
                      }}
                    >
                      {remaining} / {tier.quantity} available
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end', gap: 8 }}>
                    <Text
                      style={[
                        styles.tierPrice,
                        { color: isSelected ? '#FFFFFF' : colors.ink },
                      ]}
                    >
                      {formatInr(tier.priceInPaise)}
                    </Text>
                    <View style={styles.stepper}>
                      <Pressable
                        disabled={qty === 0}
                        onPress={() => adjustQty(tier, -1)}
                        style={[
                          styles.stepBtn,
                          {
                            borderColor: isSelected
                              ? 'rgba(255,255,255,0.25)'
                              : colors.line,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: isSelected ? '#FFFFFF' : colors.ink,
                            fontWeight: '700',
                          }}
                        >
                          −
                        </Text>
                      </Pressable>
                      <Text
                        style={{
                          color: isSelected ? '#FFFFFF' : colors.ink,
                          fontWeight: '700',
                          width: 22,
                          textAlign: 'center',
                        }}
                      >
                        {qty}
                      </Text>
                      <Pressable
                        disabled={remaining === 0}
                        onPress={() => adjustQty(tier, 1)}
                        style={[
                          styles.stepBtn,
                          {
                            backgroundColor: isSelected
                              ? '#4ADE80'
                              : colors.ink,
                            borderWidth: 0,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: isSelected ? '#0D1510' : colors.canvas,
                            fontWeight: '700',
                          }}
                        >
                          +
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>

      {totalCount > 0 && (
        <View
          style={[
            styles.stickyBar,
            { backgroundColor: colors.surface, borderTopColor: colors.line },
          ]}
        >
          <View>
            <Text style={[styles.totalPrice, { color: colors.ink }]}>
              {formatInr(totalInPaise)}
            </Text>
            <Text style={{ color: colors.inkMuted, fontSize: 12 }}>
              {totalCount} {totalCount === 1 ? 'Ticket' : 'Tickets'} selected
            </Text>
          </View>
          <Pressable
            disabled={reserving}
            onPress={() => void handleReserve()}
            style={styles.mintBtn}
          >
            <Text style={styles.mintBtnText}>
              {reserving ? 'Reserving...' : 'Buy Ticket'}
            </Text>
          </Pressable>
        </View>
      )}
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
  container: { padding: 16, gap: 14, paddingBottom: 110 },
  card: { borderRadius: 24, borderWidth: 1, padding: 18, gap: 8 },
  coverImg: { width: '100%', height: 180, borderRadius: 16, marginBottom: 6 },
  formatPill: { fontSize: 11, fontWeight: '700' },
  title: { fontSize: 22, fontWeight: '800' },
  sub: { fontSize: 13 },
  sectionTitle: { fontSize: 12, fontWeight: '700', marginTop: 4 },
  alert: { padding: 12, borderRadius: 14 },
  input: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  tierCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tierName: { fontSize: 16, fontWeight: '700' },
  tierPrice: { fontSize: 18, fontWeight: '800' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopWidth: 1,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalPrice: { fontSize: 20, fontWeight: '800' },
  mintBtn: {
    backgroundColor: '#4ADE80',
    paddingHorizontal: 24,
    paddingVertical: 13,
    borderRadius: 999,
    alignItems: 'center',
  },
  mintBtnText: { color: '#0D1510', fontSize: 14, fontWeight: '700' },
});
