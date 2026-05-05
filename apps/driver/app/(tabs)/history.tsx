import { useCallback, useState } from "react";
import { View, StyleSheet, ScrollView, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { T, Card, Pill, Row } from "../../src/components";
import { colors, spacing } from "../../src/theme";
import { earnings as api } from "../../src/api";

export default function History() {
  const [items, setItems] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.history();
      setItems(r.items || []);
    } catch {}
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  return (
    <SafeAreaView style={s.safe} testID="history-screen">
      <ScrollView
        contentContainerStyle={{ padding: spacing.md, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.lime} />}
      >
        <T size={32} weight="display">History</T>
        <T size={13} color={colors.textDim} style={{ marginTop: 4 }}>
          Every completed or cancelled task — fully auditable.
        </T>

        <View style={{ marginTop: spacing.lg }}>
          {items.length === 0 && (
            <View style={{ alignItems: "center", marginTop: spacing.xxl }}>
              <Ionicons name="time-outline" size={48} color={colors.textMuted} />
              <T color={colors.textDim} style={{ marginTop: spacing.md }}>
                No completed tasks yet.
              </T>
            </View>
          )}
          {items.map((t) => (
            <Card key={t.id} style={{ marginBottom: spacing.sm }} testID={`history-${t.id}`}>
              <Row style={{ justifyContent: "space-between" }}>
                <View style={{ flex: 1 }}>
                  <Row>
                    <Pill
                      label={t.no_show ? "NO-SHOW" : t.status.toUpperCase()}
                      bg={t.no_show ? colors.warning : colors.success}
                      color={colors.bg}
                    />
                    {t.surge_multiplier > 1 && (
                      <Pill label={`${t.surge_multiplier}x`} bg={colors.surge} color={colors.bg} />
                    )}
                  </Row>
                  <T weight="bold" style={{ marginTop: 6 }}>{t.venue_name}</T>
                  <T size={12} color={colors.textDim}>
                    {t.completed_at?.slice(0, 16).replace("T", " ") ?? "—"}
                  </T>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <T size={22} weight="display" color={colors.lime}>${t.payout.toFixed(2)}</T>
                  <T size={11} color={colors.textMuted}>{t.distance_km} km</T>
                </View>
              </Row>
            </Card>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.bg } });
