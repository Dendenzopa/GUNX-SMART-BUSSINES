import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { BorderRadius, Colors, Shadows, Spacing, Typography } from "../theme";

type Props = {
  title: string;
  amount: string;
  changeLabel?: string;
  footnote?: string;
  trend?: "positive" | "negative" | "neutral";
  accessibilityLabel?: string;
};

/** Reusable high-contrast balance/sales summary for owner and finance screens. */
export default function BalanceSummaryCard({
  title, amount, changeLabel, footnote, trend = "neutral", accessibilityLabel,
}: Props) {
  const badgeStyle = trend === "positive" ? styles.positive : trend === "negative" ? styles.negative : styles.neutral;
  const badgeTextStyle = trend === "positive" ? styles.positiveText : trend === "negative" ? styles.negativeText : styles.neutralText;

  return (
    <LinearGradient
      colors={[Colors.darkAccent, Colors.darkAccentEnd]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.card}
      accessibilityRole="summary"
      accessibilityLabel={accessibilityLabel ?? title + ": " + amount}
    >
      <View style={styles.topRow}>
        <Text style={styles.title}>{title}</Text>
        {!!changeLabel && <View style={[styles.badge, badgeStyle]}><Text style={[styles.badgeText, badgeTextStyle]}>{changeLabel}</Text></View>}
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={styles.amount}>{amount}</Text>
      {!!footnote && <Text style={styles.footnote}>{footnote}</Text>}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: BorderRadius.xl, padding: Spacing.lg, marginBottom: Spacing.md, minHeight: 136, justifyContent: "center", ...Shadows.card },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.sm },
  title: { ...Typography.body, color: "#E8F2EE", fontWeight: "700", flexShrink: 1 },
  amount: { ...Typography.amount, color: Colors.white, marginTop: Spacing.sm },
  footnote: { ...Typography.secondary, color: "#D4E2DE", marginTop: Spacing.xs },
  badge: { borderRadius: BorderRadius.pill, paddingHorizontal: Spacing.sm, paddingVertical: 5, maxWidth: "58%" },
  badgeText: { fontSize: 10, lineHeight: 14, fontWeight: "800" },
  positive: { backgroundColor: Colors.positiveBackground },
  positiveText: { color: Colors.positiveText },
  negative: { backgroundColor: Colors.negativeBackground },
  negativeText: { color: Colors.negativeText },
  neutral: { backgroundColor: "#EAF0EE" },
  neutralText: { color: Colors.textSecondary },
});
