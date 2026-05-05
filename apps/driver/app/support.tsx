import { useState, useCallback } from "react";
import { View, StyleSheet, ScrollView, TextInput, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { T, Btn, Card, Pill, Row, Divider } from "../src/components";
import { colors, spacing, radii, fonts } from "../src/theme";
import { support } from "../src/api";

export default function Support() {
  const router = useRouter();
  const params = useLocalSearchParams<{ related?: string; subject?: string }>();
  const [subject, setSubject] = useState<string>((params.subject as string) || "");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [disputes, setDisputes] = useState<any[]>([]);

  const load = useCallback(async () => {
    try {
      const r = await support.disputes();
      setDisputes(r.items || []);
    } catch {}
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const submit = async () => {
    if (subject.length < 3 || description.length < 5) {
      Alert.alert("Missing info", "Subject and description required.");
      return;
    }
    setSubmitting(true);
    try {
      await support.createDispute(subject, description, params.related as string | undefined);
      Alert.alert("Filed", "Our team will review within 24 hours.");
      setSubject("");
      setDescription("");
      load();
    } catch (e: any) {
      Alert.alert("Error", e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const sos = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      let lat = 37.7749, lon = -122.4194;
      if (status === "granted") {
        const loc = await Location.getCurrentPositionAsync({});
        lat = loc.coords.latitude; lon = loc.coords.longitude;
      }
      await support.sos(lat, lon);
      Alert.alert("SOS sent", "Our team is contacting you now. Stay safe.");
    } catch (e: any) {
      Alert.alert("Error", e.message);
    }
  };

  return (
    <SafeAreaView style={s.safe} testID="support-screen">
      <Row style={{ padding: spacing.md, justifyContent: "space-between" }}>
        <Btn title="← Back" variant="ghost" onPress={() => router.back()} style={{ paddingHorizontal: 14, paddingVertical: 8 }} />
        <T size={20} weight="display">Support</T>
        <View style={{ width: 60 }} />
      </Row>

      <ScrollView contentContainerStyle={{ padding: spacing.md, paddingBottom: 100 }}>
        {/* SOS */}
        <Card style={{ borderColor: colors.surge, borderWidth: 2, backgroundColor: "#1a0505" }}>
          <Row>
            <Ionicons name="alert-circle" size={24} color={colors.surge} />
            <T weight="bold" color={colors.surge}>Emergency SOS</T>
          </Row>
          <T size={13} color={colors.textDim} style={{ marginTop: 6 }}>
            If you feel unsafe, trigger SOS. Your location is sent to our safety team immediately.
          </T>
          <Btn testID="sos-trigger-btn" title="Trigger SOS now" onPress={sos} variant="danger" full style={{ marginTop: spacing.sm }} />
        </Card>

        {/* New dispute */}
        <Card style={{ marginTop: spacing.md }}>
          <T size={11} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.5 }}>FILE A DISPUTE</T>
          {params.related && (
            <Pill label={`Related: ${(params.related as string).slice(0, 8)}`} bg={colors.surfaceElevated} color={colors.lime} />
          )}
          <TextInput
            testID="dispute-subject-input"
            value={subject}
            onChangeText={setSubject}
            placeholder="Subject (e.g. Wrongful penalty)"
            placeholderTextColor={colors.textMuted}
            style={s.input}
          />
          <TextInput
            testID="dispute-description-input"
            value={description}
            onChangeText={setDescription}
            placeholder="Describe what happened. Photos & audit log are attached automatically."
            placeholderTextColor={colors.textMuted}
            multiline
            numberOfLines={5}
            style={[s.input, { height: 120, textAlignVertical: "top" }]}
          />
          <Btn testID="dispute-submit-btn" title="Submit dispute" onPress={submit} loading={submitting} full style={{ marginTop: spacing.sm }} />
        </Card>

        {/* My disputes */}
        <T size={11} weight="bold" color={colors.textDim} style={{ letterSpacing: 1.5, marginTop: spacing.lg, marginBottom: spacing.sm }}>
          MY DISPUTES
        </T>
        {disputes.length === 0 && <T color={colors.textDim}>No open disputes.</T>}
        {disputes.map((d) => (
          <Card key={d.id} style={{ marginBottom: spacing.sm }}>
            <Row style={{ justifyContent: "space-between" }}>
              <T weight="bold">{d.subject}</T>
              <Pill label={d.status.toUpperCase()} bg={d.status === "open" ? colors.warning : colors.success} color={colors.bg} />
            </Row>
            <T size={12} color={colors.textDim} style={{ marginTop: 4 }}>{d.description}</T>
            <T size={11} color={colors.textMuted} style={{ marginTop: 4 }}>{d.created_at?.slice(0, 16).replace("T", " ")}</T>
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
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
