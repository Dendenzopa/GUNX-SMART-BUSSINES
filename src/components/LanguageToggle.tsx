import React from "react";
import { Pressable, Text, View, Vibration, StyleSheet } from "react-native";
import { useInterfaceLanguage, type InterfaceLanguage } from "../services/interfaceLanguage";

type Props = {
  darkMode?: boolean;
  disabled?: boolean;
  onLanguageChange?: (language: InterfaceLanguage) => void;
};

export default function LanguageToggle({ darkMode = true, disabled = false, onLanguageChange }: Props) {
  const { language, setLanguage, languageReady } = useInterfaceLanguage();

  const choose = (next: InterfaceLanguage) => {
    if (disabled || next === language) return;
    Vibration.vibrate(8);
    void setLanguage(next).catch(() => undefined);
    onLanguageChange?.(next);
  };

  if (!languageReady) return <View style={{ width: 92, height: 38 }} />;

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={language === "sw" ? "Chagua lugha: Kiswahili au English" : "Choose language: Swahili or English"}
      style={[styles.track, darkMode ? styles.trackDark : styles.trackLight, disabled && styles.disabled]}
    >
      {(["sw", "en"] as const).map(option => {
        const active = language === option;
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked: active, disabled }}
            accessibilityLabel={option === "sw" ? "Kiswahili" : "English"}
            disabled={disabled}
            onPress={() => choose(option)}
            style={[styles.segment, active && (darkMode ? styles.activeDark : styles.activeLight)]}
          >
            <Text style={[styles.label, darkMode ? styles.labelDark : styles.labelLight, active && (darkMode ? styles.activeLabelDark : styles.activeLabelLight)]}>
              {option.toUpperCase()}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", alignItems: "center", padding: 3, borderRadius: 24, borderWidth: 1, gap: 2 },
  trackDark: { backgroundColor: "#0A192F", borderColor: "#31506B" },
  trackLight: { backgroundColor: "#EEF2F7", borderColor: "#CBD5E1" },
  segment: { minWidth: 42, minHeight: 32, paddingHorizontal: 10, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  activeDark: { backgroundColor: "#059669", borderWidth: 1, borderColor: "#10B981" },
  activeLight: { backgroundColor: "#DDF7ED", borderWidth: 1, borderColor: "#059669" },
  label: { fontSize: 11, fontWeight: "900", letterSpacing: 0.7 },
  labelDark: { color: "#C8D5E2" },
  labelLight: { color: "#475569" },
  activeLabelDark: { color: "#FFFFFF" },
  activeLabelLight: { color: "#065F46" },
  disabled: { opacity: 0.55 },
});
