import { useEffect } from "react";
import { View, ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "../src/theme";
import { getToken, auth } from "../src/api";

export default function Splash() {
  const router = useRouter();

  useEffect(() => {
    (async () => {
      try {
        const t = await getToken();
        if (!t) {
          router.replace("/phone");
          return;
        }
        const me = await auth.me();
        if (me.kyc_status !== "approved") {
          router.replace("/kyc");
        } else {
          router.replace("/dashboard");
        }
      } catch {
        router.replace("/phone");
      }
    })();
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
      <ActivityIndicator size="large" color={colors.lime} />
    </View>
  );
}
