import { useEffect, useState, useRef, useCallback } from "react";
import {
  View,
  StyleSheet,
  Modal,
  TouchableOpacity,
  FlatList,
  Alert,
  Animated,
  Easing,
  Platform,
  RefreshControl,
  ScrollView,
  Image,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { T, Btn, Card, Pill, Row } from "../../src/components";
import { colors, spacing, radii } from "../../src/theme";
import { dashboard, auth } from "../../src/api";
import { openWS } from "../../src/ws";
import { getToken } from "../../src/api";

const DEFAULT_COORDS = { latitude: 37.7749, longitude: -122.4194 };

export default function Dashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [worker, setWorker] = useState<any>(null);
  const [online, setOnline] = useState(false);
  const [coords, setCoords] = useState(DEFAULT_COORDS);
  const [offers, setOffers] = useState<any[]>([]);
  const [zones, setZones] = useState<any[]>([]);
  const [selectedOffer, setSelectedOffer] = useState<any>(null);
  const [countdown, setCountdown] = useState(15);
  const [activeTask, setActiveTask] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const pulse = useRef(new Animated.Value(1)).current;

  // ── Real-time push: when the backend dispatches a booking specifically to
  //    this driver, pop the offer modal immediately (no polling lag).
  useEffect(() => {
    const ws = openWS(getToken);
    const off = ws.on("new_offer", (payload: any) => {
      // Refresh list so the new task is reflected, then auto-select it.
      const c = coords;
      loadOffers(c.latitude, c.longitude).then(() => {
        setSelectedOffer({
          id: payload.task_id,
          venue_name: payload.venue_name,
          payout: payload.payout,
          surge_multiplier: payload.surge_multiplier ?? 1.0,
          surge_reason: "Direct dispatch",
          est_duration_min: payload.est_duration_min,
          customer_name: payload.customer_name,
          distance_km: 0,
          lat: payload.lat,
          lon: payload.lon,
          category: "Direct",
        });
      });
    });
    return () => { off(); ws.close(); };
    // we deliberately don't include `coords` in deps — the WS lives for the screen's lifetime
    // and reads coords from closure; the loadOffers call inside handles the latest values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  // Pulse animation for ONLINE indicator
  useEffect(() => {
    if (online) {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1.3, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        ])
      ).start();
    } else {
      pulse.setValue(1);
    }
  }, [online]);

  const loadMe = useCallback(async () => {
    try {
      const me = await auth.me();
      setWorker(me);
      setOnline(!!me.online);
    } catch {}
  }, []);

  const getCoords = useCallback(async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === "granted") {
        const loc = await Location.getCurrentPositionAsync({});
        setCoords({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
        return { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
      }
    } catch {}
    return DEFAULT_COORDS;
  }, []);

  const loadOffers = useCallback(async (lat: number, lon: number) => {
    try {
      const [o, h, a] = await Promise.all([
        dashboard.offers(lat, lon),
        dashboard.heatmap(lat, lon),
        dashboard.activeTask(),
      ]);
      setOffers(o.offers || []);
      setZones(h.zones || []);
      setActiveTask(a.task);
    } catch (e: any) {
      console.log("offers err", e.message);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        await loadMe();
        const c = await getCoords();
        await loadOffers(c.latitude, c.longitude);
      })();
    }, [loadMe, getCoords, loadOffers])
  );

  // Poll offers every 10s while online
  useEffect(() => {
    if (!online) return;
    const id = setInterval(() => loadOffers(coords.latitude, coords.longitude), 10000);
    return () => clearInterval(id);
  }, [online, coords, loadOffers]);

  const toggleOnline = async () => {
    try {
      const next = !online;
      if (next && worker?.kyc_status !== "approved") {
        Alert.alert("KYC required", "Complete KYC to go online.", [
          { text: "Cancel" },
          { text: "Start KYC", onPress: () => router.push("/kyc") },
        ]);
        return;
      }
      // Ensure we have a usable coordinate — fall back to default if permission denied
      let c = coords;
      if (!c || (c.latitude === 0 && c.longitude === 0)) {
        c = await getCoords();
      }
      await dashboard.setPresence(next, c.latitude, c.longitude);
      setOnline(next);
      if (next) loadOffers(c.latitude, c.longitude);
    } catch (e: any) {
      Alert.alert("Error", e.message);
    }
  };

  // Task offer countdown
  // Auto-expire offer modal after 15s — paused while an accept is inflight so the
  // user's tap isn't silently abandoned mid-request.
  useEffect(() => {
    if (!selectedOffer || accepting) return;
    setCountdown(15);
    const id = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          setSelectedOffer(null);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [selectedOffer, accepting]);

  const acceptOffer = async () => {
    // Guards: re-entry, no offer selected, must be online
    if (accepting) return;
    if (!selectedOffer) return;
    if (!online) {
      Alert.alert("You're offline", "Go online before accepting offers.");
      return;
    }

    setAccepting(true);
    try {
      const r = await dashboard.accept(selectedOffer.id);
      const taskId = r?.task?.id;
      if (!taskId) {
        throw new Error("Server didn't return a task id. Please retry.");
      }
      // Clear modal then navigate. router.push is sync, so do it after state updates.
      setSelectedOffer(null);
      router.push({ pathname: "/task/[id]", params: { id: taskId } });
    } catch (e: any) {
      // Map common failure modes to clear messages
      const raw = e?.message ?? "";
      let title = "Cannot accept";
      let msg = raw || "Please try again.";
      if (/already taken|409/i.test(raw)) {
        title = "Just missed it";
        msg = "Another stander accepted this offer first.";
        // Refresh the list so the stale offer disappears
        loadOffers(coords.latitude, coords.longitude).catch(() => {});
        setSelectedOffer(null);
      } else if (/network|fetch|timeout|failed to fetch/i.test(raw)) {
        title = "Connection lost";
        msg = "Check your internet and try again.";
      } else if (/suspend/i.test(raw)) {
        title = "Account suspended";
      }
      Alert.alert(title, msg);
    } finally {
      setAccepting(false);
    }
  };

  const rejectOffer = async () => {
    if (accepting) return;
    if (!selectedOffer) return;
    const id = selectedOffer.id;
    setSelectedOffer(null);
    try {
      await dashboard.reject(id);
    } catch {
      // Reject is fire-and-forget UX-wise; the offer is gone from the user's view either way.
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    const c = await getCoords();
    await loadOffers(c.latitude, c.longitude);
    await loadMe();
    setRefreshing(false);
  };

  return (
    <View style={s.root} testID="dashboard-screen">
      {/* Map placeholder with simulated heatmap zones */}
      <View style={[s.mapWrap, { paddingTop: insets.top }]}>
        <Image
          source={{ uri: "https://images.pexels.com/photos/10560947/pexels-photo-10560947.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940" }}
          style={s.mapImg}
        />
        <View style={s.mapOverlay} />
        {/* Render simulated heat dots */}
        {zones.map((z, i) => {
          const top = 80 + ((i * 70) % 260);
          const left = 40 + ((i * 110) % 280);
          const size = 60 + z.intensity * 80;
          return (
            <View
              key={i}
              style={[
                s.heatDot,
                {
                  top,
                  left,
                  width: size,
                  height: size,
                  borderRadius: size / 2,
                  backgroundColor: z.multiplier >= 2 ? colors.surge : z.multiplier >= 1.5 ? colors.warning : colors.lime,
                  opacity: 0.15 + z.intensity * 0.25,
                },
              ]}
            />
          );
        })}
        <View style={[s.meDot, { top: 160, left: 160 }]}>
          <Animated.View style={[s.mePulse, { transform: [{ scale: pulse }] }]} />
          <View style={s.meInner} />
        </View>

        {/* Top bar */}
        <View style={[s.topBar, { top: insets.top + 8 }]}>
          <TouchableOpacity
            testID="notifications-btn"
            onPress={() => router.push("/notifications")}
            style={s.iconBtn}
          >
            <Ionicons name="notifications-outline" size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            testID="go-online-btn"
            onPress={toggleOnline}
            style={[s.onlineBtn, { backgroundColor: online ? colors.lime : colors.surfaceElevated, borderColor: online ? colors.lime : colors.border }]}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: online ? colors.bg : colors.textDim }} />
              <T weight="bold" size={14} color={online ? colors.bg : colors.text}>
                {online ? "ONLINE" : "OFFLINE"}
              </T>
            </View>
          </TouchableOpacity>
          <TouchableOpacity testID="sos-btn" onPress={() => router.push("/support")} style={[s.iconBtn, { backgroundColor: colors.surge }]}>
            <T weight="bold" size={11} color={colors.text}>SOS</T>
          </TouchableOpacity>
        </View>
      </View>

      {/* Bottom sheet */}
      <View style={[s.sheet, { paddingBottom: 8 }]} testID="offers-sheet">
        <View style={s.handle} />

        {activeTask && (
          <TouchableOpacity
            testID="resume-active-task"
            onPress={() => router.push({ pathname: "/task/[id]", params: { id: activeTask.id } })}
            style={s.activeBanner}
          >
            <Row>
              <Ionicons name="play-circle" size={22} color={colors.bg} />
              <View style={{ flex: 1 }}>
                <T weight="bold" size={13} color={colors.bg}>TASK IN PROGRESS</T>
                <T size={12} color={colors.bg}>{activeTask.venue_name} — tap to resume</T>
              </View>
              <Ionicons name="chevron-forward" size={22} color={colors.bg} />
            </Row>
          </TouchableOpacity>
        )}

        <Row style={{ paddingHorizontal: spacing.md, paddingTop: spacing.md, justifyContent: "space-between" }}>
          <View>
            <T size={11} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.5 }}>
              {online ? "LIVE OFFERS" : "GO ONLINE TO SEE OFFERS"}
            </T>
            <T size={26} weight="display" style={{ marginTop: 2 }}>{offers.length} nearby</T>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <T size={11} color={colors.textDim}>TODAY</T>
            <T size={24} weight="display" color={colors.lime}>
              ${(worker?.wallet_available ?? 0).toFixed(2)}
            </T>
          </View>
        </Row>

        <FlatList
          data={online ? offers : []}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.lime} />}
          ListEmptyComponent={
            <View style={{ alignItems: "center", paddingVertical: spacing.xl }}>
              <Ionicons name="radio-outline" size={48} color={colors.textMuted} />
              <T color={colors.textDim} style={{ marginTop: 12, textAlign: "center" }}>
                {online ? "No offers right now. Stay sharp, they come in waves." : "Flip ONLINE above to start receiving queue-standing jobs."}
              </T>
            </View>
          }
          renderItem={({ item }) => <OfferCard offer={item} onPress={() => setSelectedOffer(item)} />}
        />
      </View>

      {/* Offer modal */}
      <Modal visible={!!selectedOffer} transparent animationType="fade">
        {selectedOffer && (
          <View style={s.modalBg}>
            <View style={s.modal} testID="offer-modal">
              <Row style={{ justifyContent: "space-between" }}>
                <Pill label={`${selectedOffer.surge_multiplier}x ${selectedOffer.surge_reason}`} bg={selectedOffer.surge_multiplier >= 2 ? colors.surge : colors.warning} color={colors.bg} />
                <View style={s.countdownRing}>
                  <T size={22} weight="display" color={colors.lime}>{countdown}</T>
                </View>
              </Row>
              <T size={48} weight="display" color={colors.lime} style={{ marginTop: spacing.md }}>
                ${selectedOffer.payout.toFixed(2)}
              </T>
              <T color={colors.textDim}>
                Base ${selectedOffer.base_payout.toFixed(2)} × {selectedOffer.surge_multiplier} surge
              </T>
              <View style={{ marginTop: spacing.lg }}>
                <Row>
                  <Ionicons name="location" size={18} color={colors.lime} />
                  <T size={15} weight="bold">{selectedOffer.venue_name}</T>
                </Row>
                <Row style={{ marginTop: 6 }}>
                  <Ionicons name="navigate" size={16} color={colors.textDim} />
                  <T color={colors.textDim} size={13}>{selectedOffer.distance_km} km away · ~{selectedOffer.est_duration_min} min</T>
                </Row>
                <Row style={{ marginTop: 6 }}>
                  <Ionicons name="pricetag" size={16} color={colors.textDim} />
                  <T color={colors.textDim} size={13}>{selectedOffer.category} · customer: {selectedOffer.customer_name}</T>
                </Row>
              </View>
              <Row style={{ marginTop: spacing.lg }} gap={12}>
                <Btn title="PASS" onPress={rejectOffer} variant="ghost" style={{ flex: 1 }} testID="reject-offer-btn" disabled={accepting} />
                <Btn title={accepting ? "Accepting..." : "ACCEPT"} onPress={acceptOffer} variant="primary" style={{ flex: 2 }} testID="accept-offer-btn" loading={accepting} disabled={accepting} />
              </Row>
            </View>
          </View>
        )}
      </Modal>
    </View>
  );
}

