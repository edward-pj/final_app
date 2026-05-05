import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Phone, ChevronRight, ShieldCheck, Users, Clock } from 'lucide-react-native';
import { colors, spacing, fontSize, fontWeight, radius } from '../../src/theme';
import { api } from '../../src/api';

export default function PhoneScreen() {
  const router = useRouter();
  const [countryCode, setCountryCode] = useState('+91');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [accepted, setAccepted] = useState(true);

  const onSend = async () => {
    if (phone.length < 8) {
      Alert.alert('Invalid number', 'Please enter a valid phone number.');
      return;
    }
    if (!accepted) {
      Alert.alert('Accept Terms', 'Please accept the terms & privacy policy.');
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/send-otp', { phone, country_code: countryCode });
      router.push({ pathname: '/(auth)/otp', params: { phone, country_code: countryCode } });
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.heroBlock}>
            <View style={styles.logoBadge}>
              <Text style={styles.logoText}>QH</Text>
            </View>
            <Text style={styles.brand}>QueueHero</Text>
            <Text style={styles.tagline}>Skip every line, instantly.</Text>
          </View>

          <View style={styles.features}>
            <FeatureRow icon={<Users size={18} color={colors.brand.primary} />} title="Verified Standers" subtitle="Top-rated pros wait for you." />
            <FeatureRow icon={<Clock size={18} color={colors.brand.accent} />} title="₹5/minute" subtitle="Transparent, per-minute pricing." />
            <FeatureRow icon={<ShieldCheck size={18} color={colors.brand.success} />} title="QR Handoff" subtitle="Secure, in-person transfer." />
          </View>

          <View style={styles.formCard}>
            <Text style={styles.label}>Phone number</Text>
            <View style={styles.phoneRow}>
              <TouchableOpacity style={styles.countryBox} testID="country-code-btn">
                <Text style={styles.countryText}>{countryCode}</Text>
              </TouchableOpacity>
              <View style={styles.phoneInputBox}>
                <Phone size={16} color={colors.text.muted} />
                <TextInput
                  testID="phone-input"
                  value={phone}
                  onChangeText={(v) => setPhone(v.replace(/[^0-9]/g, '').slice(0, 15))}
                  keyboardType="phone-pad"
                  placeholder="98765 43210"
                  placeholderTextColor={colors.text.muted}
                  style={styles.phoneInput}
                />
              </View>
            </View>

            <TouchableOpacity
              style={styles.termsRow}
              onPress={() => setAccepted(!accepted)}
              testID="accept-terms-btn"
            >
              <View style={[styles.checkbox, accepted && styles.checkboxOn]}>
                {accepted && <Text style={styles.checkText}>✓</Text>}
              </View>
              <Text style={styles.termsText}>
                I agree to the <Text style={styles.link}>Terms</Text> and{' '}
                <Text style={styles.link}>Privacy Policy</Text>.
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="send-otp-btn"
              style={[styles.cta, loading && { opacity: 0.6 }]}
              onPress={onSend}
              disabled={loading}
            >
              <Text style={styles.ctaText}>{loading ? 'Sending OTP…' : 'Continue'}</Text>
              <ChevronRight size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          <Text style={styles.footerNote}>
            Dev mode: OTP is <Text style={{ color: colors.brand.accent, fontWeight: '700' }}>123456</Text>
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function FeatureRow({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle: string }) {
  return (
    <View style={styles.featRow}>
      <View style={styles.featIcon}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={styles.featTitle}>{title}</Text>
        <Text style={styles.featSub}>{subtitle}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxl },
  heroBlock: { alignItems: 'center', marginTop: spacing.xl, marginBottom: spacing.xl },
  logoBadge: {
    width: 68,
    height: 68,
    borderRadius: radius.lg,
    backgroundColor: colors.brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    shadowColor: colors.brand.primary,
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
  },
  logoText: { color: '#fff', fontSize: 28, fontWeight: fontWeight.bold, letterSpacing: -1 },
  brand: { color: colors.text.primary, fontSize: fontSize.h1, fontWeight: fontWeight.bold, letterSpacing: -1 },
  tagline: { color: colors.text.secondary, fontSize: fontSize.body, marginTop: spacing.sm },
  features: { gap: spacing.sm, marginBottom: spacing.lg },
  featRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    padding: spacing.md,
    borderRadius: radius.md,
    gap: spacing.md,
  },
  featIcon: {
    width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.bg.overlay,
    alignItems: 'center', justifyContent: 'center',
  },
  featTitle: { color: colors.text.primary, fontWeight: fontWeight.semibold, fontSize: fontSize.body },
  featSub: { color: colors.text.secondary, fontSize: fontSize.sm, marginTop: 2 },
  formCard: {
    backgroundColor: colors.bg.elevated,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  label: { color: colors.text.secondary, fontSize: fontSize.sm, marginBottom: spacing.sm },
  phoneRow: { flexDirection: 'row', gap: spacing.sm },
  countryBox: {
    backgroundColor: colors.bg.overlay,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    minWidth: 80,
  },
  countryText: { color: colors.text.primary, fontWeight: fontWeight.semibold, fontSize: fontSize.body },
  phoneInputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.overlay,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  phoneInput: {
    flex: 1, color: colors.text.primary, fontSize: fontSize.body, paddingVertical: 14,
    fontWeight: fontWeight.medium,
  },
  termsRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md, gap: spacing.sm },
  checkbox: {
    width: 20, height: 20, borderRadius: 6,
    borderWidth: 2, borderColor: colors.border.strong,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  checkText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  termsText: { color: colors.text.secondary, fontSize: fontSize.sm, flex: 1 },
  link: { color: colors.brand.primary, fontWeight: fontWeight.semibold },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brand.primary,
    borderRadius: radius.md,
    paddingVertical: 16,
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  ctaText: { color: '#fff', fontSize: fontSize.body, fontWeight: fontWeight.bold },
  footerNote: { color: colors.text.muted, fontSize: fontSize.xs, textAlign: 'center', marginTop: spacing.lg },
});
