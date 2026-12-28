import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Image, ImageBackground, KeyboardAvoidingView, Modal, Platform,
  Pressable, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text,
  TextInput, View, useWindowDimensions,
} from "react-native";
import type { Session } from "@supabase/supabase-js";
import { GUNX_OFFICIAL_LOGO } from "./src/branding";
import { supabase, supabaseConfigured } from "./src/lib/supabase";

type Language = "sw" | "en";
type Theme = "dark" | "light";
type Mode = "owner" | "register" | "staff";
const AUTH_TAGLINE = "Your Business, Your Data, Your Privacy.";
type InfoPanel = "privacy" | "help" | "about" | null;

const COPY = {
  sw: {
    owner: "Mmiliki", register: "Fungua akaunti", staff: "Mfanyakazi",
    badge: "JUKWAA LA USIMAMIZI WA BIASHARA",
    headline: "Simamia biashara yako.", subhead: "Kwa akili na urahisi.",
    intro: "Dhibiti biashara, wafanyakazi na shughuli zako sehemu moja.",
    welcome: "Karibu tena", loginHint: "Ingia kuendelea na biashara yako.",
    cardWelcome: "Karibu tena", cardHint: "Ingia kuendelea na biashara yako.", remember: "Nikumbuke",
    ownerNote: "Unaingia kama Mmiliki wa Biashara mwenye ufikiaji kamili wa ripoti na mipangilio.",
    registerNote: "Fungua akaunti mpya ya biashara na anza kusimamia shughuli zako.",
    staffNote: "Mfanyakazi anaingia kwa kutumia namba ya simu na PIN aliyopewa na mmiliki.",
    taglineHeadline: "Simamia biashara yako.", taglineSub: "Kwa akili na urahisi.", introLine: "Dhibiti biashara, wafanyakazi na shughuli zako sehemu moja.",
    createTitle: "Fungua akaunti", createHint: "Anza kusimamia biashara yako kwa urahisi.",
    staffTitle: "Ingia kama mfanyakazi", staffHint: "Tumia namba ya simu na PIN uliyopewa na mmiliki.",
    email: "Barua pepe", password: "Nenosiri", phone: "Namba ya simu", pin: "PIN ya mfanyakazi",
    emailPlaceholder: "jina@example.com", passwordPlaceholder: "Weka nenosiri lako",
    phonePlaceholder: "+255 7XX XXX XXX", pinPlaceholder: "Weka PIN yako",
    business: "Jina la biashara", businessPlaceholder: "Jina la biashara yako",
    ownerName: "Jina kamili la mmiliki", ownerPlaceholder: "Majina yako kamili",
    login: "Ingia kwenye akaunti", create: "Fungua akaunti sasa", staffLogin: "Ingia kazini",
    forgot: "Umesahau nenosiri?", or: "AU", google: "Ingia kwa Google",
    noAccount: "Huna akaunti bado?", haveAccount: "Tayari una akaunti?",
    backLogin: "Ingia", backOwner: "Rudi kwenye kuingia kwa mmiliki",
    light: "Mwanga", dark: "Giza", missing: "Jaza sehemu zote zinazohitajika.",
    config: "Huduma ya kuingia bado haijaunganishwa. Wasiliana na msimamizi.",
    sent: "Maelekezo ya kurejesha nenosiri yametumwa ikiwa barua pepe imesajiliwa.",
    resetPrompt: "Weka barua pepe yako kwanza ili utume kiungo cha kurejesha nenosiri.",
    registerSuccess: "Akaunti imeundwa. Angalia barua pepe yako kuthibitisha akaunti.",
    loginSuccess: "Umeingia kwa mafanikio.", genericError: "Imeshindikana. Hakiki taarifa zako ujaribu tena.",
    staffHelp: "Hujapokea namba au PIN? Wasiliana na mmiliki wa biashara yako.",
    signupPrompt: "Mgeni hapa?", signupAction: "Fungua akaunti",
    secure: "Data yako iko salama", needHelp: "Unahitaji msaada?", about: "Kuhusu GUNX",
    close: "Funga", privacyTitle: "Faragha na usalama",
    privacyBody: "GUNX Smart Business hutumia uthibitishaji wa akaunti ili kulinda ufikiaji. Taarifa za biashara zinapaswa kufikiwa kulingana na ruhusa na jukumu lililotolewa na mmiliki. Usishiriki nenosiri au PIN yako na mtu mwingine.",
    helpTitle: "Msaada wa GUNX", helpBody: "Kwa msaada wa kuingia, hakikisha barua pepe, namba ya simu au PIN uliyopewa ni sahihi. Ikiwa bado huwezi kuingia, wasiliana na msimamizi wa biashara yako.",
    aboutTitle: "Kuhusu GUNX Smart Business", aboutBody: "GUNX Smart Business ni jukwaa la kusaidia biashara kusimamia shughuli, taarifa na timu zao sehemu moja.",
  },
  en: {
    owner: "Owner", register: "Create account", staff: "Staff · Phone",
    badge: "BUSINESS MANAGEMENT PLATFORM",
    headline: "Manage your business.", subhead: "Smartly and effortlessly.",
    intro: "Control your business, staff and operations in one place.",
    welcome: "Welcome back", loginHint: "Sign in to continue managing your business.",
    cardWelcome: "Welcome back", cardHint: "Sign in to continue managing your business.", remember: "Remember Me",
    ownerNote: "Sign in as the Business Owner with full access to reports and settings.",
    registerNote: "Create a new business account and start managing your operations.",
    staffNote: "Staff sign in using the phone number and PIN assigned by the owner.",
    taglineHeadline: "Manage your business.", taglineSub: "Smartly and effortlessly.", introLine: "Control your business, staff and operations in one place.",
    createTitle: "Create your account", createHint: "Start managing your business with ease.",
    staffTitle: "Staff sign in", staffHint: "Use the phone number and PIN assigned by the owner.",
    email: "Email address", password: "Password", phone: "Phone number", pin: "Staff PIN",
    emailPlaceholder: "name@example.com", passwordPlaceholder: "Enter your password",
    phonePlaceholder: "+255 7XX XXX XXX", pinPlaceholder: "Enter your PIN",
    business: "Business name", businessPlaceholder: "Your business name",
    ownerName: "Owner full name", ownerPlaceholder: "Your full name",
    login: "Sign in to account", create: "Create account", staffLogin: "Sign in",
    forgot: "Forgot password?", or: "OR", google: "Continue with Google",
    noAccount: "Don't have an account?", haveAccount: "Already have an account?",
    backLogin: "Sign in", backOwner: "Back to owner sign in",
    light: "Light", dark: "Dark", missing: "Please complete all required fields.",
    config: "Sign-in service is not connected yet. Contact the administrator.",
    sent: "If the email is registered, password reset instructions have been sent.",
    resetPrompt: "Enter your email first to receive a password reset link.",
    registerSuccess: "Account created. Check your email to confirm your account.",
    loginSuccess: "You have signed in successfully.", genericError: "Unable to continue. Check your details and try again.",
    staffHelp: "Haven't received a phone number or PIN? Contact your business owner.",
    signupPrompt: "New here?", signupAction: "Create an account",
    secure: "Your Data is Secure", needHelp: "Need Help?", about: "About GUNX",
    close: "Close", privacyTitle: "Privacy & security",
    privacyBody: "GUNX Smart Business uses account authentication to protect access. Business information should be accessed according to the permissions and role assigned by the owner. Never share your password or PIN with anyone.",
    helpTitle: "GUNX support", helpBody: "For sign-in help, check that your email, phone number or assigned PIN is correct. If you still cannot sign in, contact your business administrator.",
    aboutTitle: "About GUNX Smart Business", aboutBody: "GUNX Smart Business is a platform that helps businesses manage their operations, information and teams in one place.",
  },
};

