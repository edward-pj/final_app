import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Star, ChevronLeft, Heart } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../../src/theme';
import { api } from '../../../src/api';

const TIPS = [0, 20, 50, 100, 200];

export default function ReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [rating, setRating] = useState(5);
  const [review, setReview] = useState('');
  const [tip, setTip] = useState(0);
  const [customTip, setCustomTip] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    setSubmitting(true);
    try {
      const finalTip = customTip ? parseInt(customTip, 10) || 0 : tip;
      await api.post(`/bookings/${id}/review`, { rating, review, tip_amount: finalTip });
      Alert.alert('Thanks!', 'Your review has been submitted.', [
        { text: 'Done', onPress: () => router.replace('/(tabs)/bookings') },
      ]);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} testID="review-back-btn">
            <ChevronLeft size={24} color={colors.text.primary} />
          </TouchableOpacity>
          <Text style={styles.title}>Rate your Stander</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          <Text style={styles.prompt}>How was your experience?</Text>

          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((n) => (
              <TouchableOpacity
                key={n}
                testID={`star-${n}`}
                onPress={() => setRating(n)}
                style={{ padding: 4 }}
              >
                <Star
                  size={44}
                  color={n <= rating ? colors.brand.accent : 'rgba(255,255,255,0.2)'}
                  fill={n <= rating ? colors.brand.accent : 'transparent'}
                />
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.subLabel}>Leave a note (optional)</Text>
          <TextInput
            testID="review-input"
            value={review}
            onChangeText={setReview}
            multiline
            placeholder="Arrived on time, kept me updated…"
            placeholderTextColor={colors.text.muted}
            style={styles.textarea}
          />

          <View style={styles.tipCard}>
            <View style={styles.tipHead}>
              <Heart size={18} color={colors.brand.error} fill={colors.brand.error} />
              <Text style={styles.tipTitle}>Leave a tip</Text>
            </View>
            <Text style={styles.tipSub}>Deducted from your wallet balance.</Text>
            <View style={styles.tipRow}>
              {TIPS.map((amt) => (
                <TouchableOpacity
                  key={amt}
                  testID={`tip-${amt}`}
                  style={[styles.tipBtn, !customTip && tip === amt && styles.tipBtnActive]}
                  onPress={() => { setTip(amt); setCustomTip(''); }}
                >
                  <Text style={[styles.tipText, !customTip && tip === amt && { color: '#fff' }]}>
                    {amt === 0 ? 'No tip' : `₹${amt}`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              testID="custom-tip"
              value={customTip}
              onChangeText={(v) => setCustomTip(v.replace(/[^0-9]/g, '').slice(0, 5))}
              keyboardType="number-pad"
              placeholder="Custom tip amount"
              placeholderTextColor={colors.text.muted}
              style={styles.tipInput}
            />
          </View>
        </ScrollView>

        <View style={styles.ctaBar}>
          <TouchableOpacity
            testID="submit-review-btn"
            style={[styles.cta, submitting && { opacity: 0.5 }]}
            onPress={submit}
            disabled={submitting}
          >
            <Text style={styles.ctaText}>{submitting ? 'Submitting…' : 'Submit'}</Text>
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
  prompt: { color: colors.text.primary, fontSize: fontSize.h2, fontWeight: fontWeight.bold, textAlign: 'center', marginTop: spacing.md, letterSpacing: -0.5 },
  starsRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, marginVertical: spacing.lg },
  subLabel: { color: colors.text.secondary, fontSize: fontSize.sm, fontWeight: '600', marginBottom: spacing.sm, marginTop: spacing.md },
  textarea: {
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md, color: colors.text.primary, fontSize: fontSize.body,
    minHeight: 100, textAlignVertical: 'top',
  },
  tipCard: {
    backgroundColor: colors.bg.overlay,
    borderRadius: radius.lg, padding: spacing.md,
    borderWidth: 1, borderColor: colors.border.subtle,
    marginTop: spacing.lg,
  },
  tipHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  tipTitle: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  tipSub: { color: colors.text.secondary, fontSize: fontSize.xs, marginTop: 4, marginBottom: spacing.md },
  tipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tipBtn: {
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.pill,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
  },
  tipBtnActive: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  tipText: { color: colors.text.primary, fontSize: fontSize.sm, fontWeight: '700' },
  tipInput: {
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md, color: colors.text.primary, fontSize: fontSize.body,
    marginTop: spacing.sm,
  },
  ctaBar: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: colors.bg.elevated, borderTopWidth: 1, borderTopColor: colors.border.subtle,
    padding: spacing.md,
  },
  cta: { backgroundColor: colors.brand.primary, paddingVertical: 16, borderRadius: radius.md, alignItems: 'center' },
  ctaText: { color: '#fff', fontWeight: fontWeight.bold, fontSize: fontSize.body },
});
