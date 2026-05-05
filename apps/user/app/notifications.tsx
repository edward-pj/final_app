import { useCallback, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronLeft, Bell, CheckCheck } from 'lucide-react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '../src/theme';
import { api } from '../src/api';

type Notif = {
  id: string; title: string; body: string; kind: string;
  booking_id?: string | null; photo_url?: string | null; read: boolean; created_at: string;
};

export default function NotificationsScreen() {
  const router = useRouter();
  const [items, setItems] = useState<Notif[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api.get<Notif[]>('/notifications');
      setItems(data);
    } catch (e) {}
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const markAll = async () => {
    await api.post('/notifications/mark-all-read');
    load();
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} testID="notif-back-btn">
          <ChevronLeft size={24} color={colors.text.primary} />
        </TouchableOpacity>
        <Text style={styles.title}>Notifications</Text>
        <TouchableOpacity onPress={markAll} testID="mark-all-btn">
          <CheckCheck size={20} color={colors.brand.primary} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand.primary} />}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Bell size={32} color={colors.text.muted} />
            <Text style={styles.emptyText}>No notifications yet.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            testID={`notif-${item.id}`}
            style={[styles.item, !item.read && styles.itemUnread]}
            onPress={() => item.booking_id && router.push(`/booking/${item.booking_id}`)}
          >
            <View style={styles.dotCol}>
              {!item.read && <View style={styles.unreadDot} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.notifTitle}>{item.title}</Text>
              <Text style={styles.notifBody}>{item.body}</Text>
              <Text style={styles.notifTime}>{new Date(item.created_at).toLocaleString()}</Text>
            </View>
            {item.photo_url && <Image source={{ uri: item.photo_url }} style={styles.thumb} />}
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.base },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  title: { color: colors.text.primary, fontSize: fontSize.h4, fontWeight: fontWeight.bold },
  empty: { alignItems: 'center', paddingVertical: 80, gap: spacing.sm },
  emptyText: { color: colors.text.muted, fontSize: fontSize.sm },
  item: {
    flexDirection: 'row', gap: spacing.sm,
    backgroundColor: colors.bg.elevated,
    borderRadius: radius.md, padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border.subtle,
  },
  itemUnread: { borderColor: colors.brand.primary, backgroundColor: 'rgba(0,122,255,0.05)' },
  dotCol: { width: 10, alignItems: 'center', paddingTop: 6 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand.primary },
  notifTitle: { color: colors.text.primary, fontSize: fontSize.body, fontWeight: fontWeight.bold },
  notifBody: { color: colors.text.secondary, fontSize: fontSize.sm, marginTop: 4, lineHeight: 18 },
  notifTime: { color: colors.text.muted, fontSize: 10, marginTop: 6 },
  thumb: { width: 50, height: 50, borderRadius: 8 },
});
