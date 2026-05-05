import { useState, useEffect } from "react";
import { View, StyleSheet, TouchableOpacity, Alert, Platform, TextInput } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions, BarcodeScanningResult } from "expo-camera";
import { T, Btn, Card, Row } from "../../src/components";
import { colors, spacing, radii, fonts } from "../../src/theme";
import { task as taskApi } from "../../src/api";

export default function Handoff() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [perm, requestPerm] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [taskData, setTaskData] = useState<any>(null);

  useEffect(() => {
    (async () => {
      try {
        const t = await taskApi.get(id as string);
        setTaskData(t);
      } catch {}
    })();
  }, [id]);

  const complete = async (code: string) => {
    if (busy) return;
    setBusy(true);
    setScanned(true);
    try {
      const r = await taskApi.handoff(id as string, code);
      Alert.alert("Complete", `Earned $${r.earning.net_amount.toFixed(2)}. Added to wallet.`, [
        { text: "OK", onPress: () => router.replace("/dashboard") },
      ]);
    } catch (e: any) {
      Alert.alert("Invalid QR", e.message);
      setScanned(false);
    } finally {
      setBusy(false);
    }
  };

  const onScan = (r: BarcodeScanningResult) => {
    if (scanned) return;
    complete(r.data);
  };

  if (!perm) return <SafeAreaView style={s.safe} />;

  const canScan = perm.granted && Platform.OS !== "web";

  return (
    <View style={s.root} testID="handoff-screen">
      {canScan ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={scanned ? undefined : onScan}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "#0a0a0a" }]} />
      )}

      {/* Scanner frame */}
      <View pointerEvents="none" style={s.frame}>
        <View style={[s.corner, s.cTL]} />
        <View style={[s.corner, s.cTR]} />
        <View style={[s.corner, s.cBL]} />
        <View style={[s.corner, s.cBR]} />
      </View>

      <SafeAreaView style={s.overlay} pointerEvents="box-none">
        <View style={s.top}>
          <TouchableOpacity onPress={() => router.back()} style={s.closeBtn}>
            <Ionicons name="close" size={24} color={colors.text} />
          </TouchableOpacity>
          <T weight="bold" size={14}>SCAN CUSTOMER QR</T>
          <View style={{ width: 40 }} />
        </View>

        <View style={{ padding: spacing.md }}>
          <Card style={{ backgroundColor: "rgba(0,0,0,0.85)", borderColor: colors.lime }}>
            <T size={11} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.5 }}>PAYOUT ON SCAN</T>
            <T size={36} weight="display" color={colors.lime}>${(taskData?.payout ?? 0).toFixed(2)}</T>
            <T size={12} color={colors.textDim}>
              Customer shows a dynamic QR (expires in 3 min). Align inside the frame.
            </T>

            {!canScan && (
              <View style={{ marginTop: spacing.md }}>
                {!perm.granted && Platform.OS !== "web" && (
                  <Btn title="Grant camera" onPress={requestPerm} full />
                )}
                <T size={12} color={colors.textDim} style={{ marginTop: spacing.sm }}>
                  {Platform.OS === "web" ? "Enter the QR code manually to test:" : ""}
                </T>
                <TextInput
                  testID="handoff-manual-input"
                  value={manualCode}
                  onChangeText={setManualCode}
                  placeholder={taskData?.qr_secret ? `Hint: ${taskData.qr_secret.slice(0, 4)}...` : "Paste QR payload"}
                  placeholderTextColor={colors.textMuted}
                  style={s.input}
                />
                <Btn
                  testID="handoff-submit-btn"
                  title="Submit code"
                  onPress={() => complete(manualCode)}
                  loading={busy}
                  full
                  style={{ marginTop: spacing.sm }}
                />
                {taskData?.qr_secret && (
                  <Btn
                    testID="handoff-use-demo-btn"
                    title="Use demo QR"
                    variant="ghost"
                    onPress={() => complete(taskData.qr_secret)}
                    loading={busy}
                    full
                    style={{ marginTop: spacing.sm }}
                  />
                )}
              </View>
            )}
          </Card>
        </View>

        {/* No-show option */}
        <View style={{ padding: spacing.md }}>
          <Btn
            testID="no-show-btn"
            title="Customer no-show"
            variant="ghost"
            onPress={() =>
              router.push({ pathname: "/task/proof", params: { id, kind: "no_show" } })
            }
            full
          />
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1, backgroundColor: colors.bg },
  overlay: { flex: 1, justifyContent: "space-between" },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: spacing.md },
  closeBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  frame: { position: "absolute", top: "30%", left: "15%", right: "15%", aspectRatio: 1 },
  corner: { position: "absolute", width: 36, height: 36, borderColor: colors.lime, borderWidth: 3 },
  cTL: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0 },
  cTR: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0 },
  cBL: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0 },
  cBR: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0 },
  input: {
    marginTop: spacing.sm,
    backgroundColor: colors.surfaceElevated,
    color: colors.text,
    borderRadius: radii.tag,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontFamily: fonts.body,
    fontSize: 14,
  },
});
