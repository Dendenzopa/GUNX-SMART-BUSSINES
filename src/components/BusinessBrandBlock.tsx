import React from "react";
import { Image, StyleSheet, View } from "react-native";
import LocalizedText from "./LocalizedText";
import { GUNX_OFFICIAL_LOGO } from "../branding";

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
          <Image
            source={GUNX_OFFICIAL_LOGO}
            resizeMode="contain"
            style={styles.officialLogo}
            accessibilityLabel="GUNX SMART BUSINESS official G logo"
          />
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
  container: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  logoFrame: { width: 104, height: 76, flexShrink: 0, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF", borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0", overflow: "hidden" },
  logo: { width: "100%", height: "100%" },
  officialLogo: { width: "100%", height: "100%", backgroundColor: "#FFFFFF" },
  copy: { flex: 1, minWidth: 0, justifyContent: "center", gap: 4 },
  name: { color: "#0B1F4A", fontSize: 18, fontWeight: "900", letterSpacing: -0.2 },
  nameDark: { color: "#F4F7FA" },
  statusRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  statusPill: { backgroundColor: "#EAF7F1", borderColor: "#B7E4CE", borderWidth: 1, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3 },
  statusText: { color: "#166B50", fontSize: 9, fontWeight: "900" },
  connection: { color: "#166534", fontSize: 10, fontWeight: "900" },
  connectionDark: { color: "#86EFAC" },
});
