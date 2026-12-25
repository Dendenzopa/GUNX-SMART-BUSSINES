import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { GUNX_OFFICIAL_LOGO } from "./src/branding";
import { supabase, supabaseConfigured } from "./src/lib/supabase";

type LoginTab = "owner" | "register" | "staff";

const COLORS = {
  navy: "#0B1628",
  panel: "#0E2238",
  input: "#101F36",
  border: "#1E3A5F",
  blue: "#007BFF",
  emerald: "#00D68F",
  gold: "#D9B45B",
  white: "#FFFFFF",
  muted: "#A8B6C9",
};

function GradientSurface({ children, style }: React.PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const stops = Array.from({ length: 28 }, (_, index) => {
    const t = index / 27;
    const start = [0, 123, 255];
    const end = [0, 214, 143];
    const color = start.map((value, channel) =>
      Math.round(value + (end[channel] - value) * t),
    );
    return `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
  });

  return (
    <View style={[styles.gradient, style]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={styles.gradientRow}>
          {stops.map((color, index) => (
            <View key={index} style={{ flex: 1, backgroundColor: color }} />
          ))}
        </View>
      </View>
      {children}
    </View>
  );
}

export default function App() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [activeTab, setActiveTab] = useState<LoginTab>("owner");
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { height, width } = useWindowDimensions();
  const compact = height < 760 || width > height;

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  async function submitCredentials() {
    Keyboard.dismiss();
    if (!supabase) {
      setMessage("Huduma ya kuingia haijaunganishwa na Supabase.");
      return;
    }
    if (!email.trim() || !password) {
      setMessage("Jaza barua pepe na nenosiri.");
      return;
    }
    setBusy(true);
    setMessage("");
    const result = activeTab === "register"
      ? await supabase.auth.signUp({ email: email.trim(), password })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (result.error) {
      setMessage(activeTab === "register"
        ? "Usajili haujakamilika. Hakiki taarifa zako ujaribu tena."
        : "Imeshindikana kuingia. Hakiki taarifa zako ujaribu tena.");
    } else if (activeTab === "register" && !result.data.session) {
      setMessage("Akaunti imeombwa. Angalia barua pepe kuthibitisha usajili.");
    } else {
      setPassword("");
      setMessage(activeTab === "register" ? "Akaunti imefunguliwa." : "Umeingia kwa mafanikio.");
    }
  }

  async function resetPassword() {
    if (!supabase || !email.trim()) {
      setMessage("Weka barua pepe kwanza ili tutume kiungo cha kubadili nenosiri.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    setBusy(false);
    setMessage(error ? "Imeshindikana kutuma kiungo cha kurejesha nenosiri." : "Kiungo cha kurejesha nenosiri kimetumwa kwenye barua pepe yako.");
  }

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    await supabase.auth.signOut();
    setBusy(false);
    setMessage("");
  }

  const roleCopy: Record<LoginTab, string> = {
    owner: "Unaingia kama Mmliki wa Biashara mwenye ufikiaji kamili wa ripoti na mipangilio.",
    register: "Fungua akaunti mpya ya biashara ili uanze kutumia GUNX SMART BUSINESS.",
    staff: "Unaingia kama Mfanyakazi. Tumia barua pepe uliyopewa na Mmiliki wa Biashara.",
  };
  const roleLabel: Record<LoginTab, string> = {
    owner: "Mmliki",
    register: "Usajili",
    staff: "Mfanyakazi",
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.navy} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
      >
        <ScrollView
          contentContainerStyle={[styles.scrollContent, compact && styles.scrollCompact]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets
        >
          <View style={styles.container}>
            <Image source={GUNX_OFFICIAL_LOGO} style={[styles.logo, compact && styles.logoCompact]} resizeMode="contain" />
            {session ? (
              <View style={styles.card}>
                <Text style={styles.heading}>Karibu GUNX</Text>
                <Text style={styles.subtitle}>Umeingia kwa mafanikio.</Text>
                <Pressable style={styles.primaryButton} onPress={signOut} disabled={busy}>
                  {busy ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.primaryText}>Toka kwenye akaunti</Text>}
                </Pressable>
              </View>
            ) : (
              <View style={styles.card}>
                <View style={styles.tabs}>
                  <Tab label="Mmliki" icon="♙" selected={activeTab === "owner"} onPress={() => { setActiveTab("owner"); setMessage(""); }} />
                  <Tab label="Fungua akaunti" icon="＋" selected={activeTab === "register"} onPress={() => { setActiveTab("register"); setMessage(""); }} />
                  <Tab label="Mfanyakazi" icon="▣" selected={activeTab === "staff"} onPress={() => { setActiveTab("staff"); setMessage(""); }} />
                </View>

                <View style={styles.roleBanner}>
                  <Text style={styles.roleDescription}>{roleCopy[activeTab]}</Text>
                  <Text style={styles.roleBadge}>{roleLabel[activeTab]}</Text>
                </View>

                <Text style={styles.heading}>{activeTab === "register" ? "Fungua akaunti" : "Karibu tena"}</Text>
                <Text style={styles.subtitle}>
                  {activeTab === "register" ? "Jisajili kuanza kusimamia biashara yako." : "Ingia kuendelea na biashara yako."}
                </Text>

                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldLabel}>✉  Barua pepe</Text>
                  <View style={styles.inputWrap}>
                    <TextInput
                      value={email}
                      onChangeText={setEmail}
                      placeholder="jina@example.com"
                      placeholderTextColor="#8292A9"
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="emailAddress"
                      style={styles.input}
                      editable={!busy}
                      returnKeyType="next"
                    />
                  </View>
                </View>

                <View style={styles.fieldBlock}>
                  <View style={styles.fieldHeader}>
                    <Text style={styles.fieldLabel}>♙  Nenosiri</Text>
                    <Pressable onPress={resetPassword} disabled={busy} hitSlop={8}>
                      <Text style={styles.forgot}>Umesahau nenosiri?</Text>
                    </Pressable>
                  </View>
                  <View style={styles.inputWrap}>
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      placeholder="Weka nenosiri lako"
                      placeholderTextColor="#8292A9"
                      secureTextEntry={!showPassword}
                      textContentType={activeTab === "register" ? "newPassword" : "password"}
                      style={styles.input}
                      editable={!busy}
                      onSubmitEditing={submitCredentials}
                      returnKeyType="go"
                    />
                    <Pressable onPress={() => setShowPassword(value => !value)} style={styles.eyeButton} accessibilityRole="button" accessibilityLabel={showPassword ? "Ficha nenosiri" : "Onyesha nenosiri"}>
                      <Text style={styles.eye}>{showPassword ? "◉" : "◎"}</Text>
                    </Pressable>
                  </View>
                </View>

                {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
                {!supabaseConfigured && <Text style={styles.message}>Unganisha Supabase ili kuingia kuweze kufanya kazi.</Text>}

                <Pressable
                  onPress={submitCredentials}
                  disabled={busy || !supabaseConfigured}
                  style={({ pressed }) => [styles.primaryButton, (busy || !supabaseConfigured) && styles.disabled, pressed && styles.pressed]}
                >
                  {busy ? <ActivityIndicator color={COLORS.white} /> : <><Text style={styles.loginIcon}>⇥</Text><Text style={styles.primaryText}>{activeTab === "register" ? "Fungua akaunti" : "Ingia kwenye akaunti"}</Text></>}
                </Pressable>

                <View style={styles.separator}>
                  <View style={styles.separatorLine} />
                  <Text style={styles.separatorText}>AU</Text>
                  <View style={styles.separatorLine} />
                </View>

                <Pressable
                  style={styles.googleButton}
                  onPress={() => setMessage("Google Sign-In bado haijaunganishwa kwenye toleo hili la Expo.")}
                  accessibilityRole="button"
                >
                  <Text style={styles.googleG}>G</Text>
                  <Text style={styles.googleText}>Ingia kwa Google</Text>
                </Pressable>

                <View style={styles.footer}>
                  <Text style={styles.footerText}>Huna akaunti bado? </Text>
                  <Pressable onPress={() => { setActiveTab("register"); setMessage(""); }}>
                    <Text style={styles.footerLink}>Fungua akaunti</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Tab({ label, icon, selected, onPress }: { label: string; icon: string; selected: boolean; onPress: () => void }) {
  const content = (
    <View style={styles.tabInner}>
      <Text style={[styles.tabIcon, selected && styles.selectedTabText]}>{icon}</Text>
      <Text numberOfLines={1} style={[styles.tabText, selected && styles.selectedTabText]}>{label}</Text>
    </View>
  );
  return (
    <Pressable onPress={onPress} style={[styles.tab, selected && styles.selectedTab]} accessibilityRole="tab" accessibilityState={{ selected }}>
      {selected ? <GradientSurface style={styles.tabGradient}>{content}</GradientSurface> : content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#FFFFFF" },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, justifyContent: "center", paddingVertical: 18 },
  scrollCompact: { paddingVertical: 8 },
  container: { width: "100%", alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  logo: { width: "82%", maxWidth: 300, height: 118, marginBottom: 12 },
  logoCompact: { height: 76, marginBottom: 6 },
  card: {
    width: "90%",
    maxWidth: 420,
    alignSelf: "center",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "rgba(11,22,40,0.92)",
    paddingHorizontal: 20,
    paddingVertical: 22,
    gap: 14,
    overflow: "hidden",
  },
  tabs: { flexDirection: "row", alignItems: "center", width: "100%", gap: 5 },
  tab: { flex: 1, minWidth: 0, minHeight: 42, borderRadius: 12, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  selectedTab: { backgroundColor: COLORS.blue },
  tabGradient: { width: "100%", minHeight: 42, justifyContent: "center", borderRadius: 12 },
  gradient: { overflow: "hidden", justifyContent: "center" },
  gradientRow: { ...StyleSheet.absoluteFillObject, flexDirection: "row" },
  tabInner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 3, minWidth: 0 },
  tabIcon: { color: "#9FB2CA", fontSize: 12 },
  tabText: { color: "#B8C7D9", fontSize: 12, fontWeight: "700", flexShrink: 1 },
  selectedTabText: { color: COLORS.white },
  roleBanner: { backgroundColor: COLORS.panel, borderRadius: 14, padding: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  roleDescription: { color: "#D6E0EC", fontSize: 12, lineHeight: 17, flex: 1, flexShrink: 1 },
  roleBadge: { color: "#052B20", backgroundColor: COLORS.emerald, borderRadius: 9, overflow: "hidden", paddingHorizontal: 9, paddingVertical: 6, fontSize: 11, fontWeight: "900", flexShrink: 0 },
  heading: { color: COLORS.white, fontSize: 24, fontWeight: "800", marginTop: 2, textShadowColor: "rgba(217,180,91,0.22)", textShadowRadius: 8 },
  subtitle: { color: "#A8B6C9", fontSize: 14, marginTop: -10 },
  fieldBlock: { gap: 7 },
  fieldHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  fieldLabel: { color: "#E7EEF7", fontSize: 13, fontWeight: "700" },
  forgot: { color: "#43DCA5", fontSize: 12, fontWeight: "700" },
  inputWrap: { minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: "#29415F", backgroundColor: COLORS.input, flexDirection: "row", alignItems: "center", paddingHorizontal: 14 },
  input: { flex: 1, minWidth: 0, minHeight: 50, color: COLORS.white, fontSize: 14, paddingVertical: 0 },
  eyeButton: { padding: 8, marginRight: -5 },
  eye: { color: "#C2D0E0", fontSize: 19 },
  primaryButton: { minHeight: 52, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, overflow: "hidden", backgroundColor: COLORS.blue },
  primaryText: { color: COLORS.white, fontSize: 15, fontWeight: "800" },
  loginIcon: { color: COLORS.white, fontSize: 20, fontWeight: "900" },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.86 },
  separator: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 1 },
  separatorLine: { flex: 1, height: 1, backgroundColor: "#30445F" },
  separatorText: { color: "#9EADC0", fontSize: 11, fontWeight: "800" },
  googleButton: { minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: "#344963", backgroundColor: "#12233A", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  googleG: { color: "#FFFFFF", fontSize: 19, fontWeight: "900", backgroundColor: "#174A83", width: 27, height: 27, textAlign: "center", textAlignVertical: "center", borderRadius: 14, overflow: "hidden" },
  googleText: { color: "#F2F6FC", fontSize: 14, fontWeight: "700" },
  footer: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", marginTop: 1 },
  footerText: { color: "#B8C5D5", fontSize: 12 },
  footerLink: { color: COLORS.emerald, fontSize: 12, fontWeight: "800" },
  message: { color: "#F4C66A", fontSize: 12, lineHeight: 17, textAlign: "center" },
});
