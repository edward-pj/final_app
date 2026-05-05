import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { ChevronLeft, Send, ShieldCheck } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../../../src/theme';
import { api } from '../../../src/api';

type Msg = { id: string; sender: 'user' | 'stander'; text: string; created_at: string };

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const listRef = useRef<FlatList>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.get<Msg[]>(`/bookings/${id}/messages`);
      setMsgs(data);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    } catch (e) {}
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
      const t = setInterval(load, 3000);
      return () => clearInterval(t);
    }, [load])
  );

  const send = async () => {
    if (!text.trim()) return;
    const content = text.trim();
    setText('');
    try {
      await api.post(`/bookings/${id}/messages`, { text: content });
      load();
    } catch (e) {}
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} testID="chat-back-btn">
            <ChevronLeft size={24} color={colors.text.primary} />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={styles.title}>Chat</Text>
            <View style={styles.anonBadge}>
              <ShieldCheck size={10} color={colors.brand.success} />
              <Text style={styles.anonText}>Anonymised</Text>
            </View>
          </View>
          <View style={{ width: 24 }} />
        </View>

        <FlatList
          ref={listRef}
          data={msgs}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: spacing.md, paddingBottom: spacing.lg }}
          renderItem={({ item }) => (
            <View
              testID={`msg-${item.id}`}
              style={[styles.bubble, item.sender === 'user' ? styles.bubbleUser : styles.bubbleStander]}
            >
              <Text style={[styles.bubbleText, item.sender === 'user' && { color: '#fff' }]}>{item.text}</Text>
              <Text style={[styles.bubbleTime, item.sender === 'user' && { color: 'rgba(255,255,255,0.6)' }]}>
                {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </Text>
            </View>
          )}
          ListEmptyComponent={<Text style={styles.empty}>Say hi to your Stander 👋</Text>}
        />

        <View style={styles.inputBar}>
          <TextInput
            testID="chat-input"
            value={text}
            onChangeText={setText}
            placeholder="Message…"
            placeholderTextColor={colors.text.muted}
            style={styles.input}
            onSubmitEditing={send}
            returnKeyType="send"
          />
          <TouchableOpacity
            testID="chat-send-btn"
            style={[styles.sendBtn, !text.trim() && { opacity: 0.5 }]}
            onPress={send}
            disabled={!text.trim()}
          >
            <Send size={18} color="#fff" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, gap: spacing.md },
  title: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  anonBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: 'rgba(50,215,75,0.15)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill, marginTop: 2,
  },
  anonText: { color: colors.brand.success, fontSize: 10, fontWeight: '700' },
  bubble: { padding: spacing.md, borderRadius: radius.lg, marginVertical: 4, maxWidth: '78%' },
  bubbleUser: { backgroundColor: colors.brand.primary, alignSelf: 'flex-end', borderBottomRightRadius: 4 },
  bubbleStander: {
    backgroundColor: colors.bg.elevated, alignSelf: 'flex-start', borderBottomLeftRadius: 4,
    borderWidth: 1, borderColor: colors.border.subtle,
  },
  bubbleText: { color: colors.text.primary, fontSize: fontSize.body },
  bubbleTime: { color: colors.text.muted, fontSize: 10, marginTop: 4 },
  empty: { color: colors.text.muted, textAlign: 'center', marginTop: 80 },
  inputBar: {
    flexDirection: 'row', gap: spacing.sm, padding: spacing.md,
    borderTopWidth: 1, borderTopColor: colors.border.subtle, backgroundColor: colors.bg.elevated,
  },
  input: {
    flex: 1, backgroundColor: colors.bg.overlay, borderRadius: radius.pill,
    paddingHorizontal: spacing.md, paddingVertical: 12, color: colors.text.primary,
    fontSize: fontSize.body, borderWidth: 1, borderColor: colors.border.subtle,
  },
  sendBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: colors.brand.primary,
    alignItems: 'center', justifyContent: 'center',
  },
});
