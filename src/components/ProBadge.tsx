import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useInterfaceLanguage } from "../services/interfaceLanguage";

export type ProBadgeVariant = "headerPill" | "inlineTag" | "lockedFeature";
type Props = {
  plan?: "PRO" | "VIP";
  variant?: ProBadgeVariant;
  expiresAt?: string | Date | null;
  darkMode?: boolean;
  title?: string;
  onPress?: () => void;
};

export default function ProBadge({
  plan = "PRO",
  variant = "inlineTag",
  expiresAt,
  darkMode = true,
  title,
  onPress,
}: Props) {
  const { language } = useInterfaceLanguage();
  const locale = language === "sw" ? "sw-TZ" : "en-TZ";
  const expiryDate = expiresAt ? (expiresAt instanceof Date ? expiresAt : new Date(expiresAt)) : null;
  const expiry = expiryDate && !Number.isNaN(expiryDate.getTime())
    ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(expiryDate)
    : null;
  const planLabel = plan;
  const lockedTitle = title ?? (language === "sw" ? "Kipengele cha PRO" : "PRO feature");
  const accessibilityLabel = variant === "lockedFeature"
    ? lockedTitle + (language === "sw" ? " kimefungwa" : " locked")
    : expiry
      ? planLabel + (language === "sw" ? " inaisha " : " expires ") + expiry
      : planLabel + (language === "sw" ? " maelezo ya mpango" : " plan details");

  const content = variant === "lockedFeature"
    ? <><Text style={styles.lock}>♛</Text><Text style={[styles.lockedText, darkMode ? styles.textDark : styles.textLight]}>{lockedTitle}</Text><Text style={styles.lockIcon}>🔒</Text></>
    : <><Text style={styles.crown}>♛</Text><Text style={[styles.plan, !darkMode && styles.planLight]}>{planLabel}</Text>{variant === "headerPill" && expiry ? <Text style={[styles.expiry, !darkMode && styles.expiryLight]}>· {expiry}</Text> : null}</>;

  if (variant === "headerPill" && onPress) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={[styles.header, darkMode ? styles.headerDark : styles.headerLight]}>
        {content}
      </Pressable>
    );
  }

  return (
    <View accessibilityRole="text" accessibilityLabel={accessibilityLabel} style={[
      variant === "headerPill" ? styles.header : variant === "inlineTag" ? styles.inline : styles.locked,
      darkMode ? styles.headerDark : styles.headerLight,
    ]}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 34, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 18, borderWidth: 1 },
  inline: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, borderWidth: 1 },
  locked: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 38, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  headerDark: { backgroundColor: "#332B17", borderColor: "#D4AF37" },
  headerLight: { backgroundColor: "#FFF8E1", borderColor: "#C49A25" },
  crown: { color: "#D4AF37", fontSize: 16, fontWeight: "900" },
  lock: { color: "#D4AF37", fontSize: 17, fontWeight: "900" },
  plan: { color: "#D4AF37", fontSize: 11, fontWeight: "900", letterSpacing: 0.8 },
  planLight: { color: "#8A6A10" },
  expiry: { color: "#E7D8A5", fontSize: 10, fontWeight: "700" },
  expiryLight: { color: "#725A16" },
  textDark: { color: "#F1F5F9" },
  textLight: { color: "#334155" },
  lockedText: { flex: 1, fontSize: 12, fontWeight: "800" },
  lockIcon: { fontSize: 13 },
});
