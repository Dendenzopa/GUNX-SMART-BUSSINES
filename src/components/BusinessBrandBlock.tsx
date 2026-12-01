import React from "react";
import { Image, StyleSheet, View } from "react-native";
import LocalizedText from "./LocalizedText";

const Text = LocalizedText;

type Props = {
  name: string;
  logoUrl: string | null;
  darkMode: boolean;
  statusLabel?: string;
  connectionLabel?: string;
};

/** Shared business identity block used by the owner and operational screens. */
export default function BusinessBrandBlock({
  name,
  logoUrl,
  darkMode,
  statusLabel,
  connectionLabel,
}: Props) {
  return (
    <View style={styles.container}>
      <View style={styles.logoFrame}>
        {logoUrl ? (
          <Image source={{ uri: logoUrl }} resizeMode="contain" style={styles.logo} accessibilityLabel="Nembo ya biashara" />
        ) : (
          <View style={styles.placeholder}>
            <View style={styles.mark}><Text style={styles.markText}>G</Text></View>
            <Text style={styles.addLabel}>ADD YOUR LOGO</Text>
            <Text style={styles.hint}>Nembo ya biashara</Text>
          </View>
        )}
      </View>
      <View style={styles.copy}>
        <Text numberOfLines={2} style={[styles.name, darkMode && styles.nameDark]}>{name || "Biashara Yangu"}</Text>
        {(statusLabel || connectionLabel) && (
          <View style={styles.statusRow}>
            {statusLabel ? <View style={styles.statusPill}><Text style={styles.statusText}>{statusLabel}</Text></View> : null}
            {connectionLabel ? <Text style={[styles.connection, darkMode && styles.connectionDark]}>{connectionLabel}</Text> : null}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: "100%", minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  logoFrame: { width: 88, height: 76, flexShrink: 0, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF", borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0", overflow: "hidden" },
  logo: { width: "100%", height: "100%" },
  placeholder: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center", backgroundColor: "#F8FAFC", padding: 4, gap: 1 },
  mark: { width: 30, height: 30, borderRadius: 9, backgroundColor: "#E8F7F0", borderWidth: 1, borderColor: "#B7E4CE", alignItems: "center", justifyContent: "center" },
  markText: { color: "#116B4A", fontSize: 21, fontWeight: "900" },
  addLabel: { color: "#0B1F4A", fontSize: 8, fontWeight: "900", letterSpacing: 0.3, marginTop: 3, textAlign: "center" },
  hint: { color: "#475569", fontSize: 7, fontWeight: "600", marginTop: 2, textAlign: "center" },
  copy: { flex: 1, minWidth: 0, justifyContent: "center", gap: 4 },
  name: { color: "#0B1F4A", fontSize: 18, fontWeight: "900", letterSpacing: -0.2 },
  nameDark: { color: "#F4F7FA" },
  statusRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  statusPill: { backgroundColor: "#EAF7F1", borderColor: "#B7E4CE", borderWidth: 1, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3 },
  statusText: { color: "#166B50", fontSize: 9, fontWeight: "900" },
  connection: { color: "#166534", fontSize: 10, fontWeight: "900" },
  connectionDark: { color: "#86EFAC" },
});