export default function App() {
  const [language, setLanguage] = useState<Language>("sw");
  const [theme, setTheme] = useState<Theme>("dark");
  const [mode, setMode] = useState<Mode>("owner");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [infoPanel, setInfoPanel] = useState<InfoPanel>(null);
  const [rememberMe, setRememberMe] = useState(false);
  const { height: screenHeight } = useWindowDimensions();
  const compact = screenHeight < 850;
  const veryCompact = screenHeight < 740;
  const t = COPY[language];
  const dark = theme === "dark";
  const c = useMemo(() => ({
    page: dark ? "#06142D" : "#F3F7FC",
    panel: dark ? "rgba(5,20,43,0.86)" : "rgba(255,255,255,0.90)",
    field: dark ? "rgba(16,39,68,0.88)" : "rgba(241,245,250,0.94)",
    text: dark ? "#F6F8FC" : "#10264B",
    muted: dark ? "#A9BCD8" : "#60728D",
    line: dark ? "#355174" : "#D7E0EC",
    blue: "#087BFF", green: "#00D7A0", gold: "#F5C32B",
  }), [dark]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => { if (active) setSession(data.session); });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);

  function switchMode(next: Mode) { setMode(next); setMessage(""); }
  async function signIn() {
    if (!email.trim() || !password) { setMessage(t.missing); return; }
    if (!supabase) { setMessage(t.config); return; }
    setBusy(true); setMessage("");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      setPassword(""); setMessage(t.loginSuccess);
    } catch { setMessage(t.genericError); }
    finally { setBusy(false); }
  }
  async function register() {
    if (!businessName.trim() || !ownerName.trim() || !email.trim() || password.length < 6) {
      setMessage(t.missing); return;
    }
    if (!supabase) { setMessage(t.config); return; }
    setBusy(true); setMessage("");
    try {
      const { error } = await supabase.auth.signUp({
        email: email.trim(), password,
        options: { data: { business_name: businessName.trim(), full_name: ownerName.trim(), role: "business_owner" } },
      });
      if (error) throw error;
      setPassword(""); setMessage(t.registerSuccess);
    } catch { setMessage(t.genericError); }
    finally { setBusy(false); }
  }
  async function forgotPassword() {
    if (!email.trim()) { setMessage(t.resetPrompt); return; }
    if (!supabase) { setMessage(t.config); return; }
    setBusy(true); setMessage("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
      });
      if (error) throw error;
      setMessage(t.sent);
    } catch { setMessage(t.genericError); }
    finally { setBusy(false); }
  }
  async function googleLogin() {
    if (!supabase) { setMessage(t.config); return; }
    setBusy(true); setMessage("");
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: typeof window !== "undefined" ? window.location.origin : undefined },
      });
      if (error) throw error;
      if (!data.url) throw new Error("OAuth URL missing");
    } catch { setMessage(t.genericError); }
    finally { setBusy(false); }
  }
  async function staffLogin() {
    if (!phone.trim() || !/^\d{4,8}$/.test(pin)) { setMessage(t.missing); return; }
    const api = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
    if (!api) { setMessage(t.config); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch(api + "/api/auth/staff-login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim(), pin }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error("Staff sign in failed");
      setMessage(t.loginSuccess);
      setPin("");
    } catch { setMessage(t.genericError); }
    finally { setBusy(false); }
  }
  async function signOut() {
    if (!supabase) return;
    setBusy(true); await supabase.auth.signOut(); setBusy(false); setMessage("");
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.page }]}>
      <ImageBackground source={require("./assets/gunx-login-background.png")} resizeMode="cover" style={styles.background}>
      <View pointerEvents="none" style={styles.photoOverlay} />
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} backgroundColor={c.page} />
      <View pointerEvents="none" style={styles.ambient}>
        <View style={[styles.glow, styles.glowBlue, { backgroundColor: c.blue }]} />
        <View style={[styles.glow, styles.glowGreen, { backgroundColor: c.green }]} />
        <View style={[styles.goldSweep, { borderColor: c.gold }]} />
        <View style={[styles.greenSweep, { borderColor: c.green }]} />
      </View>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView style={styles.flex} contentContainerStyle={styles.screenLayout} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.topbar}>
            <View style={{ width: 42 }} />
            <View style={[styles.languagePill, { backgroundColor: c.panel, borderColor: c.line }]}>
              <Pressable onPress={() => setLanguage("sw")} style={[styles.langButton, language === "sw" && styles.langActive]}>
                <Text style={[styles.langText, { color: language === "sw" ? "#05233A" : c.text }]}>SW</Text>
              </Pressable>
              <Pressable onPress={() => setLanguage("en")} style={[styles.langButton, language === "en" && styles.langActive]}>
                <Text style={[styles.langText, { color: language === "en" ? "#05233A" : c.text }]}>EN</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => setTheme(dark ? "light" : "dark")} style={[styles.themePill, { backgroundColor: c.panel, borderColor: c.line }]}>
              <Text style={{ fontSize: 16 }}>{dark ? "☀" : "☾"}</Text>
              <Text style={{ color: c.text, fontWeight: "800" }}>{dark ? t.light : t.dark}</Text>
            </Pressable>
          </View>

          <View style={[styles.hero, compact && styles.heroCompact]}>
            <View style={[styles.logoHalo, compact && styles.logoHaloCompact]}>
              <Image source={GUNX_OFFICIAL_LOGO} style={[styles.logo, compact && styles.logoCompact]} resizeMode="contain" />
            </View>
            <Text style={[styles.brand, { color: c.text }]}><Text style={{ color: c.gold }}>GUNX</Text> SMART BUSINESS</Text>
            <Text style={[styles.tagline, { color: c.text }]}>{AUTH_TAGLINE}</Text>
            <View style={[styles.brandUnderline, { backgroundColor: c.gold }]} />
            {!compact && <View style={[styles.platform, { borderColor: c.green, backgroundColor: "rgba(0,215,160,0.10)" }]}>
              <View style={[styles.dot, { backgroundColor: c.green }]} />
              <Text style={{ color: c.green, fontSize: 11, fontWeight: "900" }}>{t.badge}</Text>
            </View>}
            {!compact && <>
              <Text style={[styles.headline, { color: c.text }]}>{t.taglineHeadline}</Text>
              <Text style={[styles.subhead, { color: c.gold }]}>{t.taglineSub}</Text>
              {!veryCompact && <Text style={[styles.heroCopy, { color: c.text }]}>{t.introLine}</Text>}
            </>}
          </View>

          {session ? (
            <View style={[styles.card, compact && styles.cardCompact, { backgroundColor: c.panel, borderColor: c.line }]}>
              <Text style={[styles.title, { color: c.text }]}>{t.loginSuccess}</Text>
              <Text style={[styles.helper, { color: c.muted }]}>{session.user.email}</Text>
              <ActionButton label="Sign out" onPress={signOut} busy={busy} colors={c} />
            </View>
          ) : (
            <View style={[styles.card, compact && styles.cardCompact, { backgroundColor: c.panel, borderColor: c.line }]}>
              <View style={styles.cardAccent} />
              <Text style={[styles.cardWelcome, { color: c.text }]}>{t.cardWelcome}</Text>
              <Text style={[styles.cardHint, { color: c.muted }]}>{mode === "owner" ? t.cardHint : mode === "register" ? t.createTitle : t.staffTitle}</Text>
              <View style={[styles.tabs, compact && styles.tabsCompact]}>
                {(["owner", "register", "staff"] as Mode[]).map((item) => (
                  <Pressable key={item} onPress={() => switchMode(item)} style={[styles.tab, mode === item && styles.tabActive]}>
                    <Text style={[styles.tabText, { color: mode === item ? "#061B35" : c.text }]}>
                      {item === "owner" ? "♛  " + t.owner : item === "register" ? "♙  " + t.register : "♟  " + t.staff}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <View style={[styles.roleNote, compact && styles.roleNoteCompact, { backgroundColor: "rgba(25,49,82,0.82)", borderColor: "rgba(130,165,210,0.35)" }]}>
                <Text style={[styles.roleNoteText, { color: c.text }]}>{mode === "owner" ? t.ownerNote : mode === "register" ? t.registerNote : t.staffNote}</Text>
                <Text style={styles.roleBadge}>{mode === "owner" ? t.owner : mode === "register" ? t.register : t.staff}</Text>
              </View>

              {mode === "register" && <>
                <Field label={t.business} value={businessName} onChange={setBusinessName} placeholder={t.businessPlaceholder} colors={c} />
                <Field label={t.ownerName} value={ownerName} onChange={setOwnerName} placeholder={t.ownerPlaceholder} colors={c} />
              </>}
              {mode === "staff" ? <>
                <Field label={t.phone} value={phone} onChange={setPhone} placeholder={t.phonePlaceholder} colors={c} keyboardType="phone-pad" icon="☎" />
                <Field label={t.pin} value={pin} onChange={setPin} placeholder={t.pinPlaceholder} colors={c} secure={!showPin} toggle={() => setShowPin(!showPin)} icon="▣" />
                <Text style={[styles.staffHelp, { color: c.muted }]}>{t.staffHelp}</Text>
                <ActionButton label={t.staffLogin} onPress={staffLogin} busy={busy} colors={c} />
              </> : <>
                <Field label={t.email} value={email} onChange={setEmail} placeholder={t.emailPlaceholder} colors={c} keyboardType="email-address" icon="✉" />
                <Field label={t.password} value={password} onChange={setPassword} placeholder={t.passwordPlaceholder} colors={c} secure={!showPassword} toggle={() => setShowPassword(!showPassword)} icon="▣" />
                {mode === "owner" && <View style={styles.rememberRow}>
                  <Pressable onPress={() => setRememberMe(!rememberMe)} style={[styles.rememberCheck, { borderColor: c.line, backgroundColor: rememberMe ? c.gold : "transparent" }]}>
                    {rememberMe && <Text style={styles.rememberTick}>✓</Text>}
                  </Pressable>
                  <Text style={[styles.rememberText, { color: c.text }]}>{t.remember}</Text>
                  <Pressable onPress={forgotPassword} disabled={busy} style={styles.forgot}><Text style={{ color: c.gold, fontWeight: "800" }}>{t.forgot}</Text></Pressable>
                </View>}
                <ActionButton label={mode === "owner" ? t.login : t.create} onPress={mode === "owner" ? signIn : register} busy={busy} colors={c} />

                {mode === "owner" && <>
                  <View style={styles.separator}><View style={[styles.rule, { backgroundColor: c.line }]} /><Text style={{ color: c.muted, fontWeight: "800" }}>{t.or}</Text><View style={[styles.rule, { backgroundColor: c.line }]} /></View>
                  <Pressable onPress={googleLogin} disabled={busy} style={[styles.googleButton, { borderColor: c.line, backgroundColor: c.field }]}>
                    <Text style={styles.googleG}>G</Text><Text style={[styles.googleText, { color: c.text }]}>{t.google}</Text>
                  </Pressable>
                </>}
              </>}
              {!!message && <Text accessibilityLiveRegion="polite" style={[styles.message, { color: message === t.loginSuccess || message === t.registerSuccess || message === t.sent ? c.green : "#FF8B83" }]}>{message}</Text>}
              {mode === "register" && <Pressable onPress={() => switchMode("owner")} style={styles.bottomLink}>
                <Text style={{ color: c.muted }}>{t.haveAccount} </Text>
                <Text style={{ color: c.green, fontWeight: "900" }}>{t.backLogin}</Text>
              </Pressable>}
              {mode === "staff" && <Pressable onPress={() => switchMode("owner")} style={styles.bottomLink}><Text style={{ color: c.green, fontWeight: "900" }}>{t.backOwner}</Text></Pressable>}
              <View style={[styles.cardAccent, styles.cardAccentBottom]} />
            </View>
          )}
          <View style={[styles.footerWrap, compact && styles.footerCompact]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t.secure} onPress={() => setInfoPanel("privacy")} hitSlop={8} style={styles.footerItem}>
              <Text numberOfLines={1} style={[styles.footerLink, { color: c.muted }]}>{t.secure}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t.needHelp} onPress={() => setInfoPanel("help")} hitSlop={8} style={styles.footerItem}>
              <Text numberOfLines={1} style={[styles.footerLink, { color: c.muted }]}>{t.needHelp}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t.about} onPress={() => setInfoPanel("about")} hitSlop={8} style={styles.footerItem}>
              <Text numberOfLines={1} style={[styles.footerLink, { color: c.muted }]}>{t.about}</Text>
            </Pressable>
          </View>
          {!compact && <Text style={[styles.footerTagline, { color: c.muted }]}>{AUTH_TAGLINE}</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
      <Modal visible={infoPanel !== null} transparent animationType="fade" onRequestClose={() => setInfoPanel(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.infoModal, { backgroundColor: dark ? "#0B1736" : "#FFFFFF", borderColor: c.line }]}>
            <Text style={[styles.infoTitle, { color: c.text }]}>{infoPanel === "privacy" ? t.privacyTitle : infoPanel === "help" ? t.helpTitle : t.aboutTitle}</Text>
            <Text style={[styles.infoBody, { color: c.muted }]}>{infoPanel === "privacy" ? t.privacyBody : infoPanel === "help" ? t.helpBody : t.aboutBody}</Text>
            <Pressable onPress={() => setInfoPanel(null)} style={styles.modalClose}><Text style={styles.modalCloseText}>{t.close}</Text></Pressable>
          </View>
        </View>
      </Modal>
      </ImageBackground>
    </SafeAreaView>
  );
}

