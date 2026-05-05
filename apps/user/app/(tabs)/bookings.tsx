import { useCallback, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Clock, MapPin, ChevronRight, CheckCircle2, XCircle } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../src/theme';
import { api } from '../../src/api';

type Booking = {
  id: string; stander_name: string; stander_avatar: string;
  destination_name: string; destination_address: string;
  status: string; duration_minutes: number; base_fare: number;
  created_at: string; expires_at: string; ended_at?: string | null;
  total_paid?: number; reviewed?: boolean;
};

const STATUS_LABELS: Record<string, { label: string; color: string; icon: any }> = {
  dispatched: { label: 'Dispatched', color: colors.brand.primary, icon: Clock },
  arrived: { label: 'Arrived', color: colors.brand.accent, icon: MapPin },
  in_line: { label: 'In Line', color: colors.brand.accent, icon: Clock },
  nearing_front: { label: 'Nearing Front', color: colors.brand.warning, icon: Clock },
  handoff_ready: { label: 'Ready for Handoff', color: colors.brand.success, icon: CheckCircle2 },
  completed: { label: 'Completed', color: colors.brand.success, icon: CheckCircle2 },
  cancelled: { label: 'Cancelled', color: colors.brand.error, icon: XCircle },
};

export default function BookingsScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<'active' | 'completed'>('active');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api.get<Booking[]>(`/bookings?status=${tab}`);
      setBookings(data);
    } catch (e: any) {
      console.log(e.message);
    }
  }, [tab]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Your Bookings</Text>
      </View>

      <View style={styles.tabs}>
        <TouchableOpacity
          testID="tab-active"
          style={[styles.tab, tab === 'active' && styles.tabActive]}
          onPress={() => setTab('active')}
        >
          <Text style={[styles.tabText, tab === 'active' && styles.tabTextActive]}>Active</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="tab-completed"
          style={[styles.tab, tab === 'completed' && styles.tabActive]}
          onPress={() => setTab('completed')}
        >
          <Text style={[styles.tabText, tab === 'completed' && styles.tabTextActive]}>Completed</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={bookings}
        keyExtractor={(i) => i.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand.primary} />}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No {tab} bookings</Text>
            <Text style={styles.emptySub}>
              {tab === 'active' ? 'Book a Stander from the Discover tab.' : 'Your past bookings will show here.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const meta = STATUS_LABELS[item.status] || STATUS_LABELS.completed;
          const Icon = meta.icon;
          return (
            <TouchableOpacity
              testID={`booking-row-${item.id}`}
              style={styles.card}
              onPress={() => router.push(`/booking/${item.id}`)}
            >
              <Image source={{ uri: item.stander_avatar }} style={styles.avatar} />
              <View style={{ flex: 1 }}>
                <Text style={styles.dest} numberOfLines={1}>{item.destination_name}</Text>
                <Text style={styles.addr} numberOfLines={1}>{item.destination_address}</Text>
                <View style={styles.metaRow}>
                  <View style={[styles.statusPill, { backgroundColor: `${meta.color}22` }]}>
                    <Icon size={10} color={meta.color} />
                    <Text style={[styles.statusText, { color: meta.color }]}>{meta.label}</Text>
                  </View>
                  <Text style={styles.metaText}>{item.duration_minutes}m · ₹{item.base_fare}</Text>
                </View>
              </View>
              <ChevronRight size={18} color={colors.text.muted} />
            </TouchableOpacity>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { padding: spacing.lg, paddingBottom: spacing.sm },
  title: { color: colors.text.primary, fontSize: fontSize.h2, fontWeight: fontWeight.bold, letterSpacing: -0.5 },
  tabs: { flexDirection: 'row', paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.sm },
  tab: {
    flex: 1,
    padding: spacing.md,
    backgroundColor: colors.bg.elevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    alignItems: 'center',
  },
  tabActive: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  tabText: { color: colors.text.secondary, fontWeight: '600', fontSize: fontSize.sm },
  tabTextActive: { color: '#fff', fontWeight: '700' },
  card: {
    backgroundColor: colors.bg.elevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  dest: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.semibold },
  addr: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 6 },
  statusPill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill,
  },
  statusText: { fontSize: 10, fontWeight: '700' },
  metaText: { color: colors.text.muted, fontSize: fontSize.xs },
  empty: { alignItems: 'center', paddingVertical: spacing.xxl * 2 },
  emptyTitle: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: '700' },
  emptySub: { color: colors.text.secondary, fontSize: fontSize.sm, marginTop: 8, textAlign: 'center' },
});
