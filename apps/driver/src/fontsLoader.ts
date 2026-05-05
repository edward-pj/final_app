// Font loading for Oswald (display) + Manrope (body)
import * as Font from "expo-font";

const FONTS = {
  Oswald_400Regular: "https://fonts.gstatic.com/s/oswald/v53/TK3_WkUHHAIjg75cFRf3bXL8LICs1_FvsUhiYw.ttf",
  Oswald_700Bold: "https://fonts.gstatic.com/s/oswald/v53/TK3_WkUHHAIjg75cFRf3bXL8LICs1xZosUhiYw.ttf",
  Manrope_400Regular: "https://fonts.gstatic.com/s/manrope/v19/xn7gYHE41ni1AdIRggexSg.ttf",
  Manrope_500Medium: "https://fonts.gstatic.com/s/manrope/v19/xn7gYHE41ni1AdIRggOxSg.ttf",
  Manrope_700Bold: "https://fonts.gstatic.com/s/manrope/v19/xn7gYHE41ni1AdIRggqxSg.ttf",
};

export async function loadFonts() {
  try {
    await Font.loadAsync(FONTS as any);
  } catch (e) {
    console.warn("Font load failed, falling back to system", e);
  }
}
