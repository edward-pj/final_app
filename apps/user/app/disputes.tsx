import { useCallback, useState } from 'react';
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
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronLeft, AlertTriangle, Plus, MessageSquare } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../src/theme';
import { api } from '../src/api';

type Dispute = { id: string; subject: string; description: string; status: string; created_at: string; booking_id?: string | null };

const STATUS_COLORS: Record<string, string> = {
  open: colors.brand.warning,
  in_review: colors.brand.primary,
  resolved: colors.brand.success,
};

export default function DisputesScreen() {
  const router = useRouter();
  const [items, setItems] = useState<Dispute[]>([]);
  const [show, setShow] = useState(false);
  const [subject, setSubject] = useState('');
  const [desc, setDesc] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api.get<Dispute[]>('/disputes');
      setItems(data);
    } catch (e) {}
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const submit = async () => {
    if (!subject.trim() || !desc.trim()) {
      Alert.alert('Incomplete', 'Fill in subject and description.');
      return;
    }
    try {
      await api.post('/disputes', { subject, description: desc });
      setShow(false);
      setSubject('');
      setDesc('');
      load();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} testID="disp-back-btn">
            <ChevronLeft size={24} color={colors.text.primary} />
          </TouchableOpacity>
          <Text style={styles.title}>Support & Disputes</Text>
          <TouchableOpacity onPress={() => setShow(!show)} testID="new-dispute-btn">
            <Plus size={22} color={colors.brand.primary} />
          </TouchableOpacity>
        </View>

        {show && (
          <View style={styles.formCard}>
            <Text style={styles.formTitle}>New ticket</Text>
            <TextInput
              testID="dispute-subject"
              value={subject}
              onChangeText={setSubject}
              placeholder="Subject (e.g., Stander lost our spot)"
              placeholderTextColor={colors.text.muted}
              style={styles.input}
            />
            <TextInput
              testID="dispute-desc"
              value={desc}
              onChangeText={setDesc}
              multiline
              placeholder="Tell us what happened…"
              placeholderTextColor={colors.text.muted}
              style={[styles.input, { minHeight: 100, textAlignVertical: 'top' }]}
            />
            <TouchableOpacity style={styles.submit} onPress={submit} testID="submit-dispute-btn">
              <Text style={styles.submitText}>Submit</Text>
            </TouchableOpacity>
          </View>
        )}

        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <MessageSquare size={36} color={colors.text.muted} />
              <Text style={styles.emptyTitle}>No tickets yet</Text>
              <Text style={styles.emptySub}>Tap + to file a dispute or support request.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card} testID={`dispute-${item.id}`}>
              <View style={styles.cardHead}>
                <AlertTriangle size={14} color={STATUS_COLORS[item.status] || colors.text.secondary} />
                <Text style={styles.cardSubject} numberOfLines={1}>{item.subject}</Text>
                <View style={[styles.statusPill, { backgroundColor: `${STATUS_COLORS[item.status]}22` }]}>
                  <Text style={[styles.statusText, { color: STATUS_COLORS[item.status] }]}>{item.status.toUpperCase()}</Text>
                </View>
              </View>
              <Text style={styles.cardDesc} numberOfLines={3}>{item.description}</Text>
              <Text style={styles.cardTime}>{new Date(item.created_at).toLocaleString()}</Text>
            </View>
          )}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  title: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  formCard: {
    margin: spacing.lg, padding: spacing.md,
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, gap: spacing.sm,
  },
  formTitle: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  input: {
    backgroundColor: colors.bg.overlay, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md, color: colors.text.primary, fontSize: fontSize.body,
  },
  submit: { backgroundColor: colors.brand.primary, padding: 12, borderRadius: radius.md, alignItems: 'center' },
  submitText: { color: '#fff', fontWeight: fontWeight.bold, fontSize: fontSize.body },
  empty: { alignItems: 'center', paddingVertical: 80, gap: spacing.sm },
  emptyTitle: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: '700' },
  emptySub: { color: colors.text.secondary, fontSize: fontSize.sm, textAlign: 'center' },
  card: {
    backgroundColor: colors.bg.elevated, borderWidth: 1, borderColor: colors.border.subtle,
    borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardSubject: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.semibold, flex: 1 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  statusText: { fontSize: 9, fontWeight: '700' },
  cardDesc: { color: colors.text.secondary, fontSize: fontSize.sm, marginTop: 6, lineHeight: 18 },
  cardTime: { color: colors.text.muted, fontSize: 10, marginTop: 8 },
});
