import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ChevronLeft, CreditCard, Building, Smartphone, Info } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../src/theme';
import { api } from '../src/api';
import { useAuth } from '../src/auth';

const QUICK = [500, 1000, 2000, 5000];

const METHODS = [
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'netbanking', label: 'Net Banking', icon: Building },
];

export default function TopUpScreen() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [amount, setAmount] = useState('500');
  const [method, setMethod] = useState('card');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt < 100) {
      Alert.alert('Invalid amount', 'Minimum top-up is ₹100.');
      return;
    }
    setLoading(true);
    try {
      await api.post('/wallet/topup', { amount: amt, method });
      await refresh();
      Alert.alert('Success', `₹${amt} added to your wallet.`, [
        { text: 'Done', onPress: () => router.back() },
      ]);
    } catch (e: any) {
      Alert.alert('Top-up failed', e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} testID="topup-back-btn">
            <ChevronLeft size={24} color={colors.text.primary} />
          </TouchableOpacity>
          <Text style={styles.title}>Add Money</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView contentContainerStyle={{ padding: spacing.lg }} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>Amount</Text>
          <View style={styles.amountBox}>
            <Text style={styles.currency}>₹</Text>
            <TextInput
              testID="amount-input"
              value={amount}
              onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, '').slice(0, 6))}
              keyboardType="number-pad"
              style={styles.amountInput}
              placeholder="500"
              placeholderTextColor={colors.text.muted}
            />
          </View>

          <View style={styles.quickRow}>
            {QUICK.map((q) => (
              <TouchableOpacity
                key={q}
                testID={`quick-${q}`}
                style={[styles.quickBtn, amount === String(q) && styles.quickBtnActive]}
                onPress={() => setAmount(String(q))}
              >
                <Text style={[styles.quickText, amount === String(q) && { color: '#fff' }]}>+ ₹{q}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Payment method</Text>
          {METHODS.map((m) => {
            const Icon = m.icon;
            return (
              <TouchableOpacity
                key={m.id}
                testID={`method-${m.id}`}
                style={[styles.methodRow, method === m.id && styles.methodRowActive]}
                onPress={() => setMethod(m.id)}
              >
                <View style={styles.methodIcon}>
                  <Icon size={18} color={colors.brand.primary} />
                </View>
                <Text style={styles.methodLabel}>{m.label}</Text>
                <View style={[styles.radio, method === m.id && styles.radioOn]}>
                  {method === m.id && <View style={styles.radioDot} />}
                </View>
              </TouchableOpacity>
            );
          })}

          <View style={styles.notice}>
            <Info size={14} color={colors.brand.warning} />
            <Text style={styles.noticeText}>
              Wallet funds are <Text style={{ fontWeight: '700' }}>non-withdrawable</Text> and can only be used for bookings, extensions, and tips. By proceeding, you agree to these terms.
            </Text>
          </View>
        </ScrollView>

        <View style={styles.ctaBar}>
          <TouchableOpacity
            testID="confirm-topup-btn"
            style={[styles.cta, loading && { opacity: 0.5 }]}
            onPress={submit}
            disabled={loading}
          >
            <Text style={styles.ctaText}>{loading ? 'Processing…' : `Add ₹${amount || '0'}`}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  title: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  label: { color: colors.text.secondary, fontSize: fontSize.sm, fontWeight: fontWeight.semibold, marginBottom: spacing.sm, marginTop: spacing.md },
  amountBox: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: colors.bg.overlay, borderRadius: radius.lg, padding: spacing.lg,
    borderWidth: 1, borderColor: colors.border.subtle,
  },
  currency: { color: colors.text.secondary, fontSize: 32, fontWeight: fontWeight.bold },
  amountInput: { flex: 1, color: colors.text.primary, fontSize: 36, fontWeight: fontWeight.bold, marginLeft: spacing.sm, padding: 0 },
  quickRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' },
  quickBtn: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
  },
  quickBtnActive: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  quickText: { color: colors.text.primary, fontSize: fontSize.sm, fontWeight: '700' },
  methodRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm,
  },
  methodRowActive: { borderColor: colors.brand.primary, backgroundColor: 'rgba(0,122,255,0.08)' },
  methodIcon: {
    width: 36, height: 36, borderRadius: radius.md,
    backgroundColor: 'rgba(0,122,255,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  methodLabel: { flex: 1, color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.semibold },
  radio: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2,
    borderColor: colors.border.strong, alignItems: 'center', justifyContent: 'center',
  },
  radioOn: { borderColor: colors.brand.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand.primary },
  notice: {
    flexDirection: 'row', gap: spacing.sm,
    padding: spacing.md, borderRadius: radius.md,
    backgroundColor: 'rgba(255,159,10,0.1)', borderWidth: 1, borderColor: 'rgba(255,159,10,0.3)',
    marginTop: spacing.lg,
  },
  noticeText: { color: colors.text.secondary, fontSize: fontSize.xs, flex: 1, lineHeight: 18 },
  ctaBar: {
    backgroundColor: colors.bg.elevated, borderTopWidth: 1, borderTopColor: colors.border.subtle,
    padding: spacing.md,
  },
  cta: { backgroundColor: colors.brand.primary, paddingVertical: 16, borderRadius: radius.md, alignItems: 'center' },
  ctaText: { color: '#fff', fontWeight: fontWeight.bold, fontSize: fontSize.body },
});
