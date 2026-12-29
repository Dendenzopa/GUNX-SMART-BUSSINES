import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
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
    const client = supabase;
    if (!client) return;
    const auth = client.auth;
    let active = true;
    const handledCallbacks = new Set<string>();

    async function handleAuthCallback(url: string) {
      if (!active || handledCallbacks.has(url)) return;
      handledCallbacks.add(url);

      try {
        const callback = new URL(url);
        const oauthError =
          callback.searchParams.get("error_description") ?? callback.searchParams.get("error");
        if (oauthError) {
          setMessage(`Google sign-in failed: ${oauthError}`);
          setBusy(false);
          return;
        }

        const code = callback.searchParams.get("code");
        if (!code) return;

        setBusy(true);
        setMessage("");
        const { error } = await auth.exchangeCodeForSession(code);
        if (error) setMessage(`Google sign-in failed: ${error.message}`);
        if (Platform.OS === "web" && typeof window !== "undefined") {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch (error) {
        setMessage(
          error instanceof Error
            ? `Google sign-in failed: ${error.message}`
            : "Google sign-in could not be completed. Please try again.",
        );
      } finally {
        setBusy(false);
      }
    }

    void auth.getSession().then(({ data }) => {
      if (active) setSession(data.session);
    });
    const { data } = auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    const linkSubscription = Linking.addEventListener("url", ({ url }) => {
      void handleAuthCallback(url);
    });

    if (Platform.OS === "web" && typeof window !== "undefined") {
      void handleAuthCallback(window.location.href);
    } else {
      void Linking.getInitialURL().then((url) => {
        if (url) return handleAuthCallback(url);
      }).catch((error: unknown) => {
        if (active) {
          setMessage(
            error instanceof Error
              ? `Google sign-in callback could not be opened: ${error.message}`
              : "Google sign-in callback could not be opened. Please try again.",
          );
        }
      });
    }

    return () => {
      active = false;
      data.subscription.unsubscribe();
      linkSubscription.remove();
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
      const redirectTo =
        Platform.OS === "web" && typeof window !== "undefined"
          ? window.location.origin
          : "gunxsmartbusiness://auth/callback";
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error) throw error;
      if (!data.url) throw new Error("Supabase did not return a Google authorization URL.");

      if (Platform.OS === "web") {
        window.location.assign(data.url);
      } else {
        await Linking.openURL(data.url);
        setBusy(false);
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Google sign-in could not start: ${error.message}`
          : "Google sign-in could not start. Please try again.",
      );
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) setMessage(`Sign out failed: ${error.message}`);
      else setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? `Sign out failed: ${error.message}` : "Sign out failed.");
    } finally {
      setBusy(false);
    }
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
              <Text style={styles.heading}>Private Dashboard</Text>
              <Text style={styles.status}>Signed in as {session.user.email ?? "your account"}</Text>
              {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
              <Pressable style={[styles.button, busy && styles.disabled]} onPress={signOut} disabled={busy}>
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
              <View style={styles.separator}>
                <View style={styles.separatorLine} />
                <Text style={styles.separatorText}>or</Text>
                <View style={styles.separatorLine} />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue with Google"
                style={[styles.googleButton, (busy || !supabaseConfigured) && styles.disabled]}
                onPress={signInWithGoogle}
                disabled={busy || !supabaseConfigured}
              >
                {busy ? (
                  <ActivityIndicator color="#4285F4" />
                ) : (
                  <>
                    <View accessibilityElementsHidden style={styles.googleMark}>
                      <View style={styles.googleMarkBar} />
                    </View>
                    <Text style={styles.googleButtonText}>Continue with Google</Text>
                  </>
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
  separator: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 2 },
  separatorLine: { flex: 1, height: 1, backgroundColor: "#D7DFEA" },
  separatorText: { color: "#667085", fontSize: 13 },
  googleButton: {
    minHeight: 54,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "#D7DFEA",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    gap: 12,
  },
  googleMark: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 4,
    borderTopColor: "#EA4335",
    borderRightColor: "#4285F4",
    borderBottomColor: "#34A853",
    borderLeftColor: "#FBBC05",
    alignItems: "flex-end",
    justifyContent: "center",
  },
  googleMarkBar: { width: 10, height: 4, backgroundColor: "#4285F4", marginRight: -4 },
  googleButtonText: { color: "#202124", fontSize: 15, fontWeight: "600" },
  disabled: { opacity: 0.5 },
  message: { color: "#B42318", textAlign: "center", fontSize: 13 },
  status: { color: "#17834D", textAlign: "center", fontSize: 14, marginBottom: 8 },
});