function OfferCard({ offer, onPress }: { offer: any; onPress: () => void }) {
  const surgeColor = offer.surge_multiplier >= 2 ? colors.surge : offer.surge_multiplier >= 1.5 ? colors.warning : colors.lime;
  return (
    <TouchableOpacity onPress={onPress} testID={`offer-${offer.id}`}>
      <Card style={{ marginBottom: spacing.sm }}>
        <Row style={{ justifyContent: "space-between" }}>
          <View style={{ flex: 1 }}>
            <Row>
              <Pill label={`${offer.surge_multiplier}x`} bg={surgeColor} color={colors.bg} />
              <T size={13} color={colors.textDim}>{offer.category}</T>
            </Row>
            <T size={16} weight="bold" style={{ marginTop: 6 }}>{offer.venue_name}</T>
            <T size={12} color={colors.textDim}>{offer.distance_km} km · ~{offer.est_duration_min} min</T>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <T size={28} weight="display" color={colors.lime}>${offer.payout.toFixed(2)}</T>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </View>
        </Row>
      </Card>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  mapWrap: { height: "42%", backgroundColor: "#0a0a0a", overflow: "hidden" },
  mapImg: { ...StyleSheet.absoluteFillObject, opacity: 0.5 },
  mapOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)" },
  heatDot: { position: "absolute" },
  meDot: { position: "absolute", width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  mePulse: { position: "absolute", width: 36, height: 36, borderRadius: 18, backgroundColor: colors.lime, opacity: 0.3 },
  meInner: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.lime, borderWidth: 2, borderColor: colors.bg },
  topBar: {
    position: "absolute",
    left: spacing.md,
    right: spacing.md,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
  onlineBtn: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  sheet: {
    flex: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginTop: -24,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomWidth: 0,
  },
  handle: { width: 48, height: 4, backgroundColor: colors.border, borderRadius: 4, alignSelf: "center", marginTop: 8 },
  activeBanner: {
    margin: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.lime,
    borderRadius: radii.card,
  },
  modalBg: { flex: 1, backgroundColor: "rgba(0,0,0,0.8)", justifyContent: "center", padding: spacing.md },
  modal: {
    backgroundColor: colors.bg,
    borderRadius: radii.card,
    padding: spacing.lg,
    borderWidth: 2,
    borderColor: colors.lime,
  },
  countdownRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3,
    borderColor: colors.lime,
    alignItems: "center",
    justifyContent: "center",
  },
});
