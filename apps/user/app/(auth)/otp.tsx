import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { colors, spacing, fontSize, fontWeight, radius } from '../../src/theme';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth';

export default function OtpScreen() {
  const router = useRouter();
  const { phone, country_code } = useLocalSearchParams<{ phone: string; country_code: string }>();
  const { login } = useAuth();
  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [resendIn, setResendIn] = useState(30);
  const inputsRef = useRef<Array<TextInput | null>>([]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setInterval(() => setResendIn((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [resendIn]);

  const onChange = (v: string, i: number) => {
    const digit = v.replace(/[^0-9]/g, '').slice(-1);
    const next = [...code];
    next[i] = digit;
    setCode(next);
    if (digit && i < 5) inputsRef.current[i + 1]?.focus();
    if (!digit && i > 0 && v === '') inputsRef.current[i - 1]?.focus();
  };

  const verify = async () => {
    const otp = code.join('');
    if (otp.length !== 6) {
      Alert.alert('Invalid OTP', 'Enter all 6 digits.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post<{ token: string; user: any; is_new: boolean }>('/auth/verify-otp', {
        phone,
        country_code,
        otp,
        accepted_terms: true,
      });
      await login(res.token, res.user);
      router.replace('/(tabs)');
    } catch (e: any) {
      Alert.alert('Verification failed', e.message);
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    try {
      await api.post('/auth/send-otp', { phone, country_code });
      setResendIn(30);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <TouchableOpacity style={styles.back} onPress={() => router.back()} testID="otp-back-btn">
          <ChevronLeft size={24} color={colors.text.primary} />
        </TouchableOpacity>

        <View style={styles.content}>
          <Text style={styles.title}>Enter the 6-digit code</Text>
          <Text style={styles.subtitle}>
            Sent to {country_code} {phone}
          </Text>

          <View style={styles.otpRow}>
            {code.map((d, i) => (
              <TextInput
                key={i}
                testID={`otp-digit-${i}`}
                ref={(r) => (inputsRef.current[i] = r)}
                value={d}
                onChangeText={(v) => onChange(v, i)}
                keyboardType="number-pad"
                maxLength={1}
                style={[styles.otpBox, d ? styles.otpBoxFilled : null]}
              />
            ))}
          </View>

          <TouchableOpacity
            testID="verify-otp-btn"
            style={[styles.cta, loading && { opacity: 0.6 }]}
            onPress={verify}
            disabled={loading}
          >
            <Text style={styles.ctaText}>{loading ? 'Verifying…' : 'Verify & Continue'}</Text>
          </TouchableOpacity>

          <View style={styles.resendRow}>
            <Text style={styles.resendText}>Didn&apos;t receive the code? </Text>
            {resendIn > 0 ? (
              <Text style={styles.resendMuted}>Resend in {resendIn}s</Text>
            ) : (
              <TouchableOpacity onPress={resend} testID="resend-otp-btn">
                <Text style={styles.resendLink}>Resend OTP</Text>
              </TouchableOpacity>
            )}
          </View>

          <Text style={styles.hint}>
            Dev hint: use <Text style={{ color: colors.brand.accent, fontWeight: '700' }}>123456</Text>
          </Text>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  back: { padding: spacing.md, marginTop: spacing.sm },
  content: { padding: spacing.lg, flex: 1 },
  title: { color: colors.text.primary, fontSize: fontSize.h2, fontWeight: fontWeight.bold, letterSpacing: -0.5 },
  subtitle: { color: colors.text.secondary, fontSize: fontSize.body, marginTop: spacing.sm },
  otpRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xl, justifyContent: 'space-between' },
  otpBox: {
    flex: 1,
    height: 60,
    backgroundColor: colors.bg.overlay,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border.subtle,
    color: colors.text.primary,
    fontSize: fontSize.h2,
    fontWeight: fontWeight.bold,
    textAlign: 'center',
  },
  otpBoxFilled: { borderColor: colors.brand.primary, backgroundColor: 'rgba(0,122,255,0.1)' },
  cta: {
    backgroundColor: colors.brand.primary,
    borderRadius: radius.md,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: spacing.xl,
  },
  ctaText: { color: '#fff', fontWeight: fontWeight.bold, fontSize: fontSize.body },
  resendRow: { flexDirection: 'row', justifyContent: 'center', marginTop: spacing.lg },
  resendText: { color: colors.text.secondary, fontSize: fontSize.sm },
  resendMuted: { color: colors.text.muted, fontSize: fontSize.sm },
  resendLink: { color: colors.brand.primary, fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  hint: { color: colors.text.muted, fontSize: fontSize.xs, textAlign: 'center', marginTop: spacing.xl },
});
