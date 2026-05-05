import { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, MapPin, Clock, Calculator, Bell } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../app/../src/theme';
import { api } from '../../app/../src/api';
import { useAuth } from '../../app/../src/auth';

type Destination = { name: string; address: string; lat: number; lng: number; category: string };
type Stander = { id: string; name: string; avatar: string; rating: number; total_jobs: number; price_per_min: number };

const DURATIONS = [30, 60, 120];

export default function CreateBookingScreen() {
  const router = useRouter();
  const { stander_id: initialStanderId } = useLocalSearchParams<{ stander_id?: string }>();
  const { user, refresh } = useAuth();

  const [stander, setStander] = useState<Stander | null>(null);
  const [dests, setDests] = useState<Destination[]>([]);
  const [q, setQ] = useState('');
  const [selectedDest, setSelectedDest] = useState<Destination | null>(null);
  const [duration, setDuration] = useState(30);
  const [customDuration, setCustomDuration] = useState('');
  const [instructions, setInstructions] = useState('');
  const [thresholds, setThresholds] = useState<number[]>([10, 5, 1]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    (async () => {
      if (initialStanderId) {
        try {
          const s = await api.get<Stander>(`/standers/${initialStanderId}`);
          setStander(s);
        } catch (e) {}
      }
      const d = await api.get<Destination[]>('/destinations/search');
      setDests(d);
    })();
  }, [initialStanderId]);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const d = await api.get<Destination[]>(`/destinations/search?q=${encodeURIComponent(q)}`);
        setDests(d);
      } catch (e) {}
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const finalDuration = customDuration ? parseInt(customDuration, 10) || 0 : duration;
  const baseFare = finalDuration * 5;
  const buffer = Math.floor(baseFare * 0.2);
  const totalLock = baseFare + buffer;
  const canSubmit = !!selectedDest && !!stander && finalDuration >= 15 && finalDuration <= 480;

  const toggleThreshold = (n: number) => {
    setThresholds((t) => (t.includes(n) ? t.filter((x) => x !== n) : [...t, n].sort((a, b) => b - a)));
  };

  const submit = async () => {
    if (!canSubmit || !stander || !selectedDest) return;
    if (!user) return;
    if ((user.wallet_balance || 0) < 500) {
      Alert.alert('Top up required', 'Wallet must have at least ₹500 before booking.', [
        { text: 'Top Up', onPress: () => router.push('/topup') },
      ]);
      return;
    }
    setSubmitting(true);
    try {
      const b = await api.post<{ id: string }>('/bookings', {
        stander_id: stander.id,
        destination_name: selectedDest.name,
        destination_address: selectedDest.address,
        destination_lat: selectedDest.lat,
        destination_lng: selectedDest.lng,
        category: selectedDest.category,
        duration_minutes: finalDuration,
        instructions,
        prompt_people_thresholds: thresholds,
      });
      await refresh();
      router.replace(`/booking/${b.id}`);
    } catch (e: any) {
      Alert.alert('Booking failed', e.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} testID="booking-back-btn">
            <ChevronLeft size={24} color={colors.text.primary} />
          </TouchableOpacity>
          <Text style={styles.title}>Book a Stander</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
          {stander && (
            <View style={styles.standerCard}>
              <Image source={{ uri: stander.avatar }} style={styles.avatar} />
              <View style={{ flex: 1 }}>
                <Text style={styles.standerName}>{stander.name}</Text>
                <Text style={styles.standerMeta}>★ {stander.rating} · {stander.total_jobs} jobs</Text>
              </View>
              <Text style={styles.priceChip}>₹{stander.price_per_min}/min</Text>
            </View>
          )}

          <Text style={styles.label}>Destination</Text>
          <View style={styles.searchInput}>
            <MapPin size={16} color={colors.text.muted} />
            <TextInput
              testID="dest-search"
              value={q}
              onChangeText={setQ}
              placeholder="Search restaurants, offices…"
              placeholderTextColor={colors.text.muted}
              style={{ flex: 1, color: colors.text.primary, fontSize: fontSize.body }}
            />
          </View>

          <View style={{ marginTop: spacing.sm }}>
            {dests.slice(0, 6).map((d) => (
              <TouchableOpacity
                key={d.name}
                testID={`dest-${d.name.replace(/\s/g, '-')}`}
                style={[styles.destRow, selectedDest?.name === d.name && styles.destRowSel]}
                onPress={() => setSelectedDest(d)}
              >
                <View>
                  <Text style={styles.destName}>{d.name}</Text>
                  <Text style={styles.destAddr} numberOfLines={1}>{d.address}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Duration</Text>
          <View style={styles.durRow}>
            {DURATIONS.map((d) => (
              <TouchableOpacity
                key={d}
                testID={`dur-${d}`}
                style={[styles.durBtn, !customDuration && duration === d && styles.durBtnActive]}
                onPress={() => { setDuration(d); setCustomDuration(''); }}
              >
                <Text style={[styles.durText, !customDuration && duration === d && { color: '#fff' }]}>{d < 60 ? `${d}m` : `${d / 60}h`}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            testID="custom-duration"
            value={customDuration}
            onChangeText={(v) => setCustomDuration(v.replace(/[^0-9]/g, '').slice(0, 4))}
            keyboardType="number-pad"
            placeholder="Or type custom minutes (15-480)"
            placeholderTextColor={colors.text.muted}
            style={styles.input}
          />

          <Text style={styles.label}>Instructions (optional)</Text>
          <TextInput
            testID="instructions-input"
            value={instructions}
            onChangeText={setInstructions}
            multiline
            placeholder="e.g., I want a table by the window."
            placeholderTextColor={colors.text.muted}
            style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
          />

          <Text style={styles.label}>Alert me when people remaining is:</Text>
          <View style={styles.threshRow}>
            {[20, 10, 5, 1].map((n) => (
              <TouchableOpacity
                key={n}
                testID={`thresh-${n}`}
                style={[styles.thresh, thresholds.includes(n) && styles.threshOn]}
                onPress={() => toggleThreshold(n)}
              >
                <Bell size={12} color={thresholds.includes(n) ? '#fff' : colors.text.secondary} />
                <Text style={[styles.threshText, thresholds.includes(n) && { color: '#fff', fontWeight: '700' }]}>{n}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.fareCard}>
            <View style={styles.fareHeader}>
              <Calculator size={16} color={colors.brand.primary} />
              <Text style={styles.fareTitle}>Fare estimate</Text>
            </View>
            <FareRow label={`${finalDuration} min × ₹5`} value={`₹${baseFare}`} />
            <FareRow label="Extension buffer (20%)" value={`₹${buffer}`} muted />
            <View style={styles.divider} />
            <FareRow label="Total locked" value={`₹${totalLock}`} bold />
            <Text style={styles.fareNote}>
              Unused buffer is unlocked back to your available balance on completion.
            </Text>
          </View>
        </ScrollView>

        <View style={styles.ctaBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.ctaMetaLabel}>Total</Text>
            <Text style={styles.ctaMeta}>₹{totalLock}</Text>
          </View>
          <TouchableOpacity
            testID="confirm-booking-btn"
            style={[styles.cta, (!canSubmit || submitting) && { opacity: 0.5 }]}
            onPress={submit}
            disabled={!canSubmit || submitting}
          >
            <Clock size={18} color="#fff" />
            <Text style={styles.ctaText}>{submitting ? 'Confirming…' : 'Confirm & Dispatch'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function FareRow({ label, value, muted, bold }: { label: string; value: string; muted?: boolean; bold?: boolean }) {
  return (
    <View style={styles.fareRow}>
      <Text style={[styles.fareLabel, muted && { color: colors.text.muted }, bold && { fontWeight: '700', color: colors.text.primary }]}>{label}</Text>
      <Text style={[styles.fareVal, muted && { color: colors.text.muted }, bold && { fontSize: fontSize.h4, fontWeight: '700' }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  title: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  standerCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md,
  },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  standerName: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.bold },
  standerMeta: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 2 },
  priceChip: { color: colors.brand.accent, fontSize: fontSize.sm, fontWeight: '700' },
  label: {
    color: colors.text.secondary, fontSize: fontSize.sm, fontWeight: fontWeight.semibold,
    marginTop: spacing.lg, marginBottom: spacing.sm,
  },
  searchInput: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 12,
  },
  destRow: {
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md, marginBottom: 6,
  },
  destRowSel: { borderColor: colors.brand.primary, backgroundColor: 'rgba(0,122,255,0.08)' },
  destName: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.semibold },
  destAddr: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 2 },
  durRow: { flexDirection: 'row', gap: spacing.sm },
  durBtn: {
    flex: 1, paddingVertical: 14, borderRadius: radius.md,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    alignItems: 'center',
  },
  durBtnActive: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  durText: { color: colors.text.primary, fontWeight: fontWeight.semibold, fontSize: fontSize.body },
  input: {
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md, color: colors.text.primary, fontSize: fontSize.body, marginTop: spacing.sm,
  },
  threshRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  thresh: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
  },
  threshOn: { backgroundColor: colors.brand.accent, borderColor: colors.brand.accent },
  threshText: { color: colors.text.secondary, fontSize: fontSize.sm, fontWeight: '600' },
  fareCard: {
    backgroundColor: colors.bg.overlay, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.lg, padding: spacing.md, marginTop: spacing.lg,
  },
  fareHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  fareTitle: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.bold },
  fareRow: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 4 },
  fareLabel: { color: colors.text.secondary, fontSize: fontSize.sm },
  fareVal: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: '600' },
  divider: { height: 1, backgroundColor: colors.border.subtle, marginVertical: spacing.sm },
  fareNote: { color: colors.text.muted, fontSize: fontSize.xs, marginTop: spacing.sm, fontStyle: 'italic' },
  ctaBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: colors.bg.elevated, borderTopWidth: 1, borderTopColor: colors.border.subtle,
    padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
  },
  ctaMetaLabel: { color: colors.text.secondary, fontSize: fontSize.xs },
  ctaMeta: { color: colors.text.primary, fontSize: fontSize.h3, fontWeight: fontWeight.bold },
  cta: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.brand.primary, paddingHorizontal: spacing.lg, paddingVertical: 14, borderRadius: radius.md,
  },
  ctaText: { color: '#fff', fontWeight: fontWeight.bold, fontSize: fontSize.body },
});
