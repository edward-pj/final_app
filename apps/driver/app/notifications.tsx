import { useState, useCallback } from "react";
import { View, StyleSheet, ScrollView, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { T, Btn, Card, Pill, Row } from "../src/components";
import { colors, spacing } from "../src/theme";
import { support } from "../src/api";

export default function Notifications() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await support.notifications();
      setItems(r.items || []);
    } catch {}
  }, []);

  useFocusEffect(useCallback(() => { load(); support.readAll().catch(()=>{}); }, [load]));

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const iconFor = (kind: string) => {
    if (kind === "danger") return { name: "alert-circle" as const, color: colors.surge };
    if (kind === "warning") return { name: "warning" as const, color: colors.warning };
    if (kind === "success") return { name: "checkmark-circle" as const, color: colors.success };
    return { name: "notifications" as const, color: colors.lime };
  };

  return (
    <SafeAreaView style={s.safe} testID="notifications-screen">
      <Row style={{ padding: spacing.md, justifyContent: "space-between" }}>
        <Btn title="← Back" variant="ghost" onPress={() => router.back()} style={{ paddingHorizontal: 14, paddingVertical: 8 }} />
        <T size={20} weight="display">Notifications</T>
        <View style={{ width: 60 }} />
      </Row>

      <ScrollView
        contentContainerStyle={{ padding: spacing.md, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.lime} />}
      >
        {items.length === 0 && (
          <View style={{ alignItems: "center", marginTop: 60 }}>
            <Ionicons name="notifications-off-outline" size={48} color={colors.textMuted} />
            <T color={colors.textDim} style={{ marginTop: 12 }}>No notifications yet.</T>
          </View>
        )}
        {items.map((n) => {
          const ic = iconFor(n.kind);
          return (
            <Card key={n.id} style={{ marginBottom: spacing.sm }} testID={`notif-${n.id}`}>
              <Row gap={12}>
                <Ionicons name={ic.name} size={24} color={ic.color} />
                <View style={{ flex: 1 }}>
                  <T weight="bold">{n.title}</T>
                  <T size={13} color={colors.textDim}>{n.body}</T>
                  <T size={11} color={colors.textMuted} style={{ marginTop: 4 }}>
                    {n.created_at?.slice(0, 16).replace("T", " ")}
                  </T>
                </View>
              </Row>
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.bg } });
