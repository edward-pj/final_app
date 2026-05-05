import React from "react";
import { Text, TouchableOpacity, View, StyleSheet, ActivityIndicator, TextProps, ViewStyle, TextStyle } from "react-native";
import { colors, fonts, radii, spacing } from "./theme";

export const T: React.FC<TextProps & { size?: number; weight?: "reg" | "med" | "bold" | "display"; color?: string; mono?: boolean }> = ({ style, size = 14, weight = "reg", color = colors.text, mono, children, ...rest }) => {
  const family = mono
    ? fonts.display
    : weight === "display"
    ? fonts.display
    : weight === "bold"
    ? fonts.bodyBold
    : weight === "med"
    ? fonts.bodyMed
    : fonts.body;
  return (
    <Text {...rest} style={[{ fontFamily: family, fontSize: size, color }, style]}>
      {children}
    </Text>
  );
};

export const Btn: React.FC<{
  title: string;
  onPress: () => void;
  variant?: "primary" | "ghost" | "danger" | "outline";
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
  style?: ViewStyle;
  full?: boolean;
}> = ({ title, onPress, variant = "primary", loading, disabled, testID, style, full }) => {
  const bg =
    variant === "primary" ? colors.lime : variant === "danger" ? colors.surge : variant === "outline" ? "transparent" : colors.surfaceElevated;
  const txt = variant === "primary" ? colors.bg : variant === "danger" ? colors.text : colors.text;
  const border = variant === "outline" ? colors.lime : variant === "ghost" ? colors.border : "transparent";
  return (
    <TouchableOpacity
      testID={testID}
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        {
          backgroundColor: bg,
          borderRadius: radii.button,
          paddingVertical: 14,
          paddingHorizontal: 24,
          alignItems: "center",
          justifyContent: "center",
          minHeight: 48,
          borderWidth: 1,
          borderColor: border,
          opacity: disabled ? 0.5 : 1,
          alignSelf: full ? "stretch" : "auto",
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={txt} /> : <T weight="bold" color={txt} size={15}>{title}</T>}
    </TouchableOpacity>
  );
};

export const Card: React.FC<{ children: React.ReactNode; style?: ViewStyle; testID?: string }> = ({ children, style, testID }) => (
  <View testID={testID} style={[{ backgroundColor: colors.surface, borderRadius: radii.card, padding: spacing.md, borderWidth: 1, borderColor: colors.border }, style]}>
    {children}
  </View>
);

export const Pill: React.FC<{ label: string; color?: string; bg?: string; testID?: string }> = ({ label, color = colors.text, bg = colors.surfaceElevated, testID }) => (
  <View testID={testID} style={{ backgroundColor: bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.pill }}>
    <T size={11} weight="bold" color={color}>{label}</T>
  </View>
);

export const Row: React.FC<{ children: React.ReactNode; style?: ViewStyle; gap?: number }> = ({ children, style, gap = spacing.sm }) => (
  <View style={[{ flexDirection: "row", alignItems: "center", gap }, style]}>{children}</View>
);

export const Divider = () => <View style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing.md }} />;
