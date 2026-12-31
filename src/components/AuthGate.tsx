import React, { createContext, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActivityIndicator, AppState, Linking, Platform, SafeAreaView, ScrollView, StyleSheet, TextInput as NativeTextInput, View, Image, ImageBackground, useColorScheme } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import LocalizedPressable from "./LocalizedPressable";
const Pressable = LocalizedPressable;
import LocalizedTextInput from "./LocalizedTextInput";
const TextInput = LocalizedTextInput;
import LocalizedText from "./LocalizedText";
const Text = LocalizedText;
import * as ImagePicker from "expo-image-picker";
import { GUNX_OFFICIAL_LOGO } from "../branding";
const LOGIN_BACKGROUND = require("../../assets/gunx-login-background.png");
import type { Session } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "../lib/supabase";
import { registerAppInstallation, recordSignedInActivity } from "../services/appAnalytics";
import LanguageToggle from "./LanguageToggle";
import { initializeInterfaceLanguage, syncInterfaceLanguageToProfile } from "../services/interfaceLanguage";

// Keep the native splash visible until the initial auth/session check completes.
void SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 480, fade: true });

type ShopRole = "owner" | "manager" | "cashier" | "stockkeeper";
type BusinessMode = "general_business" | "pharmacy";
const ShopContext = createContext<{ shopId: string | null; isPlatformAdmin: boolean; userId: string | null; shopRole: ShopRole | null; businessMode: BusinessMode; darkMode: boolean; themeMode: "dark" | "light" | "system"; setThemeMode: (mode: "dark" | "light" | "system") => void; toggleTheme: () => void; signOut: () => Promise<void> }>({ shopId: null, isPlatformAdmin: false, userId: null, shopRole: null, businessMode: "general_business", darkMode: true, themeMode: "dark", setThemeMode: () => {}, toggleTheme: () => {}, signOut: async () => {} });
export function useShopContext() { return useContext(ShopContext); }

const AUTH_REDIRECT_URL = "gunxsmartbusiness://auth/callback";
const GOOGLE_G_LOGO_URL = "https://developers.google.com/identity/images/g-logo.png";
const getAuthRedirectUrl = () => Platform.OS === "web" && typeof window !== "undefined"
  ? window.location.origin
  : AUTH_REDIRECT_URL;

function EmailIcon() {
  return <View style={a.emailIcon}><View style={a.emailFoldLeft}/><View style={a.emailFoldRight}/></View>;
}
function LockIcon() {
  return <View style={a.lockIconWrap}><View style={a.lockShackle}/><View style={a.lockBody}><View style={a.lockKeyhole}/></View></View>;
}

