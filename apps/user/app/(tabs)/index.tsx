import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  RefreshControl,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Bell, Search, Star, MapPin, Zap } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../src/theme';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth';
import MapView from '../../src/MapView';

type Stander = {
  id: string; name: string; rating: number; total_jobs: number;
  avatar: string; lat: number; lng: number; badges: string[]; eta_minutes: number; price_per_min: number;
};
type Category = { id: string; name: string; icon: string; color: string };

export default function HomeScreen() {
  const router = useRouter();
  const { user, refresh } = useAuth();
  const [standers, setStanders] = useState<Stander[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  const [selectedStander, setSelectedStander] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    try {
      const [s, c, n] = await Promise.all([
        api.get<Stander[]>('/standers/nearby?lat=19.076&lng=72.8777'),
        api.get<Category[]>('/categories'),
        api.get<{ count: number }>('/notifications/unread-count'),
      ]);
      setStanders(s);
      setCategories(c);
      setUnread(n.count);
    } catch (e: any) {
      console.log('Home load err', e.message);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      refresh();
    }, [load, refresh])
  );

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const pickStander = (id: string) => {
    setSelectedStander(id);
  };

  const bookStander = (id: string) => {
    const s = standers.find((x) => x.id === id);
    if (!s) return;
    if (!user) return;
    if ((user.wallet_balance || 0) < 500) {
      Alert.alert('Top up required', 'Minimum wallet balance of ₹500 needed before booking.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Top Up', onPress: () => router.push('/topup') },
      ]);
      return;
    }
    router.push({ pathname: '/booking/create', params: { stander_id: id } });
  };

  // Map pins
  const pins = [
    { id: 'user', name: 'You', lat_rel: 0.48, lng_rel: 0.48, isUser: true },
    ...standers.map((s, i) => ({
      id: s.id,
      name: s.name,
      lat_rel: 0.25 + (i % 3) * 0.22,
      lng_rel: 0.15 + (Math.floor(i / 3) * 0.35) + (i % 2) * 0.2,
      avatar: s.avatar,
      rating: s.rating,
      color: colors.brand.primary,
    })),
  ];

  const visibleStanders = selectedCat
    ? standers // category is filter for destinations, not standers — all standers shown
    : standers;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand.primary} />}
        contentContainerStyle={{ paddingBottom: spacing.xxl }}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.greet}>Hi{user?.name ? `, ${user.name}` : ''}</Text>
            <Text style={styles.cityLine}>
              <MapPin size={12} color={colors.text.secondary} /> Mumbai, Maharashtra
            </Text>
          </View>
          <TouchableOpacity
            testID="notifications-btn"
            style={styles.notifBtn}
            onPress={() => router.push('/notifications')}
          >
            <Bell size={20} color={colors.text.primary} />
            {unread > 0 && (
              <View style={styles.notifBadge}>
                <Text style={styles.notifBadgeText}>{unread > 9 ? '9+' : unread}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* Wallet mini banner */}
        <TouchableOpacity
          testID="wallet-banner"
          style={styles.walletBanner}
          onPress={() => router.push('/(tabs)/wallet')}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.walletLabel}>Wallet balance</Text>
            <Text style={styles.walletAmt}>₹{(user?.wallet_balance || 0).toFixed(0)}</Text>
          </View>
          {(user?.wallet_balance || 0) < 500 && (
            <View style={styles.warnBadge}>
              <Text style={styles.warnBadgeText}>Min ₹500 required</Text>
            </View>
          )}
          <Zap size={18} color={colors.brand.accent} />
        </TouchableOpacity>

        {/* Search */}
        <TouchableOpacity
          testID="search-destination"
          style={styles.searchBox}
          onPress={() => router.push('/booking/create')}
        >
          <Search size={18} color={colors.text.secondary} />
          <Text style={styles.searchPlaceholder}>Where should we stand in line?</Text>
        </TouchableOpacity>

        {/* Categories */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
          <CategoryChip label="All" active={!selectedCat} onPress={() => setSelectedCat(null)} />
          {categories.map((c) => (
            <CategoryChip
              key={c.id}
              label={c.name}
              color={c.color}
              active={selectedCat === c.id}
              onPress={() => setSelectedCat(selectedCat === c.id ? null : c.id)}
            />
          ))}
        </ScrollView>

        {/* Map */}
        <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.md }}>
          <MapView pins={pins} selectedId={selectedStander || undefined} onPinPress={pickStander} />
        </View>

        {/* Standers list */}
        <View style={{ padding: spacing.lg }}>
          <Text style={styles.sectionTitle}>Nearby Standers ({standers.length})</Text>
          {visibleStanders.map((s) => (
            <TouchableOpacity
              key={s.id}
              testID={`stander-card-${s.id}`}
              style={[styles.standerCard, selectedStander === s.id && styles.standerCardSel]}
              onPress={() => pickStander(s.id)}
            >
              <Image source={{ uri: s.avatar }} style={styles.avatar} />
              <View style={{ flex: 1 }}>
                <View style={styles.standerTopRow}>
                  <Text style={styles.standerName}>{s.name}</Text>
                  <View style={styles.ratingChip}>
                    <Star size={10} color={colors.brand.accent} fill={colors.brand.accent} />
                    <Text style={styles.ratingTextSm}>{s.rating}</Text>
                  </View>
                </View>
                <Text style={styles.standerMeta}>
                  {s.total_jobs} jobs · ETA {s.eta_minutes} min · ₹{s.price_per_min}/min
                </Text>
                <View style={styles.badgeRow}>
                  {s.badges.map((b) => (
                    <View key={b} style={styles.badge}>
                      <Text style={styles.badgeText}>{b}</Text>
                    </View>
                  ))}
                </View>
              </View>
              <TouchableOpacity
                testID={`book-stander-${s.id}`}
                style={styles.bookBtn}
                onPress={() => bookStander(s.id)}
              >
                <Text style={styles.bookBtnText}>Book</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function CategoryChip({ label, active, onPress, color }: { label: string; active?: boolean; onPress: () => void; color?: string }) {
  return (
    <TouchableOpacity
      testID={`cat-${label}`}
      style={[
        styles.catChip,
        active && { backgroundColor: color || colors.brand.primary, borderColor: color || colors.brand.primary },
      ]}
      onPress={onPress}
    >
      <Text style={[styles.catText, active && { color: '#fff', fontWeight: '700' }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  greet: { color: colors.text.primary, fontSize: fontSize.h3, fontWeight: fontWeight.bold, letterSpacing: -0.5 },
  cityLine: { color: colors.text.secondary, fontSize: fontSize.sm, marginTop: 4 },
  notifBtn: {
    width: 44, height: 44, borderRadius: 22, backgroundColor: colors.bg.elevated,
    borderWidth: 1, borderColor: colors.border.subtle, alignItems: 'center', justifyContent: 'center',
  },
  notifBadge: {
    position: 'absolute', top: 6, right: 6, backgroundColor: colors.brand.error,
    minWidth: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
  },
  notifBadgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  walletBanner: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  walletLabel: { color: colors.text.secondary, fontSize: fontSize.xs },
  walletAmt: { color: colors.text.primary, fontSize: fontSize.h3, fontWeight: fontWeight.bold, marginTop: 2 },
  warnBadge: { backgroundColor: 'rgba(255,159,10,0.15)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  warnBadgeText: { color: colors.brand.warning, fontSize: 11, fontWeight: '700' },
  searchBox: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  searchPlaceholder: { color: colors.text.secondary, fontSize: fontSize.body },
  catRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm },
  catChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    backgroundColor: colors.bg.elevated,
    marginRight: spacing.sm,
  },
  catText: { color: colors.text.secondary, fontSize: fontSize.sm, fontWeight: '600' },
  sectionTitle: {
    color: colors.text.primary,
    fontSize: fontSize.h4,
    fontWeight: fontWeight.bold,
    marginBottom: spacing.md,
  },
  standerCard: {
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
  standerCardSel: { borderColor: colors.brand.primary },
  avatar: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: colors.border.subtle },
  standerTopRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  standerName: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.bold },
  ratingChip: {
    backgroundColor: 'rgba(255,149,0,0.15)',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6,
    flexDirection: 'row', alignItems: 'center', gap: 2,
  },
  ratingTextSm: { color: colors.brand.accent, fontSize: 11, fontWeight: '700' },
  standerMeta: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 2 },
  badgeRow: { flexDirection: 'row', gap: 4, marginTop: 6, flexWrap: 'wrap' },
  badge: { backgroundColor: colors.bg.overlay, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  badgeText: { color: colors.text.secondary, fontSize: 9, fontWeight: '600' },
  bookBtn: {
    backgroundColor: colors.brand.primary, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10,
  },
  bookBtnText: { color: '#fff', fontWeight: '700', fontSize: fontSize.sm },
});
