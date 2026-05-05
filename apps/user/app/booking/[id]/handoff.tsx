import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';
import { ChevronLeft, RefreshCw, ShieldCheck } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../../src/theme';
import { api } from '../../../src/api';

type Qr = { qr_code: string; qr_payload: string; expires_in_seconds: number };

export default function HandoffScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [qr, setQr] = useState<Qr | null>(null);
  const [ticks, setTicks] = useState(0);

  const load = async () => {
    try {
      const data = await api.get<Qr>(`/bookings/${id}/qr`);
      setQr(data);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  useEffect(() => {
    const t = setInterval(() => setTicks((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (qr && ticks >= qr.expires_in_seconds) {
      load();
      setTicks(0);
    }
  }, [ticks, qr]);

  const confirmHandoff = async () => {
    try {
      await api.post(`/bookings/${id}/handoff`, { qr_code: qr!.qr_payload });
      router.replace(`/booking/${id}/review`);
    } catch (e: any) {
      Alert.alert('Handoff failed', e.message);
    }
  };

  const remaining = qr ? Math.max(0, qr.expires_in_seconds - ticks) : 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} testID="handoff-back-btn">
          <ChevronLeft size={24} color={colors.text.primary} />
        </TouchableOpacity>
        <Text style={styles.title}>Handoff QR</Text>
        <TouchableOpacity onPress={load} testID="handoff-refresh-btn">
          <RefreshCw size={20} color={colors.text.primary} />
        </TouchableOpacity>
      </View>

      <View style={styles.content}>
        <View style={styles.shieldBadge}>
          <ShieldCheck size={14} color={colors.brand.success} />
          <Text style={styles.shieldText}>Secure rotating code · expires every 3 min</Text>
        </View>

        <Text style={styles.instruction}>Show this QR to your Stander to complete the handoff.</Text>

        <View style={styles.qrCard} testID="qr-card">
          {qr ? (
            <QRCode value={qr.qr_payload} size={240} backgroundColor="#fff" color="#000" />
          ) : (
            <View style={{ width: 240, height: 240 }} />
          )}
          <Text style={styles.qrLabel}>{qr?.qr_code}</Text>
        </View>

        <View style={styles.timerRow}>
          <View style={styles.timerBar}>
            <View
              style={[
                styles.timerFill,
                {
                  width: `${qr ? (remaining / qr.expires_in_seconds) * 100 : 0}%`,
                  backgroundColor: remaining < 20 ? colors.brand.error : colors.brand.success,
                },
              ]}
            />
          </View>
          <Text style={styles.timerText}>{remaining}s</Text>
        </View>

        <TouchableOpacity
          testID="simulate-handoff-btn"
          style={styles.simulateBtn}
          onPress={confirmHandoff}
        >
          <Text style={styles.simulateText}>Simulate Stander scan & complete</Text>
        </TouchableOpacity>

        <Text style={styles.smallNote}>
          In production, the Stander&apos;s app scans this code. Here we simulate it for demo purposes.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  title: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  content: { flex: 1, alignItems: 'center', padding: spacing.lg, gap: spacing.lg },
  shieldBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(50,215,75,0.15)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill,
    borderWidth: 1, borderColor: 'rgba(50,215,75,0.4)',
  },
  shieldText: { color: colors.brand.success, fontSize: fontSize.xs, fontWeight: '600' },
  instruction: { color: colors.text.secondary, fontSize: fontSize.body, textAlign: 'center', lineHeight: 22 },
  qrCard: {
    backgroundColor: '#fff',
    padding: spacing.xl,
    borderRadius: radius.lg,
    alignItems: 'center',
    gap: spacing.md,
  },
  qrLabel: { color: '#000', fontSize: fontSize.h4, fontWeight: '800', letterSpacing: 4 },
  timerRow: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  timerBar: { flex: 1, height: 6, backgroundColor: colors.bg.overlay, borderRadius: 3, overflow: 'hidden' },
  timerFill: { height: '100%', borderRadius: 3 },
  timerText: { color: colors.text.primary, fontWeight: '700', fontSize: fontSize.body, minWidth: 40, textAlign: 'right' },
  simulateBtn: {
    backgroundColor: colors.brand.primary, paddingHorizontal: spacing.lg, paddingVertical: 14, borderRadius: radius.md,
  },
  simulateText: { color: '#fff', fontWeight: '700', fontSize: fontSize.body },
  smallNote: { color: colors.text.muted, fontSize: fontSize.xs, textAlign: 'center', paddingHorizontal: spacing.md },
});
