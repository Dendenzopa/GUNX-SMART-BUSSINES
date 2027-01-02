import { Platform, type TextStyle, type ViewStyle } from "react-native";

/** Central GUNX SMART BUSINESS design tokens. Keep screens aligned to this palette. */
export const Colors = {
  primary: "#35B368",
  primaryPressed: "#2D9D5B",
  primarySoft: "#E6F7ED",
  darkAccent: "#102C42",
  darkAccentEnd: "#1C4B58",
  background: "#F5F7F6",
  mint: "#EAF7EF",
  surface: "#FFFFFF",
  positiveBackground: "#E6F7ED",
  positiveText: "#1E8E4E",
  negativeBackground: "#FDECEC",
  negativeText: "#D9383A",
  textPrimary: "#102C42",
  textSecondary: "#5C6B73",
  border: "#E3E8E6",
  mutedSurface: "#F0F4F2",
  white: "#FFFFFF",
  overlay: "rgba(16, 44, 66, 0.56)",
} as const;

export const Spacing = {
  xxs: 4, xs: 8, sm: 12, md: 16, lg: 20, xl: 24, xxl: 32, xxxl: 40,
} as const;

export const BorderRadius = {
  sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, pill: 999,
} as const;

export const Typography: Record<string, TextStyle> = {
  screenTitle: { fontSize: 24, lineHeight: 30, fontWeight: "800", color: Colors.textPrimary },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: "700", color: Colors.textPrimary },
  body: { fontSize: 14, lineHeight: 20, fontWeight: "400", color: Colors.textPrimary },
  secondary: { fontSize: 12, lineHeight: 18, fontWeight: "500", color: Colors.textSecondary },
  amount: { fontSize: 30, lineHeight: 36, fontWeight: "800", color: Colors.textPrimary, fontVariant: ["tabular-nums"] },
};

export const Shadows: Record<string, ViewStyle> = {
  card: Platform.select({
    ios: { shadowColor: Colors.darkAccent, shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
    android: { elevation: 2 },
    default: {},
  }) ?? {},
  floating: Platform.select({
    ios: { shadowColor: Colors.darkAccent, shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 7 } },
    android: { elevation: 5 },
    default: {},
  }) ?? {},
};

export const Layout = {
  contentMaxWidth: 1120,
  tabletBreakpoint: 768,
  horizontalGutter: 16,
} as const;

export const AppTheme = {
  colors: Colors,
  spacing: Spacing,
  borderRadius: BorderRadius,
  typography: Typography,
  shadows: Shadows,
  layout: Layout,
} as const;

export default AppTheme;
