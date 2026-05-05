import { useState, useRef, useEffect } from "react";
import { View, TextInput, StyleSheet, KeyboardAvoidingView, Platform, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { T, Btn } from "../src/components";
import { colors, spacing, radii } from "../src/theme";
import { auth, saveToken } from "../src/api";

export default function OtpScreen() {
  const router = useRouter();
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const ref = useRef<TextInput>(null);

  useEffect(() => {
    setTimeout(() => ref.current?.focus(), 200);
  }, []);

  const verify = async (c?: string) => {
    if (loading) return;
    const val = (c ?? code).trim();
    if (val.length !== 6) return;
    setLoading(true);
    try {
      const { token, user } = await auth.verifyOtp(phone as string, val);
      if (!token) throw new Error("Server returned no token");
      await saveToken(token);
      const kycStatus = user?.profile_worker?.kyc_status;
      if (kycStatus === "approved") router.replace("/(tabs)/dashboard");
      else router.replace("/kyc");
    } catch (e: any) {
      Alert.alert("Couldn't verify code", e?.message ?? "Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const digits = code.padEnd(6, " ").split("");

  return (
    <SafeAreaView style={s.safe} testID="otp-screen">
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <T size={32} weight="display" style={{ marginTop: spacing.xxl }}>Enter code</T>
        <T size={14} color={colors.textDim} style={{ marginTop: spacing.sm }}>
          Sent to {phone}. Try <T color={colors.lime} weight="bold">123456</T>.
        </T>

        <View style={s.boxes}>
          {digits.map((d, i) => (
            <View key={i} style={[s.box, code.length === i && s.boxActive]}>
              <T size={28} weight="display">{d.trim()}</T>
            </View>
          ))}
        </View>

        <TextInput
          ref={ref}
          testID="otp-input"
          value={code}
          onChangeText={(v) => {
            const n = v.replace(/\D/g, "").slice(0, 6);
            setCode(n);
            if (n.length === 6) verify(n);
          }}
          keyboardType="number-pad"
          maxLength={6}
          style={s.hidden}
        />

        <Btn testID="verify-otp-btn" title={loading ? "Verifying..." : "Verify"} onPress={() => verify()} loading={loading} full style={{ marginTop: spacing.xl }} />
        <Btn title="Change number" onPress={() => router.back()} variant="ghost" full style={{ marginTop: spacing.sm }} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.md },
  boxes: { flexDirection: "row", gap: 8, marginTop: spacing.xl, justifyContent: "space-between" },
  box: {
    flex: 1,
    aspectRatio: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.card,
    alignItems: "center",
    justifyContent: "center",
  },
  boxActive: { borderColor: colors.lime },
  hidden: { position: "absolute", opacity: 0, height: 1, width: 1 },
});
