import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import type { Session } from "@supabase/supabase-js";
import { GUNX_OFFICIAL_LOGO } from "./src/branding";
import { supabase, supabaseConfigured } from "./src/lib/supabase";

const LOGIN_BACKGROUND = require("./assets/gunx-login-background.png");

export default function App() {
  const { height } = useWindowDimensions();
  const compact = height < 780;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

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

  async function signIn() {
    if (!supabase) {
      setMessage("Sign In haijaunganishwa na Supabase.");
      return;
    }
    if (!email.trim() || !password) {
      setMessage("Jaza Email na Password ili kuendelea.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) setMessage("Imeshindikana kuingia. Hakiki Email na Password ujaribu tena.");
      else setPassword("");
    } catch {
      setMessage("Kuna tatizo la mtandao. Jaribu tena.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWithGoogle() {
    if (!supabase) {
      setMessage("Google Sign In haijaunganishwa na Supabase.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: typeof window !== "undefined" ? window.location.origin : undefined },
      });
      if (error) setMessage("Google Sign In imeshindikana. Hakiki mipangilio ya OAuth.");
    } catch {
      setMessage("Imeshindikana kuanzisha Google Sign In. Jaribu tena.");
    } finally {
      setBusy(false);
    }
  }

  async function forgotPassword() {
    if (!supabase) {
      setMessage("Password recovery haijaunganishwa na Supabase.");
      return;
    }
    if (!email.trim()) {
      setMessage("Andika Email yako kwanza ili tutume link ya kubadilisha Password.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
      setMessage(error
        ? "Imeshindikana kutuma link. Hakiki Email ujaribu tena."
        : "Kama Email imesajiliwa, link ya kubadilisha Password imetumwa.");
    } catch {
      setMessage("Kuna tatizo la mtandao. Jaribu tena.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    try {
      await supabase.auth.signOut();
      setMessage("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#071526" />
      <ImageBackground source={LOGIN_BACKGROUND} style={styles.background} resizeMode="cover">
        <View style={styles.shade} />
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={[styles.container, compact && styles.containerCompact]}>
            <View style={[styles.brand, compact && styles.brandCompact]}>
              <Image
                source={GUNX_OFFICIAL_LOGO}
                style={[styles.logo, compact && styles.logoCompact]}
                resizeMode="contain"
              />
              <Text style={[styles.brandName, compact && styles.brandNameCompact]}>GUNX SMART BUSINESS</Text>
              <Text style={styles.tagline}>YOUR BUSINESS, YOUR DATA, YOUR PRIVACY.</Text>
            </View>

            {session ? (
              <View style={styles.card}>
                <Text style={styles.heading}>Welcome Back</Text>
                <Text style={styles.subtitle}>Umeingia kwa mafanikio.</Text>
                <Pressable style={styles.primaryButton} onPress={signOut} disabled={busy}>
                  {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Sign Out</Text>}
                </Pressable>
              </View>
            ) : (
              <View style={[styles.card, compact && styles.cardCompact]}>
                <Text style={[styles.heading, compact && styles.headingCompact]}>Welcome Back</Text>
                <Text style={styles.subtitle}>Sign in to access your business dashboard</Text>

                <Text style={styles.fieldLabel}>Email Address</Text>
                <View style={styles.inputWrap}>
                  <Text style={styles.inputIcon}>✉</Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder="Enter your email"
                    placeholderTextColor="#B7C2D0"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="username"
                    style={styles.input}
                    editable={!busy}
                  />
                </View>

                <Text style={styles.fieldLabel}>Password</Text>
                <View style={styles.inputWrap}>
                  <Text style={styles.inputIcon}>▣</Text>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Enter your password"
                    placeholderTextColor="#B7C2D0"
                    secureTextEntry={!showPassword}
                    textContentType="password"
                    style={styles.input}
                    editable={!busy}
                    onSubmitEditing={signIn}
                  />
                  <Pressable onPress={() => setShowPassword(value => !value)} hitSlop={10}>
                    <Text style={styles.eye}>{showPassword ? "Hide" : "◉"}</Text>
                  </Pressable>
                </View>

                <View style={styles.optionsRow}>
                  <Pressable style={styles.rememberRow} onPress={() => setRememberMe(value => !value)}>
                    <View style={[styles.check, rememberMe && styles.checkActive]}>
                      {rememberMe ? <Text style={styles.checkMark}>✓</Text> : null}
                    </View>
                    <Text style={styles.rememberText}>Remember me</Text>
                  </Pressable>
                  <Pressable onPress={forgotPassword} disabled={busy}>
                    <Text style={styles.forgot}>Forgot Password?</Text>
                  </Pressable>
                </View>

                {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
                {!supabaseConfigured && (
                  <Text style={styles.message}>Unganisha Supabase ili Sign In ifanye kazi.</Text>
                )}

                <Pressable
                  style={[styles.primaryButton, (busy || !supabaseConfigured) && styles.disabled]}
                  onPress={signIn}
                  disabled={busy || !supabaseConfigured}
                >
                  {busy ? <ActivityIndicator color="#FFFFFF" /> : (
                    <>
                      <View pointerEvents="none" style={styles.gradientBackground}>
                        <View style={styles.gradientBlue} />
                        <View style={styles.gradientGreen} />
                        <View style={styles.gradientGold} />
                      </View>
                      <View style={styles.buttonContent}>
                        <Text style={styles.primaryText}>Login to Dashboard</Text>
                        <Text style={styles.arrow}>➜</Text>
                      </View>
                    </>
                  )}
                </Pressable>

                <View style={styles.dividerRow}>
                  <View style={styles.divider} />
                  <Text style={styles.dividerText}>Or sign in with</Text>
                  <View style={styles.divider} />
                </View>

                <View style={styles.socialRow}>
                  <Pressable style={styles.socialButton} onPress={signInWithGoogle} disabled={busy || !supabaseConfigured}>
                    <Text style={styles.googleG}>G</Text>
                  </Pressable>
                </View>
              </View>
            )}
            <Text style={styles.footer}>GUNX SMART BUSINESS  •  Secure Business Access</Text>
          </View>
        </KeyboardAvoidingView>
      </ImageBackground>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#071526" },
  flex: { flex: 1 },
  background: { flex: 1, width: "100%", minHeight: "100%", justifyContent: "center" },
  shade: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(3, 10, 25, 0.42)" },
  container: {
    flex: 1,
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 14,
  },
  containerCompact: { paddingHorizontal: 20, paddingVertical: 7 },
  brand: { alignItems: "center", marginBottom: 18 },
  brandCompact: { marginBottom: 9 },
  logo: { width: 210, height: 150, marginBottom: 2 },
  logoCompact: { width: 166, height: 112 },
  brandName: { color: "#FFFFFF", fontSize: 23, fontWeight: "900", letterSpacing: 0.4, textAlign: "center" },
  brandNameCompact: { fontSize: 19 },
  tagline: { color: "#C4D6A0", fontSize: 10, letterSpacing: 2.2, marginTop: 5, textAlign: "center" },
  card: {
    width: "100%",
    borderRadius: 24,
    borderWidth: 1.4,
    borderColor: "rgba(213, 226, 239, 0.38)",
    backgroundColor: "rgba(31, 43, 59, 0.80)",
    paddingHorizontal: 24,
    paddingVertical: 22,
    shadowColor: "#000000",
    shadowOpacity: 0.28,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  cardCompact: { paddingHorizontal: 20, paddingVertical: 15, borderRadius: 20 },
  heading: { color: "#FFFFFF", fontSize: 27, fontWeight: "800", textAlign: "center" },
  headingCompact: { fontSize: 23 },
  subtitle: { color: "#C5CFDA", fontSize: 14, textAlign: "center", marginTop: 5, marginBottom: 18 },
  fieldLabel: { color: "#D2DCE7", fontSize: 14, marginBottom: 7, marginTop: 7 },
  inputWrap: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.2,
    borderColor: "rgba(215, 226, 239, 0.34)",
    borderRadius: 13,
    paddingHorizontal: 13,
    backgroundColor: "rgba(228, 236, 245, 0.13)",
  },
  inputIcon: { color: "#D3DFEC", fontSize: 20, width: 30 },
  input: { flex: 1, minWidth: 0, color: "#FFFFFF", fontSize: 16, paddingVertical: 12 },
  eye: { color: "#DCE5EE", fontSize: 18, paddingLeft: 8 },
  optionsRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 15, marginBottom: 16 },
  rememberRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  check: { width: 21, height: 21, borderRadius: 11, borderWidth: 1, borderColor: "#AAB8C7", alignItems: "center", justifyContent: "center" },
  checkActive: { backgroundColor: "#24B77B", borderColor: "#24B77B" },
  checkMark: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  rememberText: { color: "#D5DEE8", fontSize: 13 },
  forgot: { color: "#F2D17B", fontSize: 13, fontWeight: "600" },
  primaryButton: {
    minHeight: 56,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
    marginTop: 2,
    backgroundColor: "#2368D9",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    shadowColor: "#2C91FF",
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 5,
    overflow: "hidden",
  },
  gradientBackground: { ...StyleSheet.absoluteFillObject, flexDirection: "row" },
  gradientBlue: { flex: 1, backgroundColor: "#2563EB" },
  gradientGreen: { flex: 1, backgroundColor: "#18A878" },
  gradientGold: { flex: 1, backgroundColor: "#E8B52A" },
  buttonContent: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#FFFFFF", fontSize: 17, fontWeight: "800" },
  arrow: { color: "#FFFFFF", fontSize: 24, position: "absolute", right: 2 },
  disabled: { opacity: 0.55 },
  dividerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 18, marginBottom: 14 },
  divider: { flex: 1, height: 1, backgroundColor: "rgba(216, 226, 237, 0.28)" },
  dividerText: { color: "#C6D0DA", fontSize: 13 },
  socialRow: { flexDirection: "row", justifyContent: "center" },
  socialButton: { width: 58, height: 54, borderRadius: 12, borderWidth: 1, borderColor: "rgba(218,230,241,0.30)", backgroundColor: "rgba(227,236,246,0.12)", alignItems: "center", justifyContent: "center" },
  googleG: { color: "#4D9BFF", fontSize: 29, fontWeight: "900" },
  message: { color: "#FFD2D2", fontSize: 12, textAlign: "center", marginBottom: 10 },
  footer: { color: "rgba(235,243,250,0.75)", fontSize: 11, textAlign: "center", marginTop: 13 },
});