function ThemeToggle({ darkMode, onPress }: { darkMode: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={darkMode ? "Washa Light Mode" : "Washa Dark Mode"} onPress={onPress} style={[a.themeToggle, darkMode && { backgroundColor: "#173D36", borderColor: "#43C99A" }]}>
    <Text style={[a.themeToggleText, darkMode && { color: "#75E0B8" }]}>{darkMode ? "☀ Light Mode" : "☾ Dark Mode"}</Text>
  </Pressable>;
}

function isRetryableVerificationError(error: { message?: string; status?: number; code?: string } | null | undefined) {
  if (!error) return false;
  const status = Number(error.status ?? 0);
  if (status === 429 || status >= 500) return true;
  const message = (error.message ?? "").toLowerCase();
  return /network|fetch failed|failed to fetch|timeout|timed out|connection|temporarily unavailable|request aborted/.test(message);
}

function waitForVerificationRetry(attempt: number) {
  return new Promise(resolve => setTimeout(resolve, 300 * attempt));
}

function normalizeEmployeePhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("255") && digits.length === 12) return "+" + digits;
  if (digits.startsWith("0") && digits.length === 10) return "+255" + digits.slice(1);
  if (/^[67]\d{8}$/.test(digits)) return "+255" + digits;
  return null;
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const systemColorScheme = useColorScheme();
  const [themeMode, setThemeModeState] = useState<"dark" | "light" | "system">("dark");
  const darkMode = themeMode === "system" ? systemColorScheme !== "light" : themeMode === "dark";
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneOtp, setPhoneOtp] = useState("");
  const [phoneOtpPending, setPhoneOtpPending] = useState(false);
  const [phoneOtpLogin, setPhoneOtpLogin] = useState(false);
  const [phoneLogin, setPhoneLogin] = useState(false);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [shopName, setShopName] = useState("");
  const [businessMode, setBusinessMode] = useState<BusinessMode>("general_business");
  const [businessModeSelected, setBusinessModeSelected] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<"business" | "photo">("business");
  const [businessImageUri, setBusinessImageUri] = useState<string | null>(null);
  const [ownerDisplayName, setOwnerDisplayName] = useState("Mmiliki wa Biashara");
  const [needsShop, setNeedsShop] = useState(false);
  const [shopId, setShopId] = useState<string | null>(null);
  const [shopRole, setShopRole] = useState<ShopRole | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [shopLoading, setShopLoading] = useState(false);
  const [membershipCheckError, setMembershipCheckError] = useState<string | null>(null);
  const [membershipCheckAttempt, setMembershipCheckAttempt] = useState(0);
  // Revalidate tenant authorization on same-user token refreshes, independently of UI preference/session metadata updates.
  const [membershipRefreshRevision, setMembershipRefreshRevision] = useState(0);
  const [inviteMembershipPending, setInviteMembershipPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState<"login" | "signup" | "forgot" | "reset">("login");

  useEffect(() => {
    let active = true;
    const userId = session?.user.id;
    const userKey = userId ? "@gunx-theme-mode:" + userId : "@gunx-auth-theme-mode";
    void Promise.all([
      AsyncStorage.getItem(userKey),
      AsyncStorage.getItem("@gunx-auth-theme-mode")
    ]).then(([saved, fallback]) => {
      if (!active) return;
      const accountPreference = session?.user.user_metadata?.preferred_theme;
      const preference = accountPreference === "light" || accountPreference === "dark" || accountPreference === "system" ? accountPreference : saved ?? fallback;
      const normalized = preference === "light" || preference === "system" ? preference : "dark";
      setThemeModeState(normalized);
    }).catch(() => {
      if (active) setThemeModeState("dark");
    });
    return () => { active = false; };
  }, [session?.user.id]);

  const applyThemeMode = (mode: "dark" | "light" | "system") => {
    setThemeModeState(mode);
    void AsyncStorage.setItem("@gunx-auth-theme-mode", mode).catch(() => {});
    if (session?.user.id) {
      void AsyncStorage.setItem("@gunx-theme-mode:" + session.user.id, mode).catch(() => {});
      if (supabase) void supabase.auth.updateUser({ data: { preferred_theme: mode } }).catch(() => {});
    }
  };
  const toggleTheme = () => applyThemeMode(darkMode ? "light" : "dark");

  useEffect(() => {
    if (!supabaseConfigured || !supabase) { void initializeInterfaceLanguage().finally(() => setLoading(false)); return; }

    const handleAuthUrl = async (url: string | null) => {
      if (!url || !supabase) return;
      try {
        const parsed = new URL(url);
        const invitation = parsed.searchParams.get("invite");
        if (invitation && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(invitation)) {
          setInviteToken(invitation);
          setInviteMembershipPending(true);
          setPhoneLogin(true);
          setMode("signup");
          setMessage("Umealikwa kujiunga na biashara. Tumia namba ile ile iliyopokea mwaliko.");
        }
        const fragment = new URLSearchParams(parsed.hash.replace(/^#/, ""));
        const query = parsed.searchParams;
        const authCode = query.get("code");
        if (authCode) {
          const { error } = await supabase.auth.exchangeCodeForSession(authCode);
          if (error) setMessage("Link haijathibitishwa. Tafadhali omba link mpya.");
          else {
            if (Platform.OS === "web" && typeof window !== "undefined") {
              window.history.replaceState({}, document.title, window.location.pathname);
            }
            setMessage("Link imethibitishwa. Unaweza kuendelea.");
          }
          return;
        }
        const accessToken = fragment.get("access_token") ?? query.get("access_token");
        const refreshToken = fragment.get("refresh_token") ?? query.get("refresh_token");
        const flowType = fragment.get("type") ?? query.get("type");
        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (error) setMessage("Link haijathibitishwa. Tafadhali omba link mpya.");
          else if (flowType === "recovery") {
            setMode("reset");
            setMessage("Weka password yako mpya.");
          } else {
            setMode("login");
            setMessage("Email imethibitishwa. Sasa unaweza kuingia.");
          }
        } else if (parsed.searchParams.get("error_description")) {
          setMessage(decodeURIComponent(parsed.searchParams.get("error_description") ?? "Link imeisha muda wake."));
        }
      } catch {
        setMessage("Link haijatambulika. Omba link mpya kisha ujaribu tena.");
      }
    };

    if (Platform.OS === "web" && typeof window !== "undefined") {
      void handleAuthUrl(window.location.href);
    }

    let authStateRevision = 0;
    void supabase.auth.getSession().then(async ({ data, error }) => {
      await initializeInterfaceLanguage();
      if (error) setMessage("Imeshindikana kufungua akaunti. Tafadhali ingia tena.");
      // An auth event (OAuth callback, OTP verification, sign-out) may arrive
      // while getSession is pending. Never overwrite that newer session snapshot.
      if (authStateRevision === 0) setSession(data.session);
      if (data.session) void syncInterfaceLanguageToProfile();
      setLoading(false);
    }).catch(async () => {
      await initializeInterfaceLanguage();
      setMessage("Imeshindikana kufungua akaunti. Tafadhali ingia tena.");
      setLoading(false);
    });

    if (Platform.OS !== "web") void Linking.getInitialURL().then(handleAuthUrl);
    const urlSubscription = Linking.addEventListener("url", event => { void handleAuthUrl(event.url); });
    const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
      authStateRevision += 1;
      setSession(next);
      if (event === "SIGNED_IN" && next) void syncInterfaceLanguageToProfile();
      // A member may be demoted or removed while the same user remains signed in.
      // Token refresh is an authorization revalidation trigger even when user.id is unchanged.
      if (event === "TOKEN_REFRESHED" && next) setMembershipRefreshRevision(value => value + 1);
      if (event === "PASSWORD_RECOVERY") {
        setMode("reset");
        setMessage("Weka password yako mpya.");
      }
      if (!next) { setNeedsShop(false); setShopId(null); setShopRole(null); setIsPlatformAdmin(false); setShopLoading(false); }
    });
    return () => {
      urlSubscription.remove();
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    const refreshAnalytics = () => {
      void registerAppInstallation();
      void recordSignedInActivity();
    };
    refreshAnalytics();
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") refreshAnalytics();
    });
    return () => subscription.remove();
  }, [session?.user.id]);

  useEffect(() => {
    // Clear every tenant-scoped privilege before resolving a new session or invite.
    // A failed membership lookup must never leave the previous account's shop context mounted.
    setIsPlatformAdmin(false);
    setShopId(null);
    setShopRole(null);
    setNeedsShop(false);
    if (!session || !supabase) { setShopLoading(false); setMembershipCheckError(null); return; }
    if (inviteToken) { setShopLoading(false); setMembershipCheckError(null); return; }
    let active = true;
    setShopLoading(true);
    setMembershipCheckError(null);
    void (async () => {
      const validRoles: ShopRole[] = ["owner", "manager", "cashier", "stockkeeper"];
      let adminResult: any = null;
      let membershipResult: any = null;
      let lastError: { message?: string; status?: number; code?: string } | null = null;

      // Wait for the Supabase client to expose the same authenticated user before
      // checking RLS-protected membership rows. Never infer access from cached UI state.
      const { data: authData, error: authError } = await supabase.auth.getSession();
      if (!active) return;
      if (authError || !authData.session || authData.session.user.id !== session.user.id) {
        setMembershipCheckError("Session ya akaunti bado haijathibitishwa. Tafadhali subiri kisha ujaribu tena.");
        setShopLoading(false);
        return;
      }

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const [admin, memberships] = await Promise.all([
          supabase.rpc("is_platform_admin"),
          supabase.from("shop_members").select("shop_id,role").eq("user_id", session.user.id).limit(2)
        ]);
        if (!active) return;
        adminResult = admin;
        membershipResult = memberships;
        lastError = admin.error ?? memberships.error ?? null;
        if (!lastError || !isRetryableVerificationError(lastError) || attempt === 3) break;
        await waitForVerificationRetry(attempt);
      }

      if (!active) return;
      const adminVerified = Boolean(adminResult && !adminResult.error);
      const membershipVerified = Boolean(membershipResult && !membershipResult.error);
      const admin = adminVerified && adminResult.data === true;
      const memberships = membershipVerified ? membershipResult.data ?? [] : [];

      // Platform-admin verification is independent of tenant membership. If that
      // RPC is unavailable, a single valid membership still proves tenant access;
      // it must never grant platform-admin access or select among multiple shops.
      if ((!membershipVerified && !admin) || (!adminVerified && !admin && memberships.length !== 1)) {
        const error = membershipResult?.error ?? adminResult?.error ?? lastError;
        const isNetwork = isRetryableVerificationError(error);
        setMembershipCheckError(isNetwork
          ? "Muunganisho wa uthibitishaji haujajibu baada ya majaribio. Hakikisha intaneti ipo kisha bonyeza Jaribu tena."
          : "Imeshindikana kuthibitisha ruhusa za akaunti. Tatizo linaweza kuwa ruhusa za database (RLS) au usanidi; dashboard imefungwa kwa usalama.");
        setShopLoading(false);
        return;
      }

      if (!admin && memberships.length > 1) {
        setMembershipCheckError("Akaunti hii imeunganishwa na biashara zaidi ya moja. Kwa usalama, hatutachagua biashara kiholela. Wasiliana na msimamizi ili uchague biashara sahihi.");
        setShopLoading(false);
        return;
      }

      let membership = memberships[0] ?? null;
      // An accepted invite must result in a visible membership before any dashboard
      // or owner-onboarding route is allowed. Retry the read briefly for commit/RLS propagation.
      if (!admin && !membership && inviteMembershipPending) {
        for (let attempt = 1; attempt <= 5 && !membership; attempt += 1) {
          await waitForVerificationRetry(attempt);
          if (!active) return;
          const refreshed = await supabase.from("shop_members").select("shop_id,role").eq("user_id", session.user.id).limit(2);
          if (refreshed.error) {
            if (isRetryableVerificationError(refreshed.error) && attempt < 5) continue;
            setMembershipCheckError("Mwaliko umekubaliwa lakini membership haijaweza kuthibitishwa. Dashboard imefungwa hadi uthibitisho ukamilike.");
            setShopLoading(false);
            return;
          }
          if ((refreshed.data ?? []).length > 1) {
            setMembershipCheckError("Akaunti hii imeunganishwa na biashara zaidi ya moja. Kwa usalama, hatutachagua biashara kiholela.");
            setShopLoading(false);
            return;
          }
          membership = refreshed.data?.[0] ?? null;
        }
        if (!membership) {
          setMembershipCheckError("Mwaliko umekubaliwa lakini rekodi ya uanachama bado haionekani. Jaribu tena kuthibitisha; dashboard imefungwa kwa usalama.");
          setShopLoading(false);
          return;
        }
      }

      if (!admin && membership && !validRoles.includes(membership.role as ShopRole)) {
        setMembershipCheckError("Jukumu la akaunti hii halitambuliki. Dashboard imefungwa hadi role sahihi ithibitishwe.");
        setShopLoading(false);
        return;
      }

      // Empty membership is ambiguous under membership-scoped RLS. Ask a
      // narrow SECURITY DEFINER RPC that uses auth.uid() internally and returns
      // only whether this account has ever been linked to a shop (as owner or
      // member). Never query auth.users or bypass RLS from the client.
      if (!admin && !membership) {
        const onboardingCheck = await supabase.rpc("can_start_shop_onboarding");
        if (!active) return;
        if (onboardingCheck.error || typeof onboardingCheck.data !== "boolean") {
          setNeedsShop(false);
          setMembershipCheckError(
            "Imeshindikana kuthibitisha historia ya biashara ya akaunti hii. Kwa usalama, usifungue biashara mpya. Hakuna data iliyofutwa; dashboard imefungwa hadi uthibitishaji ukamilike."
          );
          setShopLoading(false);
          return;
        }
        if (!onboardingCheck.data) {
          setNeedsShop(false);
          setMembershipCheckError(
            "Akaunti hii ina historia ya biashara au uanachama, lakini membership haionekani. Usifungue biashara mpya. Data yako haijafutwa; dashboard imefungwa hadi uanachama urejeshwe kwa usalama."
          );
          setShopLoading(false);
          return;
        }
        // Only an account with no existing shop ownership or membership may
        // proceed to the normal owner onboarding flow.
        setNeedsShop(true);
        setMembershipCheckError(null);
        setShopLoading(false);
        return;
      }

      let resolvedBusinessMode: BusinessMode = "general_business";
      if (!admin && membership?.shop_id) {
        let shopModeResult = await supabase.from("shops").select("business_mode").eq("id", membership.shop_id).maybeSingle();
        if (shopModeResult.error && isRetryableVerificationError(shopModeResult.error)) {
          await waitForVerificationRetry(1);
          if (!active) return;
          shopModeResult = await supabase.from("shops").select("business_mode").eq("id", membership.shop_id).maybeSingle();
        }
        if (shopModeResult.error) {
          const modeColumnNotInstalled = shopModeResult.error.code === "42703" || /business_mode/i.test(shopModeResult.error.message);
          if (!modeColumnNotInstalled) {
            setMembershipCheckError("Imeshindikana kuthibitisha aina ya biashara. Kagua ruhusa za database na ujaribu tena.");
            setShopLoading(false);
            return;
          }
        } else if (shopModeResult.data?.business_mode === "pharmacy") {
          resolvedBusinessMode = "pharmacy";
        }
      }

      if (!active) return;
      setBusinessMode(resolvedBusinessMode);
      setBusinessModeSelected(Boolean(membership) || admin);
      setIsPlatformAdmin(admin);
      setNeedsShop(false);
      setInviteMembershipPending(false);
      setMembershipCheckError(null);
      const metadata = session.user.user_metadata ?? {};
      const googleIdentity = session.user.identities?.find((item: any) => item.provider === "google")?.identity_data ?? {};
      const displayName = googleIdentity.name ?? googleIdentity.full_name ?? metadata.full_name ?? metadata.name ?? metadata.display_name ?? session.user.email ?? "Mmiliki wa Biashara";
      setOwnerDisplayName(typeof displayName === "string" && displayName.trim() ? displayName.trim() : "Mmiliki wa Biashara");
      // Platform admins must never inherit a tenant context, even if a stale shop_members row exists.
      setShopId(admin ? null : (membership?.shop_id ?? null));
      setShopRole(admin ? null : ((membership?.role as ShopRole | undefined) ?? null));
      setShopLoading(false);
    })().catch((error: unknown) => {
      if (!active) return;
      const detail = error instanceof Error ? error.message : String(error);
      setShopId(null);
      setShopRole(null);
      setNeedsShop(false);
      setIsPlatformAdmin(false);
      setMembershipCheckError(isRetryableVerificationError({ message: detail })
        ? "Muunganisho wa uthibitishaji umeshindwa. Hakikisha intaneti ipo kisha ujaribu tena."
        : "Hitilafu ya uthibitishaji wa role/biashara imetokea. Dashboard imefungwa kwa usalama; kagua database na RLS.");
      setShopLoading(false);
    });
    return () => { active = false; };
  }, [session?.user.id, membershipCheckAttempt, membershipRefreshRevision, inviteToken]);

  useEffect(() => {
    if (!session || !inviteToken || !supabase) return;
    let active = true;
    setShopLoading(true);
    supabase.rpc("accept_shop_invitation", { p_token: inviteToken }).then(({ data, error }) => {
      if (!active) return;
      setShopLoading(false);
      if (error) {
        setMessage("Mwaliko haujakubaliwa. Hakikisha umeingia kwa namba ile ile iliyopokea mwaliko, kisha ujaribu tena.");
        return;
      }
      setInviteToken(null);
      setInviteMembershipPending(true);
      setPhoneOtpPending(false);
      setMembershipCheckAttempt(value => value + 1);
      setMessage("Umejiunga na biashara kikamilifu. Karibu GUNX SMART BUSINESS.");
    });
    return () => { active = false; };
  }, [session?.user.id, inviteToken]);

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.signOut();
    setBusy(false);
    if (error) setMessage("Imeshindikana kutoka kwenye akaunti. Tafadhali jaribu tena.");
  }

  async function authenticate() {
    if (!supabase) return;
    if (phoneLogin) {
      const normalizedPhone = normalizeEmployeePhone(phone);
      if (!normalizedPhone || password.length < 8) {
        setMessage("Weka namba sahihi ya Tanzania na password yenye angalau herufi 8.");
        return;
      }
      if (mode === "signup" && !inviteToken) {
        setMessage("Usajili wa mfanyakazi unahitaji link halali ya mwaliko kutoka kwa mmiliki wa biashara.");
        return;
      }
      setBusy(true); setMessage("");
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          phone: normalizedPhone,
          password,
          options: { data: { account_type: "employee" } }
        });
        setBusy(false);
        if (error) setMessage("Usajili wa simu umeshindikana. Tafadhali kagua taarifa zako.");
        else if (data.session) setMessage("Akaunti imetengenezwa. Inakubali mwaliko...");
        else { setPhoneOtpPending(true); setMessage("Tumetuma code ya uthibitisho kwa SMS. Ingiza code ili kukamilisha usajili."); }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ phone: normalizedPhone, password });
        setBusy(false);
        if (error) setMessage("Kuingia kumeshindikana. Kagua namba na password yako.");
      }
      return;
    }
    if (!email.trim() || password.length < 8) { setMessage("Weka email na password yenye angalau herufi 8."); return; }
    setBusy(true); setMessage("");
    const result = mode === "signup"
      ? await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: getAuthRedirectUrl() } })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (result.error) setMessage("Kuingia au kujisajili hakukukamilika. Kagua taarifa zako ujaribu tena.");
    else if (mode === "signup" && !result.data.session) setMessage("Akaunti imetengenezwa. Angalia Gmail kuthibitisha email. Usipopata ujumbe, bonyeza Tuma tena email.");
  }

  async function requestPhoneLoginOtp() {
    if (!supabase) return;
    const normalizedPhone = normalizeEmployeePhone(phone);
    if (!normalizedPhone) { setMessage("Weka namba sahihi ya simu iliyosajiliwa."); return; }
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.signInWithOtp({
      phone: normalizedPhone,
      options: { shouldCreateUser: false }
    });
    setBusy(false);
    if (error) setMessage("Imeshindikana kutuma OTP. Hakikisha namba yako imesajiliwa na ujaribu tena.");
    else {
      setPhoneOtpLogin(true);
      setPhoneOtpPending(true);
      setPhoneOtp("");
      setMessage("Tumetuma OTP kwa SMS. Ingiza code ili kuingia kwenye akaunti yako iliyopo. Hatutafungua akaunti mpya.");
    }
  }

  async function verifyPhoneOtp() {
    if (!supabase) return;
    const normalizedPhone = normalizeEmployeePhone(phone);
    if (!normalizedPhone || phoneOtp.trim().length < 4) { setMessage("Weka namba na code sahihi ya SMS."); return; }
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.verifyOtp({ phone: normalizedPhone, token: phoneOtp.trim(), type: "sms" });
    setBusy(false);
    if (error) setMessage("Code haijathibitishwa. Hakiki code uliyopokea ujaribu tena.");
    else {
      setPhoneOtpPending(false);
      setPhoneOtpLogin(false);
      setMessage(inviteToken ? "Namba imethibitishwa. Inakubali mwaliko wa biashara..." : "Umeingia kwa uthibitisho wa SMS. Inathibitisha biashara na ruhusa zako...");
    }
  }

  async function resendConfirmation() {
    if (!supabase || !email.trim()) { setMessage("Weka email uliyotumia kujisajili kwanza."); return; }
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: getAuthRedirectUrl() }
    });
    setBusy(false);
    setMessage(error ? "Imeshindikana kutuma email. Tafadhali jaribu tena." : "Ombi limetumwa. Angalia Inbox na Spam/Junk ya Gmail.");
  }

  async function sendPasswordReset() {
    if (!supabase || !email.trim()) { setMessage("Weka email ya akaunti yako kwanza."); return; }
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: getAuthRedirectUrl() });
    setBusy(false);
    setMessage(error ? "Imeshindikana kutuma link. Tafadhali jaribu tena." : "Ikiwa akaunti inatumia email hii, link ya kubadilisha password imetumwa. Angalia Inbox na Spam/Junk.");
  }

  async function saveNewPassword() {
    if (!supabase || newPassword.length < 8) { setMessage("Password mpya iwe na angalau herufi 8."); return; }
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setBusy(false);
    if (error) setMessage("Password haikubadilishwa. Tafadhali jaribu tena.");
    else {
      setPassword("");
      setNewPassword("");
      setMode("login");
      await supabase.auth.signOut();
      setMessage("Password imebadilishwa. Sasa ingia kwa password yako mpya.");
    }
  }

  async function signInWithGoogle() {
    if (!supabase) { setMessage("Huduma ya kuingia haijawekwa tayari."); return; }
    setBusy(true); setGoogleBusy(true); setMessage("Inaandaa ukurasa salama wa Google...");
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: getAuthRedirectUrl(), skipBrowserRedirect: true }
      });
      if (error) { setMessage("Imeshindikana kuanza kuingia kwa Google. Tafadhali jaribu tena."); return; }
      if (!data.url) { setMessage("Google login haijarudisha link. Hakikisha Google provider imewezeshwa Supabase."); return; }
      if (Platform.OS === "web" && typeof window !== "undefined") {
        setMessage("Unaelekezwa kwenye Google. Tafadhali subiri...");
        window.location.assign(data.url);
        return;
      }
      await Linking.openURL(data.url);
      setMessage("Ukurasa wa Google umefunguliwa. Kamilisha uthibitisho ili kurudi GUNX.");
    } catch {
      setMessage("Imeshindikana kufungua Google login. Jaribu tena.");
    } finally {
      setBusy(false);
      setGoogleBusy(false);
    }
  }

  async function createShopAndContinue(skipName = false) {
    if (!supabase) return;
    const name = shopName.trim() || (skipName ? "Biashara Yangu" : "");
    if (name.length < 2) { setMessage("Tafadhali andika jina la biashara yako."); return; }
    if (name.length > 120) { setMessage("Jina la biashara lisizidi herufi 120."); return; }
    if (!businessModeSelected) { setMessage("Tafadhali chagua General Business Mode au Pharmacy Mode."); return; }
    setBusy(true); setMessage("");
    const { data: createdShopId, error } = await supabase.rpc("create_shop", { p_name: name, p_business_mode: businessMode });
    if (error) { setBusy(false); setMessage("Biashara haikuundwa. Tafadhali hakiki jina la biashara ujaribu tena."); return; }
    const { data, error: membershipError } = await supabase.from("shop_members").select("shop_id,role").eq("user_id", session?.user.id).eq("shop_id", createdShopId).maybeSingle();
    setBusy(false);
    if (membershipError || !createdShopId || !data || data.role !== "owner") { setMessage("Biashara imeundwa lakini jukumu la mmiliki halikuweza kuthibitishwa. Wasiliana na msaada kabla ya kuendelea."); return; }
    setShopId(createdShopId);
    setShopRole("owner");
    setBusinessModeSelected(true);
    setOnboardingStep("photo");
    setMessage("Taarifa za biashara zimehifadhiwa. Sasa unaweza kuweka picha au logo.");
  }

  async function uploadBusinessImage() {
    if (!supabase || !shopId || !session) return;
    setBusy(true); setMessage("");
    try {
      let uri = businessImageUri;
      if (!uri) {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) { setMessage("Ruhusu GUNX kufungua picha kwenye simu yako."); setBusy(false); return; }
        const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.82 });
        if (picked.canceled || !picked.assets?.[0]?.uri) { setBusy(false); return; }
        uri = picked.assets[0].uri;
        setBusinessImageUri(uri);
      }
      const response = await fetch(uri);
      const blob = await response.blob();
      const extension = (uri.split(".").pop()?.split("?")[0] || "jpg").toLowerCase();
      const contentType = blob.type || (extension === "png" ? "image/png" : "image/jpeg");
      const path = shopId + "/" + session.user.id + "/branding/business_logo-" + Date.now() + "." + (extension === "png" ? "png" : "jpg");
      const { error: uploadError } = await supabase.storage.from("business-assets").upload(path, blob, { contentType, upsert: true, cacheControl: "3600" });
      if (uploadError) throw uploadError;
      const { data: publicUrl } = supabase.storage.from("business-assets").getPublicUrl(path);
      const { error: updateError } = await supabase.from("shops").update({ hero_media_type: "business_logo", hero_media_url: publicUrl.publicUrl }).eq("id", shopId);
      if (updateError) throw updateError;
      setNeedsShop(false);
      setMessage("Logo/picha ya biashara imehifadhiwa.");
    } catch (error) {
      setMessage("Picha haikuhifadhiwa. Tafadhali jaribu tena.");
    } finally { setBusy(false); }
  }

  function skipBusinessPhoto() {
    setNeedsShop(false);
    setMessage("");
  }

  // Hide the OS-level splash immediately, then show our own full-screen React splash.
  // Android 12 masks the native splash artwork into a small system icon; the in-app
  // splash below is the branded, edge-to-edge presentation users should see.
  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => {});
  }, []);
  if (!supabaseConfigured) return <ShopContext.Provider value={{ shopId: null, isPlatformAdmin: false, userId: null, shopRole: null, businessMode: "general_business", darkMode, themeMode, setThemeMode: applyThemeMode, toggleTheme, signOut }}>{children}</ShopContext.Provider>;
  if (loading) return <SafeAreaView style={a.splashScreen}><View style={a.splashBrandStage}><Image accessibilityLabel="GUNX SMART BUSINESS" source={GUNX_OFFICIAL_LOGO} style={{ width: "100%", height: "82%", alignSelf: "center" }} resizeMode="contain"/><ActivityIndicator color="#43C99A" size="small" style={a.splashIndicator}/></View><View style={{alignItems:"center",paddingBottom:18}}><LanguageToggle darkMode={darkMode}/></View></SafeAreaView>;
  if (!session || mode === "reset") return <SafeAreaView style={[a.safe, a.loginSafe, darkMode ? a.safeDark : a.safeLight]}>
    <ImageBackground source={LOGIN_BACKGROUND} style={a.loginBackground} resizeMode="cover">
      <View pointerEvents="none" style={a.loginShade}/>
      <ScrollView contentContainerStyle={[a.authScroll, a.loginScroll]} keyboardShouldPersistTaps="handled" bounces={false}>
        <View style={[a.authContent, a.loginContent]}>
          <View style={a.authTopBar}><LanguageToggle darkMode={darkMode}/><View style={a.topBarSpacer}/><ThemeToggle darkMode={darkMode} onPress={toggleTheme}/></View>
          <View style={a.loginHero}>
            <Image accessibilityLabel="GUNX SMART BUSINESS official logo" source={GUNX_OFFICIAL_LOGO} style={a.loginLogo} resizeMode="contain" fadeDuration={0} resizeMethod="resize"/>
            <Text style={a.loginBrand}><Text style={a.loginBrandGold}>GUNX</Text> SMART BUSINESS</Text>
            <Text style={a.loginMotto}>Your Business, Your Data, Your Privacy.</Text>
            <View style={a.platformBadge}><View style={a.platformDot}/><Text style={a.platformBadgeText}>BUSINESS MANAGEMENT PLATFORM</Text></View>
            <Text style={a.loginHeadline}>Simamia biashara yako.</Text>
            <Text style={a.loginSubheadline}>Kwa akili na urahisi.</Text>
            <Text style={a.loginDescription}>Dhibiti biashara, wafanyakazi na shughuli zako sehemu moja.</Text>
          </View>
          <View style={[a.authCard, a.loginCard, darkMode ? a.authCardDark : a.authCardLight]}>
            <View style={a.loginTabs}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: mode === "login" && !phoneLogin }} onPress={()=>{setMode("login");setPhoneLogin(false);setPhoneOtpPending(false);setMessage("");}} style={[a.loginTab, mode === "login" && !phoneLogin && a.loginTabActive]}>
                <Text style={[a.loginTabText, mode === "login" && !phoneLogin && a.loginTabTextActive]}>♙ Mmiliki</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: mode === "signup" }} onPress={()=>{setMode("signup");setPhoneLogin(false);setPhoneOtpPending(false);setMessage("");}} style={[a.loginTab, mode === "signup" && a.loginTabActive]}>
                <Text style={[a.loginTabText, mode === "signup" && a.loginTabTextActive]}>＋ Fungua akaunti</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: mode === "login" && phoneLogin }} onPress={()=>{setMode("login");setPhoneLogin(true);setPhoneOtpPending(false);setPhoneOtpLogin(false);setMessage("");}} style={[a.loginTab, mode === "login" && phoneLogin && a.loginTabActive]}>
                <Text style={[a.loginTabText, mode === "login" && phoneLogin && a.loginTabTextActive]}>▣ Mfanyakazi · Simu</Text>
              </Pressable>
            </View>
            <Text style={[a.loginRoleHint, darkMode && {color:"#C6D6E8"}]}>{mode === "signup" ? "Fungua akaunti yako ya biashara kwa usalama." : phoneLogin ? "Ingia kwa namba ya simu uliyopewa na mmiliki." : "Unaingia kama Mmiliki wa Biashara mwenye ufikiaji wa ripoti na mipangilio."}</Text>
            <Text style={[a.title, a.loginWelcome, darkMode ? a.titleDark : a.titleLight]}>{mode === "signup" ? "Fungua akaunti" : mode === "forgot" ? "Umesahau password?" : mode === "reset" ? "Weka password mpya" : "Karibu tena"}</Text>
            {inviteToken && <Text style={[a.copy, darkMode && { color: "#C1CED8" }]}>Mwaliko wa mfanyakazi umepatikana. Tumia namba ya simu iliyowekwa na mmiliki wa biashara.</Text>}
            {mode !== "reset" && <View style={a.fieldGroup}>
              <Text style={[a.fieldLabel, darkMode ? a.fieldLabelDark : a.fieldLabelLight]}>{phoneLogin ? "Namba ya simu" : "Barua pepe"}</Text>
              <View style={a.inputWrap}>{phoneLogin ? <Text style={a.phoneIcon}>☎</Text> : <EmailIcon/>}
                {phoneLogin ? <TextInput value={phone} onChangeText={setPhone} autoCapitalize="none" keyboardType="phone-pad" autoComplete="tel" placeholder="07XXXXXXXX au +2557XXXXXXXX" placeholderTextColor="#8298B4" style={a.input}/> : <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="jina@example.com" placeholderTextColor="#8298B4" style={a.input}/>}
              </View>
            </View>}
            {(mode === "login" || mode === "signup") && !(phoneOtpPending && phoneOtpLogin) && <View style={a.fieldGroup}>
              <View style={a.passwordLabelRow}><Text style={[a.fieldLabel, darkMode ? a.fieldLabelDark : a.fieldLabelLight]}>Nenosiri</Text>{mode === "login" && !phoneLogin && <Pressable onPress={()=>{setMode("forgot");setMessage("");}}><Text style={a.loginForgot}>Umesahau nenosiri?</Text></Pressable>}</View>
              <View style={a.inputWrap}><LockIcon/><TextInput value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="Weka nenosiri lako" placeholderTextColor="#8298B4" style={a.input}/><Pressable onPress={()=>setShowPassword(v=>!v)} accessibilityLabel={showPassword ? "Ficha nenosiri" : "Onyesha nenosiri"} style={a.eyeButton}><Text style={a.eyeIcon}>{showPassword ? "◉" : "◎"}</Text></Pressable></View>
            </View>}
            {phoneOtpPending && <View style={a.fieldGroup}><Text style={[a.fieldLabel, darkMode ? a.fieldLabelDark : a.fieldLabelLight]}>Code ya SMS</Text><View style={a.inputWrap}><Text style={a.phoneIcon}>SMS</Text><TextInput value={phoneOtp} onChangeText={setPhoneOtp} keyboardType="number-pad" placeholder="Ingiza code ya SMS" placeholderTextColor="#8298B4" style={a.input}/></View></View>}
            {mode === "reset" && <View style={a.fieldGroup}><Text style={[a.fieldLabel, darkMode ? a.fieldLabelDark : a.fieldLabelLight]}>Password mpya</Text><View style={a.inputWrap}><LockIcon/><TextInput value={newPassword} onChangeText={setNewPassword} secureTextEntry={!showPassword} placeholder="Password mpya (angalau herufi 8)" placeholderTextColor="#8298B4" style={a.input}/><Pressable onPress={()=>setShowPassword(v=>!v)} accessibilityLabel={showPassword ? "Ficha password" : "Onyesha password"} style={a.eyeButton}><Text style={a.eyeIcon}>{showPassword ? "◉" : "◎"}</Text></Pressable></View></View>}
            <Pressable disabled={busy} onPress={phoneOtpPending ? verifyPhoneOtp : mode === "signup" || mode === "login" ? authenticate : mode === "forgot" ? sendPasswordReset : saveNewPassword} style={[a.button, a.loginPrimaryButton, busy && a.buttonDisabled]}>{busy && <ActivityIndicator color="#FFFFFF" size="small" style={a.buttonSpinner}/>}<Text style={a.buttonText}>{busy ? "Inachakata..." : phoneOtpPending ? "THIBITISHA SMS" : phoneLogin && mode === "signup" ? "JISAJILI KWA SIMU" : phoneLogin ? "INGIA KWA SIMU" : mode === "signup" ? "FUNGUA AKAUNTI" : mode === "forgot" ? "TUMA LINK YA PASSWORD" : mode === "reset" ? "HIFADHI PASSWORD MPYA" : "INGIA KWENYE AKAUNTI"}</Text></Pressable>
            {mode === "login" && !phoneLogin && !inviteToken && <>
              <View style={a.orRow}><View style={a.orLine}/><Text style={[a.orText, darkMode ? a.orTextDark : a.orTextLight]}>AU</Text><View style={a.orLine}/></View>
              <Pressable disabled={busy} onPress={signInWithGoogle} style={[a.googleButton, a.loginGoogleButton, busy && a.buttonDisabled]}>
                {googleBusy ? <ActivityIndicator color="#4285F4" size="small"/> : <Image accessibilityLabel="Google logo" source={{ uri: GOOGLE_G_LOGO_URL }} style={a.googleGLogo} resizeMode="contain" fadeDuration={0}/>}
                <Text style={a.googleText}>{googleBusy ? "Inaelekeza kwenye Google..." : "Ingia kwa Google"}</Text>
              </Pressable>
            </>}
            {mode === "signup" && !phoneLogin && <Pressable disabled={busy} onPress={resendConfirmation}><Text style={[a.link, darkMode && { color: "#75E0B8" }]}>Tuma tena email ya uthibitisho</Text></Pressable>}
            {mode === "login" && phoneLogin && !phoneOtpPending && <Pressable disabled={busy} onPress={()=>void requestPhoneLoginOtp()}><Text style={[a.link, darkMode && { color: "#75E0B8" }]}>{busy ? "Inatuma OTP..." : "Ingia kwa OTP ya SMS (simu mpya)"}</Text></Pressable>}
            {phoneOtpPending && phoneOtpLogin && <Pressable onPress={()=>{setPhoneOtpPending(false);setPhoneOtpLogin(false);setPhoneOtp("");setMessage("");}}><Text style={[a.link, darkMode && { color: "#75E0B8" }]}>Rudi kutumia password</Text></Pressable>}
            {mode !== "login" && mode !== "reset" && <Pressable onPress={()=>{setMode("login");setMessage("");}}><Text style={[a.link, darkMode && { color: "#75E0B8" }]}>Rudi kwenye Login</Text></Pressable>}
            {mode === "login" && <Pressable onPress={()=>{setMode("signup");if(!inviteToken)setPhoneLogin(false);setMessage("");}} style={a.signupWrap}><Text style={darkMode ? a.signupTextDark : a.signupTextLight}>Huna akaunti bado? <Text style={[a.signupLink, darkMode && { color: "#19D6A0" }]}>Fungua akaunti</Text></Text></Pressable>}
            {mode === "reset" && <Pressable onPress={()=>{setMode("login");setMessage("Omba link mpya kama link hii imeisha muda wake.");}}><Text style={[a.link, darkMode && { color: "#75E0B8" }]}>Rudi kwenye Login</Text></Pressable>}
            {!!message && <Text accessibilityLiveRegion="polite" style={[a.message, darkMode ? a.messageDark : a.messageLight]}>{message}</Text>}
          </View>
          <Text style={a.authFooter}>Your Business, Your Data, Your Privacy.</Text>
        </View>
      </ScrollView>
    </ImageBackground>
  </SafeAreaView>;
  if (session && inviteToken && !shopLoading) return <SafeAreaView style={[a.safe, darkMode && { backgroundColor: "#081522" }]}><View style={a.authContent}><View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}><LanguageToggle darkMode={darkMode}/><ThemeToggle darkMode={darkMode} onPress={toggleTheme}/></View><Text style={[a.title, darkMode && { color: "#F4F7FA" }]}>Thibitisha akaunti ya mfanyakazi</Text><Text style={[a.message, darkMode && { color: "#F2D99F" }]}>{message || "Mwaliko huu unahitaji akaunti ya simu inayolingana na namba iliyoalikwa."}</Text><Text style={[a.copy, darkMode && { color: "#C1CED8" }]}>Ikiwa umeingia kwa akaunti nyingine, toka kisha ingia kwa namba ya mfanyakazi iliyopokea mwaliko.</Text><Pressable disabled={busy} onPress={signOut} style={a.button}><Text style={a.buttonText}>TOKA NA BADILISHA AKAUNTI</Text></Pressable></View></SafeAreaView>;
  if (session && shopLoading) return <SafeAreaView style={[a.safe, darkMode && { backgroundColor: "#081522" }]}><View style={{padding:14,flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}><LanguageToggle darkMode={darkMode}/><ThemeToggle darkMode={darkMode} onPress={toggleTheme}/></View><ActivityIndicator color="#43C99A" size="large"/><Text style={[a.copy, darkMode && { color: "#C1CED8" }]}>Inathibitisha ruhusa za akaunti...</Text></SafeAreaView>;
  if (session && membershipCheckError) return <SafeAreaView style={[a.safe, darkMode && { backgroundColor: "#081522" }]}><View style={a.authContent}><View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}><LanguageToggle darkMode={darkMode}/><ThemeToggle darkMode={darkMode} onPress={toggleTheme}/></View><Text style={[a.title, darkMode && { color: "#F4F7FA" }]}>Imeshindikana kuthibitisha akaunti</Text><Text style={[a.message, darkMode && { color: "#F2D99F" }]}>{membershipCheckError}</Text><Text style={[a.copy, darkMode && { color: "#C1CED8" }]}>Kwa usalama, dashboard haijafunguliwa kwa sababu role ya akaunti haijathibitishwa. Jaribu tena ukiwa na intaneti.</Text><Pressable onPress={()=>{setShopLoading(true);setMembershipCheckAttempt(v=>v+1);}} style={a.button}><Text style={a.buttonText}>JARIBU TENA</Text></Pressable><Pressable disabled={busy} onPress={signOut}><Text style={[a.link, darkMode && { color: "#75E0B8" }]}>Toka kwenye akaunti</Text></Pressable></View></SafeAreaView>;
  if (needsShop) return <SafeAreaView style={[a.onboardingSafe, darkMode && { backgroundColor: "#081522" }]}>
    <ScrollView contentContainerStyle={[a.onboardingScroll, darkMode && { backgroundColor: "#081522" }]} keyboardShouldPersistTaps="handled">
      <View style={a.onboardingTop}>
        <LanguageToggle darkMode={darkMode}/>
      </View>
      <View style={a.onboardingContent}>
        <ThemeToggle darkMode={darkMode} onPress={toggleTheme}/>
        <Text style={[a.welcome, darkMode && { color: "#F4F7FA" }]}>Karibu {ownerDisplayName}, Ahsante kwa kuchagua GUNX SMART BUSINESS</Text>
        <Text style={[a.tagline, darkMode && { color: "#C1CED8" }]}>Think Big, Build Smart, Grow beyond</Text>
        {onboardingStep === "business" ? <>
          <Text style={[a.prompt, darkMode && { color: "#F4F7FA" }]}>Tafadhali Andika Jina la Kampuni yako au Biashara yako</Text>
          <TextInput value={shopName} onChangeText={setShopName} placeholder="Jina la Kampuni / Biashara" placeholderTextColor="#8291A8" style={a.onboardingInput} maxLength={120}/>
          <Text style={[a.prompt, { marginTop: 20 }, darkMode && { color: "#F4F7FA" }]}>Chagua Aina ya Biashara</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: businessModeSelected && businessMode === "general_business" }} onPress={()=>{setBusinessMode("general_business");setBusinessModeSelected(true);setMessage("");}} style={[a.modeCard, businessModeSelected && businessMode === "general_business" && a.modeCardSelected, darkMode && { backgroundColor: "#102438", borderColor: businessModeSelected && businessMode === "general_business" ? "#43C99A" : "#2B4B61" }]}>
            <Text style={[a.modeCardTitle, darkMode && { color: "#F4F7FA" }]}>General Business Mode</Text>
            <Text style={[a.modeCardDescription, darkMode && { color: "#C1CED8" }]}>Maduka, supermarket, wholesale, boutique, restaurant na biashara nyingine.</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: businessModeSelected && businessMode === "pharmacy" }} onPress={()=>{setBusinessMode("pharmacy");setBusinessModeSelected(true);setMessage("");}} style={[a.modeCard, businessModeSelected && businessMode === "pharmacy" && a.modeCardSelected, darkMode && { backgroundColor: "#102438", borderColor: businessModeSelected && businessMode === "pharmacy" ? "#43C99A" : "#2B4B61" }]}>
            <Text style={[a.modeCardTitle, darkMode && { color: "#F4F7FA" }]}>Pharmacy Mode</Text>
            <Text style={[a.modeCardDescription, darkMode && { color: "#C1CED8" }]}>Duka la dawa lenye batch, expiry dates, FEFO na prescription workflows.</Text>
          </Pressable>
          <Pressable disabled={busy || !businessModeSelected} onPress={()=>void createShopAndContinue(false)} style={[a.onboardingButton, !businessModeSelected && { opacity: 0.55 }]}><Text style={a.onboardingButtonText}>{busy ? "Inahifadhi..." : "Create"}</Text></Pressable>
          <Pressable disabled={busy} onPress={()=>void createShopAndContinue(true)} style={a.skipButton}><Text style={[a.skipText, darkMode && { color: "#75E0B8" }]}>Skip</Text></Pressable>
        </> : <>
          <Text style={[a.prompt, darkMode && { color: "#F4F7FA" }]}>Pakia Picha ya Biashara yako, Logo au Icon</Text>
          <Pressable disabled={busy} onPress={()=>void uploadBusinessImage()} style={a.uploadArea}>
            {businessImageUri ? <Image source={{uri:businessImageUri}} style={{ width: 132, height: 132, borderRadius: 14 }} resizeMode="cover"/> : <><Text style={a.uploadIcon}>＋</Text><Text style={[a.uploadHint, darkMode && { color: "#C1CED8" }]}>Chagua picha, logo au icon kutoka kwenye simu</Text></>}
          </Pressable>
          <Pressable disabled={busy} onPress={()=>void uploadBusinessImage()} style={a.onboardingButton}><Text style={a.onboardingButtonText}>{busy ? "Inapakia..." : "Create"}</Text></Pressable>
          <Pressable disabled={busy} onPress={skipBusinessPhoto} style={a.skipButton}><Text style={[a.skipText, darkMode && { color: "#75E0B8" }]}>Skip</Text></Pressable>
        </>}
        {!!message&&<Text style={[a.onboardingMessage, darkMode && { color: "#F2D99F" }]}>{message}</Text>}
        <Pressable disabled={busy} onPress={signOut}><Text style={[a.link, darkMode && { color: "#75E0B8" }]}>Toka kwenye akaunti</Text></Pressable>
      </View>
    </ScrollView>
  </SafeAreaView>;
  return <ShopContext.Provider value={{ shopId, isPlatformAdmin, userId: session.user.id, shopRole, businessMode, darkMode, themeMode, setThemeMode: applyThemeMode, toggleTheme, signOut }}>{children}</ShopContext.Provider>;
}

