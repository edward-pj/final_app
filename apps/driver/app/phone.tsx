import { useState } from "react";
import { View, TextInput, StyleSheet, KeyboardAvoidingView, Platform, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { T, Btn } from "../src/components";
import { colors, spacing, radii, fonts } from "../src/theme";
import { auth } from "../src/api";

export default function PhoneScreen() {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);

  const send = async () => {
    if (phone.length < 7) {
      Alert.alert("Invalid", "Please enter a valid phone number");
      return;
    }
    setLoading(true);
    try {
      await auth.requestOtp(phone);
      router.push({ pathname: "/otp", params: { phone } });
    } catch (e: any) {
      Alert.alert("Error", e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={s.safe} testID="phone-screen">
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <View style={s.top}>
          <View style={s.logoBox}>
            <Ionicons name="people" size={36} color={colors.bg} />
          </View>
          <T size={44} weight="display" color={colors.text}>QSTANDER</T>
          <T size={14} color={colors.textDim} style={{ marginTop: 6 }}>
            Earn by standing in queues.
          </T>
        </View>

        <View style={s.form}>
          <T size={12} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.5, marginBottom: spacing.sm }}>
            PHONE NUMBER
          </T>
          <TextInput
            testID="phone-input"
            placeholder="+1 555 000 0000"
            placeholderTextColor={colors.textMuted}
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
            style={s.input}
          />
          <T size={12} color={colors.textMuted} style={{ marginTop: spacing.sm }}>
            We&apos;ll text you a 6-digit code. Use <T color={colors.lime} weight="bold">123456</T> in dev mode.
          </T>

          <Btn testID="send-otp-btn" title="Send code" onPress={send} loading={loading} full style={{ marginTop: spacing.lg }} />
        </View>

        <T size={11} color={colors.textMuted} style={s.footer}>
          By continuing you accept the QStander Terms & Privacy. Standers must pass KYC.
        </T>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.md },
  top: { marginTop: spacing.xxl, alignItems: "flex-start" },
  logoBox: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: colors.lime,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  form: { marginTop: spacing.xxl },
  input: {
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: radii.card,
    paddingHorizontal: spacing.md,
    paddingVertical: 16,
    fontSize: 18,
    fontFamily: fonts.bodyMed,
    borderWidth: 1,
    borderColor: colors.border,
  },
  footer: { position: "absolute", bottom: spacing.lg, left: spacing.md, right: spacing.md, textAlign: "center" },
});
