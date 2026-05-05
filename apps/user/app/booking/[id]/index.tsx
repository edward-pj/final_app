import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import {
  ChevronLeft,
  Phone,
  MessageCircle,
  QrCode,
  Clock,
  CheckCircle2,
  MapPin,
  Play,
  Plus,
  X,
  Camera,
  Users,
} from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../../src/theme';
import { api } from '../../../src/api';
import MapView from '../../../src/MapView';

type Booking = any;
type Timeline = {
  id: string; step: string; description: string; photo_url?: string; people_ahead?: number; created_at: string;
};

const STEPS = [
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'in_line', label: 'In Line' },
  { key: 'nearing_front', label: 'Nearing Front' },
  { key: 'handoff_ready', label: 'Handoff Ready' },
];

export default function LiveTracking() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [timeline, setTimeline] = useState<Timeline[]>([]);
  const [extending, setExtending] = useState(false);
  const [showExtendModal, setShowExtendModal] = useState(false);
  const [photoModal, setPhotoModal] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [b, t] = await Promise.all([
        api.get<Booking>(`/bookings/${id}`),
        api.get<Timeline[]>(`/bookings/${id}/timeline`),
      ]);
      setBooking(b);
      setTimeline(t);
    } catch (e: any) {
      console.log(e.message);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
      const i = setInterval(load, 5000);
      return () => clearInterval(i);
    }, [load])
  );

  const currentStepIdx = booking ? STEPS.findIndex((s) => s.key === booking.status) : 0;

  const advance = async () => {
    try {
      await api.post(`/bookings/${id}/simulate-next`);
      load();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const extend = async (mins: number) => {
    setExtending(true);
    try {
      await api.post(`/bookings/${id}/extend`, { extra_minutes: mins });
      setShowExtendModal(false);
      load();
    } catch (e: any) {
      Alert.alert('Extension failed', e.message);
    } finally {
      setExtending(false);
    }
  };

  const endBooking = async () => {
    Alert.alert('End booking?', 'You will be charged for the minutes used.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End Now',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.post(`/bookings/${id}/end`);
            router.replace(`/booking/${id}/review`);
          } catch (e: any) {
            Alert.alert('Error', e.message);
          }
        },
      },
    ]);
  };

  if (!booking) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator size="large" color={colors.brand.primary} style={{ marginTop: 200 }} />
      </SafeAreaView>
    );
  }

  const minutesLeft = Math.max(0, Math.round((new Date(booking.expires_at).getTime() - Date.now()) / 60000));
  const isCompleted = booking.status === 'completed';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} testID="tracking-back-btn">
          <ChevronLeft size={24} color={colors.text.primary} />
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>{booking.destination_name}</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 140 }}>
        {/* Map */}
        <View style={{ paddingHorizontal: spacing.lg }}>
          <MapView
            height={220}
            pins={[
              { id: 'user', name: 'You', lat_rel: 0.7, lng_rel: 0.5, isUser: true },
              { id: booking.stander_id, name: booking.stander_name, lat_rel: 0.25, lng_rel: 0.45, avatar: booking.stander_avatar, rating: booking.stander_rating },
            ]}
          />
        </View>

        {/* Stander card */}
        <View style={styles.standerCard}>
          <Image source={{ uri: booking.stander_avatar }} style={styles.avatar} />
          <View style={{ flex: 1 }}>
            <Text style={styles.standerName}>{booking.stander_name}</Text>
            <Text style={styles.standerMeta}>★ {booking.stander_rating} · ETA live</Text>
          </View>
          <TouchableOpacity
            testID="chat-btn"
            style={styles.iconBtn}
            onPress={() => router.push(`/booking/${id}/chat`)}
          >
            <MessageCircle size={20} color={colors.text.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            testID="call-btn"
            style={[styles.iconBtn, { backgroundColor: colors.brand.success }]}
            onPress={() => Alert.alert('Anonymised call', 'Would start a Twilio-backed anonymised VoIP call (mocked).')}
          >
            <Phone size={18} color="#fff" />
          </TouchableOpacity>
        </View>

        {/* Time + people */}
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Clock size={14} color={colors.brand.primary} />
            <Text style={styles.statLabel}>Time left</Text>
            <Text style={styles.statVal}>{minutesLeft}m</Text>
          </View>
          <View style={styles.statBox}>
            <Users size={14} color={colors.brand.accent} />
            <Text style={styles.statLabel}>People ahead</Text>
            <Text style={styles.statVal}>{booking.current_people_ahead ?? '--'}</Text>
          </View>
          <View style={styles.statBox}>
            <CheckCircle2 size={14} color={colors.brand.success} />
            <Text style={styles.statLabel}>Duration</Text>
            <Text style={styles.statVal}>{booking.duration_minutes}m</Text>
          </View>
        </View>

        {/* Step progress */}
        <View style={styles.stepsCard}>
          <View style={styles.stepsRow}>
            {STEPS.map((s, i) => (
              <View key={s.key} style={styles.stepCol}>
                <View style={[styles.stepDot, i <= currentStepIdx && styles.stepDotDone]}>
                  {i < currentStepIdx && <CheckCircle2 size={10} color="#fff" />}
                </View>
                <Text
                  style={[styles.stepLabel, i <= currentStepIdx && { color: colors.text.primary }]}
                  numberOfLines={2}
                >
                  {s.label}
                </Text>
                {i < STEPS.length - 1 && (
                  <View style={[styles.stepBar, i < currentStepIdx && styles.stepBarDone]} />
                )}
              </View>
            ))}
          </View>
        </View>

        {/* Timeline */}
        <View style={{ padding: spacing.lg }}>
          <Text style={styles.sectionTitle}>Timeline & Proofs</Text>
          {timeline.length === 0 && (
            <Text style={styles.emptySub}>Waiting for first update…</Text>
          )}
          {timeline.map((t, idx) => (
            <View key={t.id} style={styles.timelineItem}>
              <View style={styles.timelineDot} />
              {idx < timeline.length - 1 && <View style={styles.timelineLine} />}
              <View style={styles.timelineBody}>
                <Text style={styles.timelineStep}>{t.step.replace('_', ' ').toUpperCase()}</Text>
                <Text style={styles.timelineDesc}>{t.description}</Text>
                <Text style={styles.timelineTime}>{new Date(t.created_at).toLocaleTimeString()}</Text>
                {t.photo_url && (
                  <TouchableOpacity onPress={() => setPhotoModal(t.photo_url!)} testID={`proof-${t.id}`}>
                    <Image source={{ uri: t.photo_url }} style={styles.proofImg} />
                    <View style={styles.proofBadge}>
                      <Camera size={10} color="#fff" />
                      <Text style={styles.proofBadgeText}>Proof</Text>
                    </View>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Bottom CTA bar */}
      {!isCompleted && (
        <View style={styles.ctaBar}>
          <TouchableOpacity style={styles.ctaGhost} onPress={advance} testID="simulate-next-btn">
            <Play size={16} color={colors.brand.primary} />
            <Text style={styles.ctaGhostText}>Advance Stander</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="extend-btn"
            style={[styles.ctaGhost, { borderColor: colors.brand.accent }]}
            onPress={() => setShowExtendModal(true)}
          >
            <Plus size={16} color={colors.brand.accent} />
            <Text style={[styles.ctaGhostText, { color: colors.brand.accent }]}>Extend</Text>
          </TouchableOpacity>
          {booking.status === 'handoff_ready' ? (
            <TouchableOpacity
              testID="handoff-btn"
              style={styles.ctaPrimary}
              onPress={() => router.push(`/booking/${id}/handoff`)}
            >
              <QrCode size={18} color="#fff" />
              <Text style={styles.ctaPrimaryText}>Handoff</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              testID="end-booking-btn"
              style={[styles.ctaPrimary, { backgroundColor: colors.brand.error }]}
              onPress={endBooking}
            >
              <Text style={styles.ctaPrimaryText}>End</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {isCompleted && !booking.reviewed && (
        <TouchableOpacity
          testID="go-review-btn"
          style={styles.reviewCta}
          onPress={() => router.push(`/booking/${id}/review`)}
        >
          <Text style={styles.ctaPrimaryText}>Rate & Tip {booking.stander_name}</Text>
        </TouchableOpacity>
      )}

      {/* Extend modal */}
      <Modal
        visible={showExtendModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowExtendModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Extend booking</Text>
            <Text style={styles.modalSub}>₹5/min · pick how long to add.</Text>
            {[15, 30, 60].map((m) => (
              <TouchableOpacity
                key={m}
                testID={`extend-${m}`}
                style={styles.extendRow}
                disabled={extending}
                onPress={() => extend(m)}
              >
                <View>
                  <Text style={styles.extendMin}>+ {m} minutes</Text>
                  <Text style={styles.extendSub}>Locks ₹{m * 5} from wallet</Text>
                </View>
                <Text style={styles.extendPrice}>₹{m * 5}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={styles.modalClose}
              onPress={() => setShowExtendModal(false)}
              testID="extend-cancel"
            >
              <X size={16} color={colors.text.primary} />
              <Text style={styles.modalCloseText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Photo modal */}
      <Modal visible={!!photoModal} transparent animationType="fade" onRequestClose={() => setPhotoModal(null)}>
        <View style={styles.photoOverlay}>
          <TouchableOpacity style={styles.photoClose} onPress={() => setPhotoModal(null)}>
            <X size={24} color="#fff" />
          </TouchableOpacity>
          {photoModal && <Image source={{ uri: photoModal }} style={styles.photoFull} resizeMode="contain" />}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, paddingBottom: spacing.sm },
  title: { flex: 1, color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold, textAlign: 'center' },
  standerCard: {
    marginHorizontal: spacing.lg, marginTop: spacing.md,
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md,
  },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  standerName: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.bold },
  standerMeta: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 2 },
  iconBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: colors.bg.overlay,
    borderWidth: 1, borderColor: colors.border.subtle,
    alignItems: 'center', justifyContent: 'center',
  },
  statsRow: { flexDirection: 'row', gap: spacing.sm, padding: spacing.lg, paddingBottom: spacing.sm },
  statBox: {
    flex: 1, backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md, alignItems: 'center',
  },
  statLabel: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 6 },
  statVal: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold, marginTop: 2 },
  stepsCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md,
  },
  stepsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  stepCol: { alignItems: 'center', flex: 1, position: 'relative' },
  stepDot: {
    width: 24, height: 24, borderRadius: 12, backgroundColor: colors.bg.overlay,
    borderWidth: 2, borderColor: colors.border.subtle,
    alignItems: 'center', justifyContent: 'center',
  },
  stepDotDone: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  stepLabel: { color: colors.text.muted, fontSize: 10, textAlign: 'center', marginTop: 6, fontWeight: '600' },
  stepBar: { position: 'absolute', top: 11, right: '-50%', width: '100%', height: 2, backgroundColor: colors.border.subtle },
  stepBarDone: { backgroundColor: colors.brand.primary },
  sectionTitle: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold, marginBottom: spacing.md },
  emptySub: { color: colors.text.muted, fontSize: fontSize.sm },
  timelineItem: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md, position: 'relative' },
  timelineDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand.primary, marginTop: 5 },
  timelineLine: { position: 'absolute', left: 4, top: 18, bottom: -12, width: 2, backgroundColor: colors.border.subtle },
  timelineBody: { flex: 1 },
  timelineStep: { color: colors.brand.primary, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  timelineDesc: { color: colors.text.primary, fontSize: fontSize.sm, marginTop: 2 },
  timelineTime: { color: colors.text.muted, fontSize: 10, marginTop: 4 },
  proofImg: { width: '100%', height: 160, borderRadius: radius.md, marginTop: spacing.sm },
  proofBadge: {
    position: 'absolute', top: 16, left: 8, flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4,
  },
  proofBadgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  ctaBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: colors.bg.elevated, borderTopWidth: 1, borderTopColor: colors.border.subtle,
    padding: spacing.md, flexDirection: 'row', gap: spacing.sm,
  },
  ctaGhost: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderRadius: radius.md, paddingVertical: 12, borderWidth: 1.5, borderColor: colors.brand.primary,
  },
  ctaGhostText: { color: colors.brand.primary, fontWeight: '700', fontSize: fontSize.sm },
  ctaPrimary: {
    flex: 1.2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    backgroundColor: colors.brand.primary, paddingVertical: 12, borderRadius: radius.md,
  },
  ctaPrimaryText: { color: '#fff', fontWeight: '700', fontSize: fontSize.sm },
  reviewCta: {
    position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: spacing.lg,
    backgroundColor: colors.brand.accent, paddingVertical: 16, borderRadius: radius.md,
    alignItems: 'center',
  },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.bg.elevated, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: spacing.lg,
  },
  modalHandle: { width: 40, height: 4, backgroundColor: colors.border.strong, alignSelf: 'center', borderRadius: 2, marginBottom: spacing.md },
  modalTitle: { color: colors.text.primary, fontSize: fontSize.h3, fontWeight: fontWeight.bold },
  modalSub: { color: colors.text.secondary, fontSize: fontSize.sm, marginTop: 4, marginBottom: spacing.md },
  extendRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: colors.bg.overlay, padding: spacing.md, borderRadius: radius.md, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border.subtle,
  },
  extendMin: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.bold },
  extendSub: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 2 },
  extendPrice: { color: colors.brand.accent, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  modalClose: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    padding: spacing.md, marginTop: spacing.sm,
  },
  modalCloseText: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.semibold },
  photoOverlay: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center' },
  photoClose: { position: 'absolute', top: 50, right: 20, zIndex: 10, padding: spacing.sm },
  photoFull: { width: '100%', height: '80%' },
});
