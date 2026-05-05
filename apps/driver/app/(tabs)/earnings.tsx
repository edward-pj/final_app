import { useState, useCallback } from "react";
import { View, StyleSheet, ScrollView, Alert, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { T, Btn, Card, Pill, Row, Divider } from "../../src/components";
import { colors, spacing, radii } from "../../src/theme";
import { earnings as earningsApi } from "../../src/api";

export default function Earnings() {
  const router = useRouter();
  const [summary, setSummary] = useState<any>(null);
  const [log, setLog] = useState<any[]>([]);
  const [pens, setPens] = useState<any[]>([]);
  const [tab, setTab] = useState<"earnings" | "penalties">("earnings");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [sum, l, p] = await Promise.all([earningsApi.summary(), earningsApi.log(), earningsApi.penalties()]);
      setSummary(sum);
      setLog(l.items || []);
      setPens(p.items || []);
    } catch (e: any) {
      console.log("earnings load err", e.message);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const cashout = async () => {
    try {
      const r = await earningsApi.cashout();
      Alert.alert("Cashout requested", `$${r.amount.toFixed(2)} sent to your bank.`);
      load();
    } catch (e: any) {
      Alert.alert("Cannot cash out", e.message);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const maxDay = Math.max(1, ...(summary?.series_7d?.map((d: any) => d.amount) || [1]));

  return (
    <SafeAreaView style={s.safe} testID="earnings-screen">
      <ScrollView
        contentContainerStyle={{ padding: spacing.md, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.lime} />}
      >
        <T size={32} weight="display">Earnings</T>

        {/* Wallet card */}
        <Card style={{ marginTop: spacing.md, borderColor: colors.lime, borderWidth: 2 }} testID="wallet-card">
          <T size={11} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.5 }}>AVAILABLE</T>
          <T size={56} weight="display" color={colors.lime}>
            ${(summary?.wallet_available ?? 0).toFixed(2)}
          </T>
          <Row style={{ marginTop: 4 }}>
            <T size={12} color={colors.textDim}>Pending ${((summary?.wallet_pending ?? 0)).toFixed(2)}</T>
          </Row>
          <Btn testID="cashout-btn" title="Cash out to bank" onPress={cashout} full style={{ marginTop: spacing.md }} />
        </Card>

        {/* Stats row */}
        <Row style={{ marginTop: spacing.md }} gap={spacing.sm}>
          <StatCard label="TODAY" amount={summary?.today?.amount ?? 0} sub={`${summary?.today?.count ?? 0} tasks`} />
          <StatCard label="7 DAYS" amount={summary?.week?.amount ?? 0} sub={`${summary?.week?.count ?? 0} tasks`} />
          <StatCard label="30 DAYS" amount={summary?.month?.amount ?? 0} sub={`${summary?.month?.count ?? 0} tasks`} />
        </Row>

        {/* 7d chart */}
        <Card style={{ marginTop: spacing.md }}>
          <T size={11} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.5 }}>LAST 7 DAYS</T>
          <View style={s.chart}>
            {(summary?.series_7d || []).map((d: any, i: number) => (
              <View key={i} style={{ flex: 1, alignItems: "center", gap: 4 }}>
                <View
                  style={{
                    width: "70%",
                    height: Math.max(4, (d.amount / maxDay) * 100),
                    backgroundColor: d.amount > 0 ? colors.lime : colors.border,
                    borderRadius: 4,
                  }}
                />
                <T size={10} color={colors.textDim}>{d.day?.slice(5) ?? ""}</T>
              </View>
            ))}
          </View>
          <Divider />
          <Row style={{ justifyContent: "space-between" }}>
            <T size={12} color={colors.textDim}>Forecast 7d</T>
            <T weight="bold">${(summary?.forecast_7d ?? 0).toFixed(2)}</T>
          </Row>
          <Row style={{ justifyContent: "space-between", marginTop: 6 }}>
            <T size={12} color={colors.textDim}>Forecast 30d</T>
            <T weight="bold">${(summary?.forecast_30d ?? 0).toFixed(2)}</T>
          </Row>
        </Card>

        {/* Tabs */}
        <Row style={{ marginTop: spacing.lg }} gap={spacing.sm}>
          <TabBtn label="EARNINGS LOG" active={tab === "earnings"} onPress={() => setTab("earnings")} />
          <TabBtn label={`PENALTIES (${pens.length})`} active={tab === "penalties"} onPress={() => setTab("penalties")} />
        </Row>

        {tab === "earnings" ? (
          <View style={{ marginTop: spacing.md }}>
            {log.length === 0 && <T color={colors.textDim}>No completed tasks yet.</T>}
            {log.map((e) => (
              <Card key={e.id} style={{ marginBottom: spacing.sm }}>
                <Row style={{ justifyContent: "space-between" }}>
                  <View>
                    <T weight="bold">Task #{e.task_id.slice(0, 6)}</T>
                    <T size={12} color={colors.textDim}>
                      {e.created_at?.slice(0, 16).replace("T", " ")}
                    </T>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <T size={20} weight="display" color={colors.lime}>+${e.net_amount.toFixed(2)}</T>
                    {e.penalty_total > 0 && (
                      <T size={11} color={colors.surge}>−${e.penalty_total.toFixed(2)} penalty</T>
                    )}
                  </View>
                </Row>
              </Card>
            ))}
          </View>
        ) : (
          <View style={{ marginTop: spacing.md }}>
            {pens.length === 0 && <T color={colors.textDim}>Clean record. Keep it up.</T>}
            {pens.map((p) => (
              <Card key={p.id} style={{ marginBottom: spacing.sm, borderLeftWidth: 4, borderLeftColor: colors.surge }} testID={`penalty-${p.id}`}>
                <Row style={{ justifyContent: "space-between" }}>
                  <View style={{ flex: 1, marginRight: spacing.sm }}>
                    <Pill label={p.kind.toUpperCase().replace("_", " ")} bg={colors.surge} color={colors.text} />
                    <T weight="bold" style={{ marginTop: 6 }}>{p.reason}</T>
                    <T size={11} color={colors.textDim} style={{ marginTop: 2 }}>
                      {p.created_at?.slice(0, 16).replace("T", " ")}
                    </T>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <T size={18} weight="display" color={colors.surge}>−${p.amount_usd.toFixed(2)}</T>
                  </View>
                </Row>
                <Btn
                  title="Dispute"
                  variant="ghost"
                  onPress={() => router.push({ pathname: "/support", params: { related: p.id, subject: `Dispute ${p.kind}` } })}
                  style={{ marginTop: spacing.sm, alignSelf: "flex-start" }}
                />
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({ label, amount, sub }: { label: string; amount: number; sub: string }) {
  return (
    <Card style={{ flex: 1, padding: 12 }}>
      <T size={10} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.2 }}>{label}</T>
      <T size={22} weight="display" style={{ marginTop: 4 }}>${amount.toFixed(0)}</T>
      <T size={11} color={colors.textMuted}>{sub}</T>
    </Card>
  );
}

function TabBtn({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Btn
      title={label}
      onPress={onPress}
      variant={active ? "primary" : "ghost"}
      style={{ flex: 1, paddingVertical: 10 }}
    />
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  chart: {
    flexDirection: "row",
    alignItems: "flex-end",
    height: 120,
    marginVertical: spacing.md,
    gap: 4,
  },
});
