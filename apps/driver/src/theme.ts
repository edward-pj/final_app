import { Platform } from "react-native";

// QStander design tokens — Uber Driver-inspired dark theme
export const colors = {
  bg: "#000000",
  surface: "#121212",
  surfaceElevated: "#1E1E1E",
  border: "#2A2A2A",
  lime: "#CCFF00",
  limeDim: "#9FCC00",
  surge: "#FF3B30",
  warning: "#FFB020",
  success: "#34C759",
  text: "#FFFFFF",
  textDim: "#A0A0A0",
  textMuted: "#6B6B6B",
};

// Use system fonts with a condensed display fallback. On native, bold system font
// plus letter spacing gives the gritty dashboard feel without remote font downloads.
export const fonts = {
  display: Platform.select({ ios: "Impact", android: "sans-serif-condensed", default: "Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif-condensed" })!,
  displayReg: Platform.select({ ios: "Helvetica Neue", android: "sans-serif-medium", default: "sans-serif" })!,
  body: Platform.select({ ios: "Helvetica Neue", android: "sans-serif", default: "system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif" })!,
  bodyMed: Platform.select({ ios: "Helvetica Neue", android: "sans-serif-medium", default: "system-ui, sans-serif" })!,
  bodyBold: Platform.select({ ios: "Helvetica Neue", android: "sans-serif", default: "system-ui, sans-serif" })!,
};

export const radii = { button: 24, card: 12, pill: 999, tag: 4 };

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 };

export const shadows = {
  card: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
};
