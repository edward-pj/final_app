import { useCallback, useState } from "react";
import { View, StyleSheet, ScrollView, Alert, Image, TouchableOpacity } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { T, Btn, Card, Pill, Row, Divider } from "../../src/components";
import { colors, spacing } from "../../src/theme";
import { auth, clearToken } from "../../src/api";

export default function Profile() {
  const router = useRouter();
  const [me, setMe] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      setMe(await auth.me());
    } catch {
      router.replace("/phone");
    }
  }, [router]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const logout = async () => {
    await clearToken();
    router.replace("/phone");
  };

  if (!me) return <SafeAreaView style={s.safe} />;

  return (
    <SafeAreaView style={s.safe} testID="profile-screen">
      <ScrollView contentContainerStyle={{ padding: spacing.md, paddingBottom: 100 }}>
        <T size={32} weight="display">Profile</T>

        <Card style={{ marginTop: spacing.md }}>
          <Row gap={spacing.md}>
            <Image
              source={{ uri: "https://images.pexels.com/photos/33670852/pexels-photo-33670852.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=300&w=300" }}
              style={s.avatar}
            />
            <View style={{ flex: 1 }}>
              <T size={18} weight="bold">{me.full_name || "Anonymous"}</T>
              <T size={13} color={colors.textDim}>{me.phone}</T>
              <Row style={{ marginTop: 6 }}>
                <Pill
                  label={me.kyc_status?.toUpperCase() ?? "PENDING"}
                  bg={me.kyc_status === "approved" ? colors.success : colors.warning}
                  color={colors.bg}
                />
                {me.bank_linked && <Pill label={`BANK ****${me.bank_last4 ?? "----"}`} bg={colors.lime} color={colors.bg} />}
              </Row>
            </View>
          </Row>
        </Card>

        <Card style={{ marginTop: spacing.md }}>
          <T size={11} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.5 }}>SAFETY & HEALTH</T>
          <SafetyStat label="Proof failures" value={me.proof_fail_count ?? 0} cap={3} />
          <SafetyStat label="Account status" value={me.suspended_until ? "SUSPENDED" : "ACTIVE"} isText />
        </Card>

        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          <MenuItem icon="notifications-outline" label="Notifications" onPress={() => router.push("/notifications")} testID="menu-notifications" />
          <MenuItem icon="help-circle-outline" label="Support & Disputes" onPress={() => router.push("/support")} testID="menu-support" />
          <MenuItem icon="alert-circle-outline" label="Emergency SOS" danger onPress={() => router.push("/support")} testID="menu-sos" />
          <MenuItem icon="card-outline" label="KYC / Documents" onPress={() => router.push("/kyc")} testID="menu-kyc" />
          <MenuItem icon="log-out-outline" label="Log out" onPress={logout} testID="menu-logout" />
        </View>

        <T size={11} color={colors.textMuted} style={{ textAlign: "center", marginTop: spacing.xl }}>
          QStander v1.0.0 — standing for what matters.
        </T>
      </ScrollView>
    </SafeAreaView>
  );
}

function SafetyStat({ label, value, cap, isText }: any) {
  const color = isText ? (value === "ACTIVE" ? colors.success : colors.surge) : value >= (cap ?? 999) ? colors.surge : colors.text;
  return (
    <Row style={{ justifyContent: "space-between", marginTop: spacing.sm }}>
      <T size={13} color={colors.textDim}>{label}</T>
      <T weight="bold" color={color}>{isText ? value : `${value}${cap ? ` / ${cap}` : ""}`}</T>
    </Row>
  );
}

function MenuItem({ icon, label, onPress, danger, testID }: any) {
  return (
    <TouchableOpacity onPress={onPress} testID={testID} activeOpacity={0.7}>
      <Card style={{ padding: 14 }}>
        <Row style={{ justifyContent: "space-between" }}>
          <Row>
            <Ionicons name={icon} size={22} color={danger ? colors.surge : colors.text} />
            <T size={15} weight="med" color={danger ? colors.surge : colors.text} style={{ marginLeft: 12 }}>{label}</T>
          </Row>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </Row>
      </Card>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  avatar: { width: 72, height: 72, borderRadius: 36, borderWidth: 2, borderColor: colors.lime },
});
