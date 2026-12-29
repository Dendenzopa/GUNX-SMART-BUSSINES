import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { Session } from "@supabase/supabase-js";
import { GUNX_OFFICIAL_LOGO } from "./src/branding";
import { supabase, supabaseConfigured } from "./src/lib/supabase";

export default function App() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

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
      setMessage("Jaza taarifa za kuingia.");
      return;
    }
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (error) setMessage("Imeshindikana kuingia. Hakiki taarifa zako ujaribu tena.");
    else {
      setPassword("");
      setMessage("Umeingia kwa mafanikio.");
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
        options: {
          redirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
        },
      });
      if (error) setMessage("Google Sign In imeshindikana. Hakiki mipangilio ya OAuth.");
    } catch {
      setMessage("Imeshindikana kuanzisha Google Sign In. Jaribu tena.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    await supabase.auth.signOut();
    setBusy(false);
    setMessage("");
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.container}>
          <Image source={GUNX_OFFICIAL_LOGO} style={styles.logo} resizeMode="contain" />
          {session ? (
            <View style={styles.form}>
              <Text style={styles.heading}>Sign In</Text>
              <Text style={styles.status}>Umeingia kwa mafanikio.</Text>
              <Pressable style={styles.button} onPress={signOut} disabled={busy}>
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Sign Out</Text>}
              </Pressable>
            </View>
          ) : (
            <View style={styles.form}>
              <Text style={styles.heading}>Sign In</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="Email"
                placeholderTextColor="#8190A5"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="username"
                style={styles.input}
                editable={!busy}
              />
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Password"
                placeholderTextColor="#8190A5"
                secureTextEntry
                textContentType="password"
                style={styles.input}
                editable={!busy}
                onSubmitEditing={signIn}
              />
              {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
              {!supabaseConfigured && (
                <Text style={styles.message}>Unganisha Supabase ili Sign In ifanye kazi.</Text>
              )}
              <Pressable
                style={[styles.button, (busy || !supabaseConfigured) && styles.disabled]}
                onPress={signIn}
                disabled={busy || !supabaseConfigured}
              >
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Sign In</Text>}
              </Pressable>
              <View style={styles.dividerRow}>
                <View style={styles.divider} />
                <Text style={styles.dividerText}>AU ENDELEA KWA</Text>
                <View style={styles.divider} />
              </View>
              <Pressable
                style={[styles.googleButton, (busy || !supabaseConfigured) && styles.disabled]}
                onPress={signInWithGoogle}
                disabled={busy || !supabaseConfigured}
              >
                {busy ? <ActivityIndicator color="#10264B" /> : (
                  <><Text style={styles.googleG}>G</Text><Text style={styles.googleText}>Continue with Google</Text></>
                )}
              </Pressable>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#FFFFFF" },
  flex: { flex: 1 },
  container: {
    flex: 1,
    width: "100%",
    maxWidth: 440,
    alignSelf: "center",
    justifyContent: "center",
    paddingHorizontal: 26,
    paddingVertical: 30,
  },
  logo: { width: "100%", height: 170, marginBottom: 26 },
  form: { width: "100%", gap: 14 },
  heading: { color: "#10264B", fontSize: 25, fontWeight: "800", textAlign: "center", marginBottom: 8 },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: "#D7DFEA",
    borderRadius: 13,
    paddingHorizontal: 16,
    color: "#10264B",
    backgroundColor: "#F8FAFD",
    fontSize: 16,
  },
  button: {
    minHeight: 54,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#123A70",
    marginTop: 4,
  },
  buttonText: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  disabled: { opacity: 0.5 },
  message: { color: "#B42318", textAlign: "center", fontSize: 13 },
  status: { color: "#17834D", textAlign: "center", fontSize: 14, marginBottom: 8 },
  dividerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 7, marginBottom: 2 },
  divider: { flex: 1, height: 1, backgroundColor: "#D7DFEA" },
  dividerText: { color: "#8190A5", fontSize: 12, fontWeight: "600" },
  googleButton: { minHeight: 54, borderRadius: 13, borderWidth: 1, borderColor: "#D7DFEA", backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  googleG: { color: "#4285F4", fontSize: 24, fontWeight: "900" },
  googleText: { color: "#10264B", fontSize: 16, fontWeight: "700" },
});
