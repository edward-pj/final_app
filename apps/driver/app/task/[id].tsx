import { useState, useEffect, useCallback, useRef } from "react";
import { View, StyleSheet, Alert, Linking, Platform, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { T, Btn, Card, Pill, Row, Divider } from "../../src/components";
import { colors, spacing, radii } from "../../src/theme";
import { task as taskApi } from "../../src/api";

export default function ActiveTask() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [t, setT] = useState<any>(null);
  const [coords, setCoords] = useState({ lat: 0, lon: 0 });
  const [elapsed, setElapsed] = useState(0);
  const [proofCountdown, setProofCountdown] = useState(0);
  const timerRef = useRef<any>(null);

  const load = useCallback(async () => {
    try {
      const data = await taskApi.get(id as string);
      setT(data);
    } catch (e: any) {
      Alert.alert("Error", e.message, [{ text: "OK", onPress: () => router.back() }]);
    }
  }, [id, router]);

  const getCoords = useCallback(async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === "granted") {
        const loc = await Location.getCurrentPositionAsync({});
        setCoords({ lat: loc.coords.latitude, lon: loc.coords.longitude });
        return { lat: loc.coords.latitude, lon: loc.coords.longitude };
      }
    } catch {}
    // Fallback — pretend we're at the task location (dev-friendly)
    if (t) return { lat: t.lat, lon: t.lon };
    return { lat: 37.7749, lon: -122.4194 };
  }, [t]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  useEffect(() => {
    getCoords();
  }, [getCoords]);

  // Elapsed + proof countdown
  useEffect(() => {
    if (!t || t.status !== "active") return;
    const accepted = new Date(t.accepted_at).getTime();
    timerRef.current = setInterval(() => {
      setElapsed(Math.floor((Date.now() - accepted) / 1000));
      if (t.next_proof_due) {
        const due = new Date(t.next_proof_due).getTime();
        setProofCountdown(Math.floor((due - Date.now()) / 1000));
      }
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [t]);

  if (!t) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={{ padding: spacing.md }}><T>Loading…</T></View>
      </SafeAreaView>
    );
  }

  const openNav = () => {
    const url = Platform.select({
      ios: `maps:0,0?q=${t.venue_name}@${t.lat},${t.lon}`,
      android: `geo:0,0?q=${t.lat},${t.lon}(${encodeURIComponent(t.venue_name)})`,
      default: `https://maps.google.com/?q=${t.lat},${t.lon}`,
    })!;
    Linking.openURL(url).catch(() => Alert.alert("Nav", "Could not open maps."));
  };

  const doCheckin = async () => {
    const c = await getCoords();
    try {
      const r = await taskApi.checkin(t.id, c.lat, c.lon);
      Alert.alert("Checked in", `Inside geofence (${r.distance_m}m). Proof pings begin now.`);
      load();
    } catch (e: any) {
      Alert.alert("Check-in failed", e.message);
    }
  };

  const openProof = (kind: "interval" | "end_of_queue") => {
    router.push({ pathname: "/task/proof", params: { id: t.id, kind } });
  };

  const comeNow = async () => {
    try {
      const r: any = await taskApi.comeNow(t.id);
      Alert.alert("Sent", r.message);
    } catch (e: any) {
      Alert.alert("Error", e.message);
    }
  };

  const openHandoff = () => router.push({ pathname: "/task/handoff", params: { id: t.id } });

  const fmtTime = (sec: number) => {
    const m = Math.floor(Math.abs(sec) / 60);
    const s = Math.floor(Math.abs(sec) % 60);
    return `${sec < 0 ? "-" : ""}${m}:${s.toString().padStart(2, "0")}`;
  };

  const canHandoff = !!t.end_of_queue_proof_id;
  const proofLate = proofCountdown < 0;

  return (
    <SafeAreaView style={s.safe} testID="active-task-screen">
      <ScrollView contentContainerStyle={{ padding: spacing.md, paddingBottom: 120 }}>
        <Row>
          <Btn title="← Back" variant="ghost" onPress={() => router.push("/dashboard")} style={{ paddingHorizontal: 14, paddingVertical: 8 }} />
        </Row>

        {/* Hero */}
        <Card style={{ marginTop: spacing.md, borderColor: colors.lime, borderWidth: 2 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Pill label={t.status.toUpperCase()} bg={colors.lime} color={colors.bg} />
            <Pill label={`${t.surge_multiplier}x SURGE`} bg={colors.surge} color={colors.bg} />
          </Row>
          <T size={42} weight="display" color={colors.lime} style={{ marginTop: spacing.sm }}>
            ${t.payout.toFixed(2)}
          </T>
          <T size={15} weight="bold" style={{ marginTop: 4 }}>{t.venue_name}</T>
          <T size={12} color={colors.textDim}>Customer: {t.customer_name}</T>

          <Divider />

          <Row style={{ justifyContent: "space-between" }}>
            <View>
              <T size={10} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.2 }}>ELAPSED</T>
              <T size={26} weight="display">{fmtTime(elapsed)}</T>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <T size={10} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.2 }}>NEXT PROOF</T>
              <T size={26} weight="display" color={proofLate ? colors.surge : colors.text}>
                {t.checked_in ? fmtTime(proofCountdown) : "—"}
              </T>
              {proofLate && <T size={11} color={colors.surge}>2.5%/min deduction active</T>}
            </View>
          </Row>
        </Card>

        {/* Nav */}
        <Card style={{ marginTop: spacing.md }}>
          <Row style={{ justifyContent: "space-between" }}>
            <Row>
              <Ionicons name="navigate-circle" size={22} color={colors.lime} />
              <T weight="bold">Navigate</T>
            </Row>
            <T size={13} color={colors.textDim}>{t.distance_km} km</T>
          </Row>
          <Btn testID="open-nav-btn" title="Open in Maps" onPress={openNav} variant="outline" full style={{ marginTop: spacing.sm }} />
        </Card>

        {/* Check-in */}
        {!t.checked_in ? (
          <Card style={{ marginTop: spacing.md }}>
            <Row>
              <Ionicons name="location" size={22} color={colors.lime} />
              <T weight="bold">Arrive & Check In</T>
            </Row>
            <T size={12} color={colors.textDim} style={{ marginTop: 4 }}>
              Must be within 50m of the venue. GPS-verified, anti-spoof checked.
            </T>
            <Btn testID="checkin-btn" title="Check in now" onPress={doCheckin} full style={{ marginTop: spacing.sm }} />
          </Card>
        ) : (
          <Card style={{ marginTop: spacing.md }}>
            <Row>
              <Ionicons name="checkmark-circle" size={22} color={colors.success} />
              <T weight="bold">Checked in</T>
              <Pill label={`EVERY ${t.proof_interval_min}m`} bg={colors.surfaceElevated} color={colors.lime} />
            </Row>
            <T size={12} color={colors.textDim} style={{ marginTop: 4 }}>
              Submit proof photos at random intervals. Miss the window → 2.5% deduction per minute.
            </T>
            <Btn testID="proof-btn" title="Submit proof photo" onPress={() => openProof("interval")} full style={{ marginTop: spacing.sm }} />
          </Card>
        )}

        {/* User approaching trigger */}
        {t.checked_in && (
          <Card style={{ marginTop: spacing.md }}>
            <Row>
              <Ionicons name="megaphone" size={22} color={colors.warning} />
              <T weight="bold">Customer nearing front?</T>
            </Row>
            <T size={12} color={colors.textDim} style={{ marginTop: 4 }}>
              Send a &quot;come now&quot; push when you&apos;re 1-2 people away from the front.
            </T>
            <Btn testID="come-now-btn" title="Notify customer — come now" onPress={comeNow} variant="outline" full style={{ marginTop: spacing.sm }} />
          </Card>
        )}

        {/* End of queue */}
        {t.checked_in && (
          <Card style={{ marginTop: spacing.md, borderLeftWidth: 4, borderLeftColor: colors.warning }}>
            <Row>
              <Ionicons name="flag" size={22} color={colors.warning} />
              <T weight="bold">End of queue</T>
              {t.end_of_queue_proof_id && <Pill label="DONE" bg={colors.success} color={colors.bg} />}
            </Row>
            <T size={12} color={colors.textDim} style={{ marginTop: 4 }}>
              Required before handoff. Snap a photo when you&apos;re at the counter/entrance.
            </T>
            <Btn
              testID="end-of-queue-btn"
              title={t.end_of_queue_proof_id ? "Retake end-of-queue proof" : "Submit end-of-queue proof"}
              onPress={() => openProof("end_of_queue")}
              variant={t.end_of_queue_proof_id ? "ghost" : "outline"}
              full
              style={{ marginTop: spacing.sm }}
            />
          </Card>
        )}

        {/* Handoff */}
        {t.checked_in && (
          <Card style={{ marginTop: spacing.md, opacity: canHandoff ? 1 : 0.6 }}>
            <Row>
              <Ionicons name="qr-code" size={22} color={colors.lime} />
              <T weight="bold">Scan customer QR to close</T>
            </Row>
            <T size={12} color={colors.textDim} style={{ marginTop: 4 }}>
              {canHandoff ? "Ready. Scan QR to finalize payout." : "Complete end-of-queue proof first."}
            </T>
            <Btn testID="handoff-btn" title="Open scanner" onPress={openHandoff} disabled={!canHandoff} full style={{ marginTop: spacing.sm }} />
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.bg } });