const a = StyleSheet.create({
  loginSafe:{backgroundColor:"#06152F"},
  loginBackground:{flex:1,width:"100%"},
  loginShade:{position:"absolute",top:0,right:0,bottom:0,left:0,backgroundColor:"rgba(2,12,35,0.52)"},
  loginScroll:{flexGrow:1,justifyContent:"center",paddingTop:4,paddingBottom:6},
  loginContent:{maxWidth:720,paddingHorizontal:16,paddingTop:2,paddingBottom:4},
  loginHero:{alignItems:"center",justifyContent:"center",paddingTop:0,paddingBottom:10},
  loginLogo:{width:150,height:112,alignSelf:"center"},
  loginBrand:{color:"#F8FAFC",fontSize:23,fontWeight:"900",letterSpacing:.2,textAlign:"center",marginTop:-2},
  loginBrandGold:{color:"#F5C400"},
  loginMotto:{color:"#E5EDF8",fontSize:12,fontStyle:"italic",fontWeight:"700",marginTop:3,textAlign:"center"},
  platformBadge:{flexDirection:"row",alignItems:"center",justifyContent:"center",gap:8,borderWidth:1,borderColor:"#0CBF91",borderRadius:22,paddingHorizontal:14,paddingVertical:6,marginTop:10,backgroundColor:"rgba(2,34,57,0.72)"},
  platformDot:{width:8,height:8,borderRadius:5,backgroundColor:"#13D69B"},
  platformBadgeText:{color:"#21D6A4",fontSize:10,fontWeight:"900",letterSpacing:.4},
  loginHeadline:{color:"#FFFFFF",fontSize:21,fontWeight:"900",fontStyle:"italic",textAlign:"center",marginTop:12},
  loginSubheadline:{color:"#F5C400",fontSize:22,fontWeight:"900",fontStyle:"italic",textAlign:"center",marginTop:0},
  loginDescription:{color:"#E3ECF8",fontSize:11,fontWeight:"600",textAlign:"center",marginTop:5},
  loginCard:{backgroundColor:"rgba(5,25,54,0.94)",borderColor:"rgba(113,164,215,0.42)",borderRadius:24,padding:15,shadowColor:"#000000",shadowOpacity:.32,shadowRadius:20,elevation:9},
  loginTabs:{flexDirection:"row",alignItems:"stretch",gap:7,marginBottom:11},
  loginTab:{flex:1,minHeight:48,borderRadius:13,borderWidth:1,borderColor:"rgba(122,159,205,0.35)",backgroundColor:"rgba(31,57,91,0.88)",alignItems:"center",justifyContent:"center",paddingHorizontal:5,paddingVertical:6},
  loginTabActive:{backgroundColor:"#08C99B",borderColor:"#0BE2AE"},
  loginTabText:{color:"#DDE8F7",fontSize:11,fontWeight:"800",textAlign:"center"},
  loginTabTextActive:{color:"#052D4A"},
  loginRoleHint:{color:"#D7E4F5",fontSize:11,lineHeight:16,backgroundColor:"rgba(35,65,101,0.76)",borderRadius:12,paddingHorizontal:12,paddingVertical:9,overflow:"hidden"},
  loginWelcome:{fontSize:20,lineHeight:25,textAlign:"left",marginTop:14,marginBottom:4,color:"#FFFFFF"},
  passwordLabelRow:{flexDirection:"row",alignItems:"center",justifyContent:"space-between"},
  loginForgot:{color:"#20D6A4",fontSize:11,fontWeight:"800"},
  loginPrimaryButton:{minHeight:50,marginTop:17,borderRadius:14,backgroundColor:"#0879F9",shadowColor:"#00D6A1",shadowOpacity:.28,shadowRadius:9,elevation:4},
  loginGoogleButton:{minHeight:49,borderRadius:13,marginTop:0,backgroundColor:"rgba(35,61,94,0.94)",borderColor:"rgba(135,168,206,0.35)"},
    safe:{flex:1,backgroundColor:"#061522"},
  themeToggle:{alignSelf:"flex-end",paddingHorizontal:10,paddingVertical:6,borderRadius:8,borderWidth:1,borderColor:"#35546B",backgroundColor:"#102438",marginBottom:0,minHeight:30,justifyContent:"center"},
  themeToggleText:{color:"#DCE8F5",fontSize:10,fontWeight:"800"},
  onboardingSafe:{flex:1,backgroundColor:"#FFFFFF"},
  onboardingScroll:{flexGrow:1,paddingBottom:30,backgroundColor:"#FFFFFF"},
  onboardingTop:{width:"100%",alignItems:"center",justifyContent:"center",paddingTop:18,paddingBottom:4},
  onboardingLogo:{width:400,height:250,alignSelf:"center"},
  onboardingContent:{width:"100%",maxWidth:480,alignSelf:"center",paddingHorizontal:22,paddingTop:27},
  welcome:{color:"#0B1F4A",fontSize:22,lineHeight:31,fontWeight:"900",textAlign:"center"},
  tagline:{color:"#0B1F4A",fontSize:14,fontWeight:"800",letterSpacing:.4,textAlign:"center",marginTop:11,marginBottom:27},
  prompt:{color:"#102B63",fontSize:16,lineHeight:24,fontWeight:"800",marginBottom:12},
  onboardingInput:{minHeight:56,borderWidth:1.4,borderColor:"#B7C5D9",borderRadius:13,backgroundColor:"#FFFFFF",paddingHorizontal:15,color:"#14264A",fontSize:15},
  modeCard:{borderWidth:1.3,borderColor:"#CBD5E1",borderRadius:14,backgroundColor:"#FFFFFF",padding:14,marginTop:9},
  modeCardSelected:{borderColor:"#079B45",backgroundColor:"#EAF8F0"},
  modeCardTitle:{color:"#102B63",fontSize:15,fontWeight:"900"},
  modeCardDescription:{color:"#53647A",fontSize:12,lineHeight:18,marginTop:5},
  onboardingButton:{minHeight:54,backgroundColor:"#079B45",borderRadius:13,alignItems:"center",justifyContent:"center",marginTop:17,elevation:2},
  onboardingButtonText:{color:"#FFFFFF",fontSize:17,fontWeight:"900",letterSpacing:.5},
  skipButton:{alignItems:"center",justifyContent:"center",paddingVertical:15},
  skipText:{color:"#155EEF",fontSize:15,fontWeight:"800"},
  uploadArea:{minHeight:165,borderWidth:1.5,borderColor:"#AAB9D4",borderStyle:"dashed",borderRadius:16,backgroundColor:"#FFFFFF",alignItems:"center",justifyContent:"center",padding:14},
  uploadIcon:{color:"#079B45",fontSize:42,fontWeight:"400"},
  uploadHint:{color:"#64748B",fontSize:13,textAlign:"center",marginTop:8},
  previewImage:{width:132,height:132,borderRadius:14},
  onboardingMessage:{color:"#8A5B00",fontSize:12,lineHeight:18,marginTop:14,textAlign:"center"},
  authScroll:{flexGrow:1,justifyContent:"center",paddingTop:12,paddingBottom:22},
  authContent:{width:"100%",maxWidth:460,alignSelf:"center",paddingHorizontal:20,paddingTop:8,paddingBottom:12},
  logoImage:{width:252,height:158,alignSelf:"center",backgroundColor:"transparent"},
  title:{fontWeight:"900",fontSize:23,lineHeight:30,textAlign:"center",marginTop:0,marginBottom:17,letterSpacing:-.3},
  inputWrap:{minHeight:52,flexDirection:"row",alignItems:"center",borderWidth:1.2,borderColor:"#CBD5E1",borderRadius:11,backgroundColor:"#FFFFFF",marginTop:0,paddingHorizontal:12},
  emailIcon:{width:22,height:17,borderWidth:1.8,borderColor:"#102B63",borderRadius:3,marginHorizontal:4,marginRight:8,position:"relative",overflow:"hidden"},
  emailFoldLeft:{position:"absolute",width:13,height:13,borderLeftWidth:1.6,borderBottomWidth:1.6,borderColor:"#102B63",left:1,top:-7,transform:[{rotate:"-45deg"}]},
  emailFoldRight:{position:"absolute",width:13,height:13,borderRightWidth:1.6,borderBottomWidth:1.6,borderColor:"#102B63",right:1,top:-7,transform:[{rotate:"45deg"}]},
  lockIconWrap:{width:24,height:25,marginHorizontal:3,marginRight:7,alignItems:"center",justifyContent:"flex-end"},
  lockShackle:{position:"absolute",top:0,width:14,height:13,borderWidth:1.8,borderColor:"#102B63",borderTopLeftRadius:8,borderTopRightRadius:8,borderBottomWidth:0},
  lockBody:{width:20,height:14,borderRadius:3,backgroundColor:"#102B63",alignItems:"center",justifyContent:"center"},
  lockKeyhole:{width:3,height:6,borderRadius:2,backgroundColor:"#FFFFFF"},
  input:{flex:1,minWidth:0,color:"#14264A",paddingVertical:14,paddingHorizontal:8,fontSize:15},
  eyeButton:{padding:8,marginLeft:2},
  eyeIcon:{color:"#50627F",fontSize:22,fontWeight:"700"},
  googleButton:{minHeight:50,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:10,borderWidth:1.2,borderColor:"#D4DEE8",borderRadius:11,backgroundColor:"#FFFFFF",paddingHorizontal:14},
  googleGLogo:{width:20,height:20},
  googleText:{fontSize:13,color:"#14264A",fontWeight:"800"},
  orRow:{flexDirection:"row",alignItems:"center",gap:12,marginTop:16,marginBottom:2},
  orLine:{height:1,flex:1,backgroundColor:"#AAB9D4"},
  orText:{fontSize:13,color:"#14264A",fontWeight:"800"},
  forgotWrap:{alignItems:"flex-end",marginTop:14},
  forgotLink:{color:"#0645D8",fontWeight:"700",fontSize:14},
  button:{minHeight:50,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:9,backgroundColor:"#078A5B",paddingVertical:14,borderRadius:11,marginTop:18,elevation:2,shadowColor:"#078A5B",shadowOpacity:.18,shadowRadius:7,shadowOffset:{width:0,height:3}},
  buttonText:{color:"#FFFFFF",fontWeight:"900",fontSize:14,letterSpacing:.45},
  link:{color:"#0B8F68",textAlign:"center",marginTop:14,fontWeight:"800",fontSize:12},
  signupWrap:{alignItems:"center",marginTop:18},
  signupText:{color:"#14264A",fontSize:14},
  signupLink:{color:"#0645D8",fontWeight:"900"},
  message:{fontSize:12,lineHeight:18,marginTop:13,textAlign:"center",paddingHorizontal:8},
  copy:{color:"#53647A",fontSize:13,lineHeight:20,marginBottom:12},
  warning:{color:"#8A5B00",fontSize:12,marginTop:14},
  card:{width:"100%",maxWidth:460,alignSelf:"center",backgroundColor:"#FFFFFF",borderColor:"#D9E2F1",borderWidth:1,borderRadius:18,padding:22},
  brand:{color:"#102B63",fontWeight:"900",letterSpacing:1.3,fontSize:12},
  splashScreen:{flex:1,width:"100%",backgroundColor:"#0A192F",alignItems:"center",justifyContent:"center"},
  splashBrandStage:{flex:1,width:"100%",alignItems:"center",justifyContent:"center",paddingHorizontal:0,paddingVertical:0},
  splashLogo:{width:"100%",height:"82%",alignSelf:"center"},
  splashIndicator:{position:"absolute",bottom:28,alignSelf:"center"},
  safeDark:{backgroundColor:"#061522"},
  safeLight:{backgroundColor:"#F3F7FA"},
  authScrollDark:{backgroundColor:"#061522"},
  authScrollLight:{backgroundColor:"#F3F7FA"},
  authTopBar:{height:34,flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:3},
  topBarSpacer:{flex:1},
  logoStage:{height:164,width:"100%",alignItems:"center",justifyContent:"center",marginBottom:2},
  titleDark:{color:"#F4F7FA"},
  titleLight:{color:"#142D42"},
  authCard:{width:"100%",borderWidth:1,borderRadius:20,padding:18,shadowColor:"#000000",shadowOpacity:.16,shadowRadius:18,shadowOffset:{width:0,height:8},elevation:5},
  authCardDark:{backgroundColor:"#0D2233",borderColor:"#29475D"},
  authCardLight:{backgroundColor:"#FFFFFF",borderColor:"#D8E2EA"},
  fieldGroup:{marginTop:12,gap:6},
  fieldLabel:{fontSize:11,fontWeight:"900",letterSpacing:.35,marginLeft:2},
  fieldLabelDark:{color:"#DCE8F5"},
  fieldLabelLight:{color:"#334155"},
  phoneIcon:{color:"#102B63",fontSize:17,fontWeight:"900",marginHorizontal:4,marginRight:8},
  buttonDisabled:{opacity:.78},
  buttonSpinner:{marginRight:1},
  orTextDark:{color:"#B8C7D5"},
  orTextLight:{color:"#64748B"},
  signupTextDark:{color:"#DCE8F5",fontSize:12},
  signupTextLight:{color:"#475569",fontSize:12},
  messageDark:{color:"#F2D99F"},
  messageLight:{color:"#8A5B00"},
  authFooter:{fontSize:10,letterSpacing:.5,textAlign:"center",marginTop:16,fontWeight:"700"},
  footerDark:{color:"#70889A"},
  footerLight:{color:"#64748B"}
});
