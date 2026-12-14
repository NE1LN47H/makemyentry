import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { EventTicketPass } from '../../src/components/EventTicketPass';
import { useAuth } from '../../src/context/AuthContext';
import { apiFetch, type WalletTicket } from '../../src/lib/api';

type TicketFilter = 'all' | 'valid' | 'used';

export default function TicketsScreen() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [tickets, setTickets] = useState<WalletTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<TicketFilter>('all');

  const loadTickets = useCallback(async () => {
    if (!user) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const data = await apiFetch<{ tickets: WalletTicket[] }>('/tickets');
      setTickets(data.tickets ?? []);
    } catch {
      setTickets([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading) {
      void loadTickets();
    }
  }, [authLoading, loadTickets]);

  const filtered = useMemo(() => {
    if (filter === 'all') return tickets;
    return tickets.filter((t) => t.status === filter);
  }, [tickets, filter]);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            tintColor="#4ADE80"
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadTickets();
            }}
          />
        }
      >
        <View style={styles.topRow}>
          <View>
            <Text style={styles.title}>Upcoming Events</Text>
            <Text style={styles.sub}>
              Present your QR pass at the venue entrance
            </Text>
          </View>
        </View>

        {tickets.length > 0 && (
          <View style={styles.filterBar}>
            {(['all', 'valid', 'used'] as const).map((tab) => {
              const active = filter === tab;
              return (
                <Pressable
                  key={tab}
                  onPress={() => setFilter(tab)}
                  style={[styles.filterPill, active && styles.filterPillActive]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      active && styles.filterTextActive,
                    ]}
                  >
                    {tab.toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {!authLoading && !user ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              Sign in to access your QR ticket wallet.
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
            color="#4ADE80"
            style={{ marginTop: 40 }}
          />
        ) : filtered.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              No passes yet. Confirmed bookings appear here with scannable QR codes.
            </Text>
          </View>
        ) : (
          filtered.map((t) => (
            <EventTicketPass
              key={t.id}
              ticket={t}
              attendeeName={user?.name ?? 'Attendee'}
            />
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0D1510' },
  container: { padding: 16, paddingBottom: 40, gap: 16 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between' },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '800' },
  sub: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 2 },
  filterBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 999,
    padding: 4,
    alignSelf: 'flex-start',
    gap: 4,
  },
  filterPill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999 },
  filterPillActive: { backgroundColor: '#4ADE80' },
  filterText: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '700' },
  filterTextActive: { color: '#0D1510' },
  emptyCard: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderRadius: 24,
    padding: 28,
    alignItems: 'center',
    gap: 14,
  },
  emptyText: { color: 'rgba(255,255,255,0.7)', fontSize: 14, textAlign: 'center' },
  mintBtn: {
    backgroundColor: '#4ADE80',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 999,
  },
  mintBtnText: { color: '#0D1510', fontSize: 14, fontWeight: '700' },
});