function Field({ label, value, onChange, placeholder, colors, keyboardType = "default", secure = false, toggle, icon }: any) {
  return <View style={styles.fieldWrap}>
    <View style={[styles.inputWrap, { backgroundColor: "rgba(12,35,70,0.78)", borderColor: "rgba(175,198,228,0.58)" }]}>
      <Text style={styles.inputIcon}>{icon || "•"}</Text>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.muted}
        keyboardType={keyboardType} autoCapitalize={keyboardType === "email-address" ? "none" : "sentences"}
        autoCorrect={false} secureTextEntry={secure} style={[styles.input, { color: "#F6F8FC" }]} />
      {toggle && <Pressable onPress={toggle} style={styles.eye}><Text style={{ color: "#F6F8FC", fontSize: 18 }}>◉</Text></Pressable>}
    </View>
  </View>;
}
function ActionButton({ label, onPress, busy, colors }: any) {
  return <Pressable onPress={onPress} disabled={busy} style={[styles.primary, { opacity: busy ? 0.7 : 1 }]}>
    {busy ? <ActivityIndicator color="#06213A" /> : <Text style={styles.primaryText}>{label}</Text>}
  </Pressable>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, flex: { flex: 1 },
  background: { flex: 1 },
  photoOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(2,10,25,0.38)" },
  ambient: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
  glow: { position: "absolute", width: 280, height: 280, borderRadius: 200, opacity: 0.12 },
  glowBlue: { top: 60, left: -150 }, glowGreen: { bottom: 120, right: -170 },
  goldSweep: { position: "absolute", width: 500, height: 100, top: 190, left: -190, borderTopWidth: 2, transform: [{ rotate: "-24deg" }], opacity: 0.7 },
  greenSweep: { position: "absolute", width: 480, height: 80, bottom: 210, right: -220, borderTopWidth: 2, transform: [{ rotate: "-24deg" }], opacity: 0.7 },
  screenLayout: { flexGrow: 1, width: "100%", paddingHorizontal: 18, paddingTop: 6, paddingBottom: 12, alignItems: "center", justifyContent: "flex-start", gap: 12 },
  topbar: { width: "100%", maxWidth: 520, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  roundControl: { width: 42, height: 42, borderRadius: 24, borderWidth: 1, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(120,150,190,0.12)" },
  languagePill: { flexDirection: "row", borderRadius: 22, borderWidth: 1, padding: 3, gap: 3 },
  langButton: { minWidth: 42, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  langActive: { backgroundColor: "#00D7A0" }, langText: { fontSize: 12, fontWeight: "900" },
  themePill: { flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1, borderRadius: 22, paddingHorizontal: 12, paddingVertical: 9 },
  hero: { width: "100%", maxWidth: 520, alignItems: "center", paddingTop: 4, paddingBottom: 8 },
  heroCompact: { paddingTop: 0, paddingBottom: 2 },
  logoHalo: { width: 136, height: 136, borderRadius: 70, alignItems: "center", justifyContent: "center", borderWidth: 0, backgroundColor: "rgba(4,22,49,0.12)", marginBottom: 3 },
  logoHaloCompact: { width: 108, height: 108, marginBottom: 0 },
  logo: { width: 132, height: 132 },
  logoCompact: { width: 106, height: 106 },
  brand: { fontSize: 27, fontWeight: "900", letterSpacing: -0.8, textAlign: "center" },
  tagline: { fontSize: 14, fontStyle: "italic", fontWeight: "900", marginTop: 5 },
  brandUnderline: { width: 150, height: 3, borderRadius: 4, marginTop: 8 },
  platform: { marginTop: 13, borderWidth: 1, borderRadius: 24, paddingHorizontal: 14, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 5 },
  headline: { fontSize: 28, fontWeight: "900", fontStyle: "italic", textAlign: "center", marginTop: 16 },
  subhead: { fontSize: 26, fontWeight: "900", fontStyle: "italic", textAlign: "center" },
  heroCopy: { fontSize: 13, fontWeight: "600", textAlign: "center", marginTop: 7, maxWidth: 340 },
  card: { width: "100%", maxWidth: 520, borderWidth: 1.3, borderColor: "rgba(130,174,220,0.48)", borderRadius: 30, padding: 16, backgroundColor: "rgba(4,20,45,0.92)", shadowColor: "#087BFF", shadowOpacity: 0.22, shadowRadius: 20, shadowOffset: { width: 0, height: 0 }, elevation: 12, overflow: "hidden" },
  cardCompact: { padding: 11, borderRadius: 24 },
  cardAccent: { height: 1, backgroundColor: "rgba(245,195,43,0.38)", marginHorizontal: 2, marginBottom: 13 },
  cardAccentBottom: { marginTop: 14, marginBottom: 0 },
  cardWelcome: { fontSize: 22, fontWeight: "900", textAlign: "center", marginTop: 4 },
  cardHint: { fontSize: 15, fontWeight: "600", textAlign: "center", marginTop: 2, marginBottom: 10 },
  tabs: { width: "100%", flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 },
  tabsCompact: { marginBottom: 9 },
  tab: { flexGrow: 1, flexBasis: "48%", minHeight: 50, borderWidth: 1, borderColor: "rgba(150,178,215,0.62)", borderRadius: 15, alignItems: "center", justifyContent: "center", paddingHorizontal: 3, backgroundColor: "rgba(4,22,50,0.56)" },
  tabActive: { backgroundColor: "#08BFC2", borderColor: "#21E8C1", shadowColor: "#08BFC2", shadowOpacity: 0.52, shadowRadius: 10, elevation: 7 },
  tabText: { fontSize: 12, fontWeight: "900", textAlign: "center" },
  roleNote: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 14, padding: 9, marginBottom: 12 },
  roleNoteCompact: { padding: 7, marginBottom: 8 },
  roleNoteText: { flex: 1, fontSize: 12, fontWeight: "650", lineHeight: 17 },
  roleBadge: { color: "#00E5A8", backgroundColor: "rgba(0,215,160,0.18)", overflow: "hidden", borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6, fontSize: 11, fontWeight: "900" },
  title: { fontSize: 25, fontWeight: "900", marginBottom: 3 },
  helper: { fontSize: 13, fontWeight: "600", marginBottom: 15, lineHeight: 19 },
  fieldWrap: { marginBottom: 8 },
  inputWrap: { minHeight: 52, borderWidth: 1.4, borderRadius: 15, flexDirection: "row", alignItems: "center" },
  inputIcon: { width: 48, textAlign: "center", color: "#F5F8FF", fontSize: 23, fontWeight: "800" },
  input: { flex: 1, minHeight: 50, paddingHorizontal: 8, fontSize: 14, fontWeight: "600" },
  rememberRow: { flexDirection: "row", alignItems: "center", marginTop: -1, marginBottom: 15, paddingHorizontal: 5 },
  rememberCheck: { width: 23, height: 23, borderWidth: 1.2, borderRadius: 5, alignItems: "center", justifyContent: "center", marginRight: 9 },
  rememberTick: { color: "#061B35", fontWeight: "900" },
  rememberText: { fontSize: 13, fontWeight: "700", flex: 1 },
  eye: { width: 46, alignItems: "center", justifyContent: "center" },
  forgot: { alignSelf: "flex-end", marginTop: -5, marginBottom: 12, paddingVertical: 3 },
  primary: { minHeight: 52, borderRadius: 16, backgroundColor: "#087BFF", borderWidth: 1, borderColor: "#00D7A0", alignItems: "center", justifyContent: "center", marginTop: 2, shadowColor: "#087BFF", shadowOpacity: 0.42, shadowRadius: 12, elevation: 6 },
  primaryText: { color: "#FFFFFF", fontSize: 18, fontWeight: "900" },
  separator: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 11, marginBottom: 10, paddingHorizontal: 2 },
  rule: { height: 1, flex: 1 },
  googleButton: { minHeight: 50, borderWidth: 1, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: "rgba(29,54,88,0.96)" },
  googleG: { fontSize: 25, fontWeight: "900", color: "#4285F4" },
  googleText: { fontSize: 16, fontWeight: "850", color: "#F6F8FC" },
  staffHelp: { fontSize: 12, lineHeight: 17, textAlign: "center", marginBottom: 12 },
  message: { fontSize: 13, fontWeight: "700", textAlign: "center", marginTop: 13, lineHeight: 19 },
  bottomLink: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: 19, paddingVertical: 5, flexWrap: "wrap" },
  footerWrap: { width: "100%", maxWidth: 520, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", columnGap: 14, rowGap: 5, paddingHorizontal: 10, marginTop: 3 },
  footerCompact: { marginTop: 2, paddingHorizontal: 6, paddingBottom: 2, columnGap: 12, rowGap: 3 },
  footerItem: { flexShrink: 0, maxWidth: "100%", paddingVertical: 5, paddingHorizontal: 2, alignItems: "center", justifyContent: "center" },
  footerLink: { fontSize: 11, fontWeight: "800", textAlign: "center", includeFontPadding: false, textDecorationLine: "underline" },
  footerDivider: { fontSize: 11, fontWeight: "700" },
  footerTagline: { fontSize: 10, textAlign: "center", marginTop: 9, paddingHorizontal: 12, fontWeight: "700" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.68)", justifyContent: "center", alignItems: "center", padding: 22 },
  infoModal: { width: "100%", maxWidth: 440, borderWidth: 1, borderRadius: 20, padding: 22 },
  infoTitle: { fontSize: 20, fontWeight: "900", marginBottom: 12 },
  infoBody: { fontSize: 14, lineHeight: 22 },
  modalClose: { alignSelf: "flex-end", marginTop: 20, paddingHorizontal: 20, paddingVertical: 11, borderRadius: 12, backgroundColor: "#00D7A0" },
  modalCloseText: { color: "#05223B", fontWeight: "900" },
});
