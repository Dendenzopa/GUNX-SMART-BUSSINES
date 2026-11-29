import React, { useEffect, useMemo, useState } from "react";
import { Image, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ImagePicker from "expo-image-picker";
import type { Product, Sale, Expense, DebtEntry } from "../domain/types";
import type { PendingSale } from "../services/offlineSales";
import { supabase } from "../lib/supabase";
import type { RefundRecord } from "../domain/money";
import { formatTZS, netProfit } from "../domain/money";

type Props = {
  language?: "sw" | "en";
  darkMode: boolean;
  onToggleTheme: () => void;
  shopId: string | null;
  sales: Sale[];
  products: Product[];
  expenses: Expense[];
  debts: DebtEntry[];
  refunds: RefundRecord[];
  refundsLoaded: boolean;
  pendingSales: PendingSale[];
  notice: string;
  online: boolean | null;
  onNavigate: (screen: "POS" | "Stock" | "Staff" | "Reports" | "Debts" | "Expenses" | "Subscription") => void;
};
type HeroMediaType = "owner_photo" | "business_logo";

function profileFromUser(user: any) {
  const identity = user?.identities?.find((item: any) => item.provider === "google")?.identity_data ?? {};
  const metadata = user?.user_metadata ?? {};
  const given = identity.given_name ?? metadata.given_name ?? "";
  const family = identity.family_name ?? metadata.family_name ?? "";
  const displayName = identity.name ?? identity.full_name ?? identity.display_name ??
    metadata.full_name ?? metadata.name ?? metadata.display_name ??
    [given, family].filter(Boolean).join(" ");
  return {
    name: typeof displayName === "string" && displayName.trim() ? displayName.trim() : (user?.email ?? "Mmiliki wa Biashara"),
    email: user?.email ?? "",
    photo: identity.picture ?? metadata.avatar_url ?? metadata.picture ?? null,
  };
}


function smoothLinePoints(points: Array<{ x: number; y: number }>) {
  if (points.length < 3) return points;
  const result = [points[0]];
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[Math.max(0, index - 1)];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[Math.min(points.length - 1, index + 2)];
    for (let step = 1; step <= 5; step += 1) {
      const t = step / 5;
      const t2 = t * t;
      const t3 = t2 * t;
      const interpolate = (a: number, b: number, d: number, e: number) =>
        0.5 * ((2 * b) + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t2 + (-a + 3 * b - 3 * d + e) * t3);
      result.push({ x: interpolate(p0.x, p1.x, p2.x, p3.x), y: interpolate(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return result;
}

export default function OwnerBusinessDashboard({ language = "sw", darkMode, onToggleTheme, shopId, sales, products, expenses, debts, refunds, refundsLoaded, pendingSales, notice, online, onNavigate }: Props) {
  const tr = (sw: string, en: string) => language === "sw" ? sw : en;
  const { width: viewportWidth } = useWindowDimensions();
  const wideScreen = viewportWidth >= 1100;
  const [businessName, setBusinessName] = useState("Biashara Yangu");
  const [ownerName, setOwnerName] = useState("Mmiliki wa Biashara");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [googlePhoto, setGooglePhoto] = useState<string | null>(null);
  const [staffCount, setStaffCount] = useState<number | null>(null);
  const [period, setPeriod] = useState<"Leo" | "Wiki">("Leo");
  const [periodMenu, setPeriodMenu] = useState(false);
  const [heroMediaType, setHeroMediaType] = useState<HeroMediaType | null>(null);
  const [heroMediaUrl, setHeroMediaUrl] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const mediaKey = "@gunx-owner-hero-media:" + (shopId ?? "local");

  useEffect(() => {
    let active = true;
    const applyProfile = (user: any) => {
      const profile = profileFromUser(user);
      if (!active) return;
      setOwnerName(profile.name);
      setOwnerEmail(profile.email);
      setGooglePhoto(profile.photo);
    };
    if (supabase) {
      supabase.auth.getSession().then(({ data }) => { if (active && data.session?.user) applyProfile(data.session.user); });
      const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user) applyProfile(session.user);
        else if (active) { setOwnerName("Mmiliki wa Biashara"); setOwnerEmail(""); setGooglePhoto(null); }
      });
      void AsyncStorage.getItem(mediaKey).then(raw => {
        if (!active || !raw) return;
        try { const saved = JSON.parse(raw); if (saved?.uri && (saved.type === "owner_photo" || saved.type === "business_logo")) { setHeroMediaUrl(saved.uri); setHeroMediaType(saved.type); } } catch {}
      }).catch(() => {});
      if (shopId) {
        supabase.from("shops").select("name,hero_media_type,hero_media_url").eq("id", shopId).maybeSingle().then(({ data }) => {
          if (!active || !data) return;
          if (data.name) setBusinessName(data.name);
          if (data.hero_media_type === "owner_photo" || data.hero_media_type === "business_logo") setHeroMediaType(data.hero_media_type);
          if (typeof data.hero_media_url === "string" && data.hero_media_url) setHeroMediaUrl(data.hero_media_url);
        });
        supabase.from("shop_members").select("user_id,role").eq("shop_id", shopId).neq("role", "owner").then(({ data, error }) => {
          if (active && !error) setStaffCount((data ?? []).length);
        });
      }
      return () => { active = false; authListener.subscription.unsubscribe(); };
    }
    return () => { active = false; };
  }, [shopId, mediaKey]);

  // Use the role-gated get_shop_sales result supplied by App so chart values match the authorized business snapshot.
  const chartSales = useMemo(() => refundsLoaded
    ? sales.filter(item => item.status !== "pending_sync" && item.status !== "voided").map(item => ({
        id: item.id, createdAt: item.createdAt, total: item.total, status: item.status
      }))
    : [], [sales, refundsLoaded]);

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todaySales = chartSales.filter(item => {
    const date = new Date(item.createdAt);
    return date >= todayStart && date <= now;
  });
  const refundAmountBetween = (start: Date, end: Date) => refundsLoaded ? refunds.filter(item => { const date = new Date(item.createdAt); return date >= start && date < end; }).reduce((sum, item) => sum + item.amount, 0) : 0;
  const lowStock = products.filter(item => item.active && item.stockQuantity <= item.reorderLevel);
  const activeProducts = products.filter(item => item.active).length;
  const stockValue = products.filter(item => item.active).reduce((sum, item) => sum + item.costPrice * item.stockQuantity, 0);
  const stockUnits = products.filter(item => item.active).reduce((sum, item) => sum + item.stockQuantity, 0);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthSales = sales.filter(item => { const date = new Date(item.createdAt); return date >= monthStart && date <= now && item.status !== "pending_sync" && item.status !== "voided"; });
  const monthExpenses = expenses.filter(item => { const date = new Date(item.expenseDate ?? item.createdAt); return date >= monthStart && date <= now; });
  const monthRefunds = refunds.filter(item => { const date = new Date(item.createdAt); return date >= monthStart && date <= now; });
  const monthProfit = refundsLoaded && (monthSales.length > 0 || monthExpenses.length > 0 || monthRefunds.length > 0) ? netProfit(monthSales, monthExpenses, monthRefunds) : null;
  const topSellingProducts = useMemo(() => {
    const totals = new Map<string, { name: string; quantity: number; revenue: number }>();
    sales.filter(item => item.status !== "pending_sync" && item.status !== "voided" && item.status !== "refunded").forEach(sale => sale.lines.forEach(line => {
      const current = totals.get(line.productId) ?? { name: line.productName, quantity: 0, revenue: 0 };
      current.quantity += line.quantity;
      current.revenue += line.lineTotal;
      totals.set(line.productId, current);
    }));
    return Array.from(totals.values()).sort((a, b) => b.quantity - a.quantity).slice(0, 5);
  }, [sales]);
  const recentSales = useMemo(() => sales.filter(item => item.status !== "pending_sync" && item.status !== "voided").slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 5), [sales]);

  const chartCurrentStart = new Date(todayStart);
  if (period === "Wiki") chartCurrentStart.setDate(chartCurrentStart.getDate() - 6);
  const chartPreviousStart = new Date(chartCurrentStart);
  chartPreviousStart.setDate(chartPreviousStart.getDate() - (period === "Leo" ? 1 : 7));
  const chartPreviousEnd = new Date(chartPreviousStart.getTime() + (now.getTime() - chartCurrentStart.getTime()));
  const currentPeriodSales = chartSales.filter(item => {
    const date = new Date(item.createdAt);
    return date >= chartCurrentStart && date <= now;
  });
  const currentPeriodBusinessSales = sales.filter(item => {
    const date = new Date(item.createdAt);
    return date >= chartCurrentStart && date <= now && item.status !== "pending_sync" && item.status !== "voided";
  });
  const currentPeriodExpenses = expenses.filter(item => { const date = new Date(item.expenseDate ?? item.createdAt); return date >= chartCurrentStart && date <= now; });
  const currentPeriodRefunds = refunds.filter(item => { const date = new Date(item.createdAt); return date >= chartCurrentStart && date <= now; });
  const currentPeriodProfit = refundsLoaded && (currentPeriodBusinessSales.length > 0 || currentPeriodExpenses.length > 0 || currentPeriodRefunds.length > 0)
    ? netProfit(currentPeriodBusinessSales, currentPeriodExpenses, currentPeriodRefunds)
    : null;
  const previousPeriodSales = chartSales.filter(item => {
    const date = new Date(item.createdAt);
    return date >= chartPreviousStart && date < chartPreviousEnd;
  });
  const chartTotal = currentPeriodSales.reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(chartCurrentStart, new Date(now.getTime() + 1));
  const previousPeriodTotal = previousPeriodSales.reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(chartPreviousStart, chartPreviousEnd);
  const changePct = previousPeriodTotal > 0
    ? ((chartTotal - previousPeriodTotal) / previousPeriodTotal) * 100
    : chartTotal > 0 ? 100 : 0;
  const trendLabel = !refundsLoaded ? tr("Inapakia historia ya refunds", "Loading refund history") : previousPeriodTotal === 0
    ? (chartTotal > 0 ? tr("Mauzo mapya", "New sales") : tr("Hakuna mauzo", "No sales"))
    : (changePct >= 0 ? "+" : "") + Math.round(changePct) + "% " + tr("dhidi ya ", "vs ") + (period === "Leo" ? tr("jana", "yesterday") : tr("wiki iliyopita", "last week"));
  const growing = changePct >= 0;
  const chartColor = growing ? "#159A70" : "#D69E0B";

  const chartPoints = useMemo(() => {
    if (period === "Leo") {
      return Array.from({ length: 6 }, (_, index) => {
        const start = new Date(todayStart);
        start.setHours(index * 4, 0, 0, 0);
        const end = new Date(start);
        end.setHours(end.getHours() + 4);
        const amount = chartSales.filter(item => {
          const date = new Date(item.createdAt);
          return date >= start && date < end && date <= now;
        }).reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(start, end);
        return { label: String(index * 4).padStart(2, "0") + ":00", amount };
      });
    }
    return Array.from({ length: 7 }, (_, index) => {
      const start = new Date(todayStart);
      start.setDate(start.getDate() - (6 - index));
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      const amount = chartSales.filter(item => {
        const date = new Date(item.createdAt);
        return date >= start && date < end && date <= now;
      }).reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(start, end);
      return { label: start.toLocaleDateString(language === "sw" ? "sw-TZ" : "en-GB", { weekday: "short" }), amount };
    });
  }, [chartSales, period, now, refunds, refundsLoaded]);

  // Daily profit uses the same confirmed sale cost snapshots, expenses and refund-cost records as reports.
  // If any required cost/refund data is incomplete, that point remains null instead of becoming a guessed zero.
  const profitChartPoints = useMemo(() => chartPoints.map((point, index) => {
    const start = new Date(todayStart);
    if (period === "Leo") start.setHours(index * 4, 0, 0, 0);
    else start.setDate(start.getDate() - (6 - index));
    const end = new Date(start);
    if (period === "Leo") end.setHours(end.getHours() + 4);
    else end.setDate(end.getDate() + 1);
    const bucketSales = sales.filter(item => {
      const date = new Date(item.createdAt);
      return date >= start && date < end && item.status !== "pending_sync" && item.status !== "voided";
    });
    const bucketExpenses = expenses.filter(item => {
      const date = new Date(item.expenseDate ?? item.createdAt);
      return date >= start && date < end;
    });
    const bucketRefunds = refunds.filter(item => {
      const date = new Date(item.createdAt);
      return date >= start && date < end;
    });
    const hasFinancialData = bucketSales.length > 0 || bucketExpenses.length > 0 || bucketRefunds.length > 0;
    return {
      label: point.label,
      amount: refundsLoaded && hasFinancialData ? netProfit(bucketSales, bucketExpenses, bucketRefunds) : null,
    };
  }), [chartPoints, sales, expenses, refunds, refundsLoaded, period, todayStart]);

  const chartValues = [
    ...chartPoints.map(point => point.amount),
    ...profitChartPoints.map(point => point.amount).filter((value): value is number => value !== null),
  ];
  const chartMin = Math.min(0, ...chartValues);
  const chartMax = Math.max(1, ...chartValues);
  const chartRange = Math.max(1, chartMax - chartMin);
  const yForValue = (value: number) => 91 - ((value - chartMin) / chartRange) * 68;
  const chartCoords = chartPoints.map((point, index) => ({
    x: 7 + index * (126 / Math.max(1, chartPoints.length - 1)),
    y: yForValue(point.amount),
  }));
  const profitChartCoords: Array<{ x: number; y: number } | null> = profitChartPoints.map((point, index) =>
    point.amount === null ? null : {
      x: 7 + index * (126 / Math.max(1, profitChartPoints.length - 1)),
      y: yForValue(point.amount),
    }
  );
  const peakIndex = chartPoints.reduce((best, point, index) =>
    point.amount > chartPoints[best].amount ? index : best, 0);

  const smoothCoords = smoothLinePoints(chartCoords);

  const pickHeroMedia = async (type: HeroMediaType) => {
    setMenuOpen(false);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setMediaBusy(true);
    try {
      let publicUrl = asset.uri;
      if (supabase && shopId) {
        const response = await fetch(asset.uri);
        const blob = await response.blob();
        const extension = (asset.mimeType?.split("/")[1] ?? "jpg").replace("jpeg", "jpg");
        const path = shopId + "/" + type + "-" + Date.now() + "." + extension;
        const { error: uploadError } = await supabase.storage.from("shop-branding").upload(path, blob, { contentType: asset.mimeType ?? "image/jpeg", upsert: true });
        if (uploadError) throw uploadError;
        publicUrl = supabase.storage.from("shop-branding").getPublicUrl(path).data.publicUrl;
        const { error: updateError } = await supabase.from("shops").update({ hero_media_type: type, hero_media_url: publicUrl }).eq("id", shopId);
        if (updateError) throw updateError;
      } else {
        await AsyncStorage.setItem(mediaKey, JSON.stringify({ type, uri: publicUrl }));
      }
      setHeroMediaType(type);
      setHeroMediaUrl(publicUrl);
    } catch (error) {
      console.warn("Unable to save business hero media", error);
    } finally { setMediaBusy(false); }
  };
  const clearHeroMedia = async () => {
    if (supabase && shopId) {
      const { error } = await supabase.from("shops").update({ hero_media_type: null, hero_media_url: null }).eq("id", shopId);
      if (error) return;
    } else {
      try { await AsyncStorage.removeItem(mediaKey); } catch {}
    }
    setHeroMediaType(null); setHeroMediaUrl(null); setMenuOpen(false);
  };

  return <View style={[s.container,darkMode&&{backgroundColor:"#081522"}]}>
    <View style={wideScreen ? s.desktopShell : undefined}>
      {wideScreen && <View style={s.sidebar}>
        <View style={s.sidebarBrand}><Text style={s.sidebarBrandMark}>GUNX</Text><Text style={s.sidebarBrandSub}>SMART BUSINESS</Text></View>
        {[
          { label: tr("Dashboard","Dashboard"), icon: "⌂", screen: null },
          { label: tr("Mauzo ya POS","POS Sales"), icon: "▤", screen: "POS" as const },
          { label: tr("Bidhaa","Products"), icon: "◇", screen: "Stock" as const },
          { label: tr("Inventory","Inventory"), icon: "▣", screen: "Stock" as const },
          { label: tr("Wafanyakazi","Employees"), icon: "♟", screen: "Staff" as const },
          { label: tr("Ripoti","Reports"), icon: "▥", screen: "Reports" as const },
          { label: tr("Madeni","Debts"), icon: "◷", screen: "Debts" as const },
          { label: tr("Gharama","Expenses"), icon: "▧", screen: "Expenses" as const },
          { label: tr("Usajili","Subscription"), icon: "☆", screen: "Subscription" as const },
        ].map(item => <Pressable key={item.label} onPress={() => { if (item.screen) onNavigate(item.screen); }} style={[s.sidebarItem, !item.screen && s.sidebarItemActive]}><Text style={[s.sidebarIcon,!item.screen&&{color:"#FFFFFF"}]}>{item.icon}</Text><Text style={[s.sidebarLabel,!item.screen&&{color:"#FFFFFF"}]}>{item.label}</Text></Pressable>)}
        <View style={s.sidebarPromo}><Text style={s.sidebarPromoTitle}>GUNX Pro</Text><Text style={s.sidebarPromoText}>{tr("Kuza biashara yako kwa ubora","Grow Your Business Smarter")}</Text><Pressable onPress={() => onNavigate("Subscription")} style={s.sidebarPromoButton}><Text style={s.sidebarPromoButtonText}>{tr("Boresha Mpango","Upgrade Plan")} ›</Text></Pressable></View>
      </View>}
      <View style={wideScreen ? s.desktopMain : undefined}>
    <View style={[s.hero,wideScreen&&s.desktopHero,darkMode&&{backgroundColor:"#081522"}]} >
      <View style={[s.topBar,wideScreen&&s.desktopTopBar]}>
        <Pressable accessibilityLabel={tr("Fungua menyu ya mmiliki", "Open owner menu")} onPress={() => setMenuOpen(true)} style={s.headerIcon}>
          <Text style={s.headerIconText}>☰</Text>
        </Pressable>
        <View style={s.topBarRight}>
          <Pressable accessibilityRole="button" accessibilityLabel={darkMode?"Washa Light Mode":"Washa Dark Mode"} onPress={onToggleTheme} style={[s.headerIcon,darkMode&&{backgroundColor:"#173D36",borderColor:"#43C99A"}]}><Text style={[s.headerIconText,darkMode&&{color:"#75E0B8"}]}>{darkMode?"☀":"☾"}</Text></Pressable>
          <Pressable accessibilityLabel={tr("Arifa za biashara", "Business notifications")} onPress={() => setNotificationsOpen(true)} style={s.headerIcon}>
            <Text style={s.headerIconText}>♧</Text>{(lowStock.length > 0 || pendingSales.length > 0) && <View style={s.notificationDot} />}
          </Pressable>
        </View>
      </View>
      <View style={[s.heroIdentity,wideScreen&&s.desktopHeroIdentity]}>
        <Pressable accessibilityLabel={tr("Badili nembo ya biashara", "Change business logo")} onPress={() => void pickHeroMedia("business_logo")} style={[s.singleLogoWrap,wideScreen&&s.desktopLogoWrap]}>
          {heroMediaUrl && (heroMediaType === "business_logo" || heroMediaType === "owner_photo") ? <Image source={{ uri: heroMediaUrl }} resizeMode="contain" style={[s.singleLogo,wideScreen&&s.desktopLogo]} /> : <View style={[s.logoEmpty,wideScreen&&s.desktopLogoEmpty]}><Text style={s.logoCamera}>▣</Text><Text style={s.logoAdd}>{tr("WEKA NEMBO","ADD YOUR LOGO")}</Text><Text style={s.logoHint}>{tr("Bonyeza hapa kuweka nembo au picha ya biashara","Tap here to add your business logo or photo")}</Text></View> }
        </Pressable>
        <Text numberOfLines={1} style={[s.businessName,darkMode&&{color:"#F4F7FA"}]}>{businessName}</Text>
        <View style={s.verifiedPill}><Text style={s.verifiedCheck}>✓</Text><Text style={s.verifiedText}>{tr("Biashara Yako","Your Business")}</Text></View>
        <Text style={s.onlineText}>{online === false ? tr("● HAINA MTANDAO","● OFFLINE") : online === true ? tr("● MTANDAONI","● ONLINE") : tr("● INAANGALIA MUUNGANISHO","● CHECKING CONNECTION")}</Text>
      </View>
      <View style={[s.ownerWelcomeBanner,wideScreen&&s.desktopOwnerBanner]}>
        <View accessibilityLabel={tr("Picha ya akaunti ya Google: ", "Google account photo: ") + ownerName} style={s.ownerAvatarPicker}>
          <View style={s.ownerWelcomeAvatar}>
            {googlePhoto ? <Image source={{ uri: googlePhoto }} style={s.ownerAvatarPhoto} /> : <Text style={s.ownerWelcomeAvatarIcon}>{(ownerName.trim()[0] || "M").toUpperCase()}</Text>}
            <View style={s.ownerCrownBadge}><Text style={s.ownerCrownBadgeText}>♛</Text></View>
          </View>
        </View>
        <View style={s.ownerWelcomeCopy}>
          <Text style={s.ownerWelcome}>{tr("Karibu Tena!","Welcome Back!")}</Text>
          <Text numberOfLines={1} style={s.ownerProfileName}>{ownerName}</Text>
          {!!ownerEmail && <Text numberOfLines={1} style={s.ownerProfileEmail}>{ownerEmail}</Text>}
          <View style={s.ownerRoleBadge}><View style={s.ownerRoleDot}/><Text style={s.ownerRoleText}>{tr("MMILIKI WA BIASHARA","BUSINESS OWNER")}</Text></View>
        </View>
      </View>
    </View>

    <View style={[s.lowerContent,wideScreen&&s.desktopLowerContent,darkMode&&{backgroundColor:"#081522"}]}>
      <View style={s.serviceGrid}>
        <Pressable onPress={() => onNavigate("POS")} style={[s.serviceTile, { backgroundColor: "#155EEF" }]}>
          <Text style={s.serviceIcon}>🛒</Text><Text style={s.serviceLabel}>{tr("Mauzo ya Leo","Today’s Sales")}</Text>
        </Pressable>
        <Pressable onPress={() => onNavigate("Stock")} style={[s.serviceTile, { backgroundColor: "#15803D" }]}>
          <Text style={s.serviceIcon}>📦</Text><Text style={s.serviceLabel}>{tr("Stock Kuu","Main Stock")}</Text>
        </Pressable>
        <Pressable onPress={() => onNavigate("Staff")} style={[s.serviceTile, { backgroundColor: "#7C3AED" }]}>
          <Text style={s.serviceIcon}>👥</Text><Text style={s.serviceLabel}>{tr("Wafanyakazi","Staff")}</Text>
        </Pressable>
        <Pressable onPress={() => onNavigate("Reports")} style={[s.serviceTile, { backgroundColor: "#D69E0B" }]}>
          <Text style={s.serviceIcon}>📄</Text><Text style={s.serviceLabel}>{tr("Ripoti","Reports")}</Text>
        </Pressable>
      </View>

      <View style={[s.summarySection,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
        <View style={s.summaryHeading}><Text style={s.summaryIcon}>▥</Text><Text style={[s.summaryTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Muhtasari wa Biashara","Business Overview")}</Text><Text style={s.summaryPeriod}>{tr("Leo", "Today")}</Text></View>
        <View style={[s.summaryGrid,wideScreen&&s.desktopSummaryGrid]}>
          <View style={[s.summaryTile,wideScreen&&s.desktopSummaryTile,s.statBlue]}><Text style={s.summaryTileIcon}>🛒</Text><Text style={s.summaryTileLabel}>{tr("Jumla ya Mauzo (Mwezi)", "Total Sales (This Month)")}</Text><Text numberOfLines={1} style={s.summaryTileValue}>{refundsLoaded ? formatTZS(monthSales.reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(monthStart, new Date(now.getTime() + 1))) : tr("Inapakia","Loading")}</Text></View>
          <View style={[s.summaryTile,wideScreen&&s.desktopSummaryTile,s.statGreen]}><Text style={s.summaryTileIcon}>📈</Text><Text style={s.summaryTileLabel}>{tr("Faida Halisi (Mwezi)", "Net Profit (This Month)")}</Text><Text numberOfLines={1} style={s.summaryTileValue}>{!refundsLoaded ? tr("Inapakia","Loading") : monthProfit === null ? "—" : formatTZS(monthProfit)}</Text></View>
          <View style={[s.summaryTile,wideScreen&&s.desktopSummaryTile,s.statGold]}><Text style={s.summaryTileIcon}>📦</Text><Text style={s.summaryTileLabel}>{tr("Bidhaa Zilizopo Stock", "Products in Stock")}</Text><Text style={s.summaryTileValue}>{stockUnits.toLocaleString("en-US")}</Text></View>
          <View style={[s.summaryTile,wideScreen&&s.desktopSummaryTile,s.statNavy]}><Text style={s.summaryTileIcon}>🧾</Text><Text style={s.summaryTileLabel}>{tr("Idadi ya Mauzo", "Total Transactions")}</Text><Text style={s.summaryTileValue}>{monthSales.length.toLocaleString("en-US")}</Text></View>
        </View>
      </View>

      <View style={[s.midSection,wideScreen&&s.desktopMidSection]}>
        <View style={[s.chartCard, s.splitCard,wideScreen&&s.desktopCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
          <View style={s.cardHeader}>
            <View style={s.chartTitleRow}><Text style={s.chartTitleIcon}>▥</Text><Text style={[s.cardTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Mauzo na Faida","Sales & Profit")}</Text></View>
            <Pressable onPress={() => setPeriodMenu(value => !value)} style={s.periodSelect}>
              <Text style={s.periodSelectText}>{period === "Leo" ? tr("Leo", "Today") : tr("Wiki", "Week")}⌄</Text>
            </Pressable>
          </View>
          {periodMenu && <View style={s.periodOptions}>
            {(["Leo", "Wiki"] as const).map(option => <Pressable key={option} onPress={() => { setPeriod(option); setPeriodMenu(false); }} style={s.periodOption}><Text style={s.periodOptionText}>{option === "Leo" ? tr("Leo","Today") : tr("Wiki","Week")}</Text></Pressable>)}
          </View>}
          <Text numberOfLines={1} style={[s.chartTotal,darkMode&&{color:"#F4F7FA"}]}>{refundsLoaded ? formatTZS(chartTotal) : tr("Inapakia","Loading")}</Text>
          <View style={s.chartLegend}>
            <View style={s.chartSeriesLegend}>
              <View style={[s.legendDot,{backgroundColor:"#2563EB"}]}/><Text style={[s.chartSubLabel,darkMode&&{color:"#F4F7FA"}]}>{tr("Mauzo","Sales")}</Text>
              <View style={[s.legendDot,{backgroundColor:"#159A70"}]}/><Text style={[s.chartSubLabel,darkMode&&{color:"#F4F7FA"}]}>{tr("Faida","Profit")}</Text>
            </View>
            <Text style={[s.trendPill, { color: chartColor }]}>{trendLabel}</Text>
          </View>
          <View style={s.chartPlot}>
            {currentPeriodSales.length === 0 && currentPeriodExpenses.length === 0 && currentPeriodRefunds.length === 0 ? <View style={s.chartEmpty}><Text style={[s.chartEmptyTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Hakuna taarifa za fedha katika kipindi hiki","No financial records for this period")}</Text><Text style={s.chartEmptyHint}>{tr("Grafu ya mauzo na faida itaonekana baada ya data halisi kuthibitishwa.","The sales and profit chart will appear when real data is confirmed.")}</Text></View> : <>
            <View style={[s.chartGridLine, { top: 22 }]} /><View style={[s.chartGridLine, { top: 57 }]} />
            <View style={s.chartYAxis}><Text style={s.axisSmall}>{formatTZS(chartMax)}</Text><Text style={s.axisSmall}>{chartMin < 0 ? formatTZS(chartMin) : "0"}</Text></View>
            {chartPoints.map((point, index) => {
              const coord = chartCoords[index];
              const zeroY = yForValue(0);
              const barTop = Math.min(zeroY, coord.y);
              const barHeight = Math.max(2, Math.abs(zeroY - coord.y));
              return <View key={"fill-" + point.label} style={[s.areaColumn, { left: coord.x - 5, top: barTop, height: barHeight, backgroundColor: chartColor }]} />;
            })}
            {smoothCoords.slice(1).map((point, index) => {
              const previous = smoothCoords[index];
              const dx = point.x - previous.x; const dy = point.y - previous.y;
              return <View key={"line-" + index} style={[s.lineSegment, { left: previous.x, top: previous.y, width: Math.sqrt(dx * dx + dy * dy), backgroundColor: chartColor, transform: [{ rotate: Math.atan2(dy, dx) * 180 / Math.PI + "deg" }] }]} />;
            })}
            {chartCoords.map((point, index) => <View key={"dot-" + index} style={[s.chartDot, { left: point.x - 3.5, top: point.y - 3.5, borderColor: chartColor }]} />)}
            <View style={[s.chartCallout, { left: Math.min(92, Math.max(4, chartCoords[peakIndex].x - 20)), borderColor: chartColor }]}><Text style={[s.chartCalloutText, { color: chartColor }]}>{formatTZS(chartPoints[peakIndex].amount)}</Text></View>
            {profitChartCoords.slice(1).map((point, index) => {
              const previous = profitChartCoords[index];
              if (!point || !previous) return null;
              const dx = point.x - previous.x; const dy = point.y - previous.y;
              return <View key={"profit-line-" + index} style={[s.lineSegment, { left: previous.x, top: previous.y, width: Math.sqrt(dx * dx + dy * dy), backgroundColor: "#159A70", transform: [{ rotate: Math.atan2(dy, dx) * 180 / Math.PI + "deg" }] }]} />;
            })}
            {profitChartCoords.map((point, index) => point ? <View key={"profit-dot-" + index} style={[s.chartDot, { left: point.x - 3.5, top: point.y - 3.5, borderColor: "#159A70" }]} /> : null)}
            </>}
          </View>
          <View style={s.chartAxis}>{chartPoints.map(point => <Text key={point.label} style={s.axisText}>{period === "Leo" ? point.label.slice(0, 2) : point.label.slice(0, 3)}</Text>)}</View>
          <Text style={s.chartFoot}>{tr("Mauzo na faida ya kipindi · Faida huonyeshwa pale gharama na refunds zinapothibitishwa","Sales and profit for this period · Profit appears when costs and refunds are verified")}</Text>
        </View>

        <View style={[s.quickCard, s.splitCard,wideScreen&&s.desktopCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
          <View style={s.quickTitleRow}><Text style={s.quickBolt}>ϟ</Text><Text style={[s.cardTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Vitendo vya Haraka","Quick Actions")}</Text></View>
          <Pressable onPress={() => onNavigate("Stock")} style={s.quickRow}><Text style={[s.quickBadge, { backgroundColor: "#16A34A" }]}>＋</Text><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>{tr("Ongeza Bidhaa","Add Product")}</Text><Text style={s.chevron}>›</Text></Pressable>
          <Pressable onPress={() => onNavigate("Staff")} style={s.quickRow}><Text style={[s.quickBadge, { backgroundColor: "#2563EB" }]}>♟</Text><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>{tr("Ongeza Mfanyakazi","Add Staff Member")}</Text><Text style={s.chevron}>›</Text></Pressable>
          <Pressable onPress={() => onNavigate("Reports")} style={s.quickRow}><Text style={[s.quickBadge, { backgroundColor: "#D69E0B" }]}>▥</Text><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>{tr("Angalia Ripoti","View Reports")}</Text><Text style={s.chevron}>›</Text></Pressable>
          <Pressable onPress={() => onNavigate("Stock")} style={s.quickRow}><Text style={[s.quickBadge, { backgroundColor: "#2563EB" }]}>↓</Text><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>{tr("Dhibiti Stock","Manage Stock")}</Text><Text style={s.chevron}>›</Text></Pressable>
        </View>
      </View>

      <View style={[s.midSection,wideScreen&&s.desktopMidSection]}>
        <View style={[s.quickCard,s.splitCard,wideScreen&&s.desktopCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
          <View style={s.quickTitleRow}><Text style={s.quickBolt}>🏆</Text><Text style={[s.cardTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Bidhaa Zinazouzwa Zaidi","Top Selling Products")}</Text><Pressable onPress={() => onNavigate("Stock")}><Text style={s.alertLink}>{tr("Zote →","View All →")}</Text></Pressable></View>
          {topSellingProducts.length === 0 ? <Text style={[s.chartEmptyHint,darkMode&&{color:"#C1CED8"}]}>{tr("Hakuna mauzo yaliyothibitishwa bado.","No confirmed sales yet.")}</Text> : topSellingProducts.map((item,index)=><View key={item.name+index} style={s.quickRow}><Text style={[s.quickBadge,{backgroundColor:"#E8EEF5",color:"#0B1F4A",fontSize:16}]}>{index+1}</Text><Text numberOfLines={1} style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>{item.name}</Text><Text style={[s.quickQty,darkMode&&{color:"#F4F7FA"}]}>{item.quantity} {tr("pcs","pcs")}</Text><Text style={[s.quickPrice,darkMode&&{color:"#F4F7FA"}]}>{formatTZS(item.revenue)}</Text></View>)}
        </View>
        <View style={[s.quickCard,s.splitCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
          <View style={s.quickTitleRow}><Text style={s.quickBolt}>⚡</Text><Text style={[s.cardTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Shughuli za Hivi Karibuni za POS","Recent POS Activities")}</Text><Pressable onPress={() => onNavigate("Reports")}><Text style={s.alertLink}>{tr("Zote →","View All →")}</Text></Pressable></View>
          {recentSales.length === 0 ? <Text style={[s.chartEmptyHint,darkMode&&{color:"#C1CED8"}]}>{tr("Hakuna shughuli za POS bado.","No POS activity yet.")}</Text> : recentSales.map(sale=><View key={sale.id} style={s.quickRow}><Text style={[s.quickBadge,{backgroundColor:"#DCFCE7",color:"#15803D",fontSize:20}]}>🛒</Text><View style={{flex:1,minWidth:0}}><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>{tr("Mauzo ","Sale ")}#{sale.receiptNumber}</Text><Text style={[s.chartSubLabel,darkMode&&{color:"#C1CED8"}]}>{new Date(sale.createdAt).toLocaleTimeString(language==="sw"?"sw-TZ":"en-GB",{hour:"2-digit",minute:"2-digit"})}</Text></View><Text style={[s.quickPrice,darkMode&&{color:"#F4F7FA"}]}>{formatTZS(sale.total)}</Text></View>)}
        </View>
      </View>
      <View style={[s.systemCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
        <View style={s.systemHeading}><Text style={s.systemBell}>♧</Text><Text style={[s.cardTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Taarifa za Mfumo","System Notices")}</Text></View>
        {lowStock.length > 0 && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#F59E0B"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>{lowStock.length} {tr("bidhaa zinahitaji kuongezewa stock","products need restocking")}</Text><Text style={s.chevron}>›</Text></View>}
        {pendingSales.length > 0 && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#2563EB"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>{pendingSales.length} {tr("mauzo yanasubiri kusawazishwa","sales are waiting to sync")}</Text><Text style={s.chevron}>›</Text></View>}
        {online === false && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#EA580C"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>{tr("Hakuna muunganisho wa intaneti kwa sasa", "No internet connection at the moment")}</Text><Text style={s.chevron}>›</Text></View>}
        {lowStock.length === 0 && pendingSales.length === 0 && online !== false && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#16A34A"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>{tr("Biashara yako iko tayari — hakuna tahadhari mpya", "Your business is ready — no new alerts")}</Text><Text style={s.chevron}>›</Text></View>}
        {!!notice && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#7C3AED"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>{notice}</Text><Text style={s.chevron}>›</Text></View>}
      </View>
      {lowStock.length > 0 && <View style={s.stockAlert}>
        <Text style={s.alertTitle}>{tr("Tahadhari ya Stock", "Stock Alert")} · {lowStock.length}</Text>
        {lowStock.slice(0, 3).map(item => <Text key={item.id} style={s.alertText}>{item.name} — {item.stockQuantity} {item.unit}</Text>)}
        <Pressable onPress={() => onNavigate("Stock")}><Text style={s.alertLink}>{tr("Fungua Stock →", "Open Stock →")}</Text></Pressable>
      </View>}
      <View style={[s.footer,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}><View style={s.footerCopy}><Text style={[s.footerName,darkMode&&{color:"#F4F7FA"}]}>{businessName}</Text><Text style={s.footerTag}>{tr("Biashara Bora, Mustakabali Bora", "Smart Business Better Future")}</Text><Text style={s.footerPrivacy}>{tr("Biashara Yako, Data Yako, Faragha Yako.", "Your Business, Your Data, Your Privacy.")}</Text></View><Text style={s.footerValue}>{formatTZS(stockValue)}</Text></View>
      <View style={[s.goalCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
        <View style={s.goalHeading}><Text style={s.goalIcon}>◎</Text><Text style={[s.goalTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Malengo ya Biashara", "Business Goals")}</Text></View>
        <Text style={[s.goalMessage,darkMode&&{color:"#F4F7FA"}]}>{tr("Pamoja Tunaijenga Biashara Yako", "Together, We Build Your Business")}</Text>
        <View style={s.goalBottom}>
          <Pressable onPress={() => onNavigate("Reports")} style={s.goalButton}><Text style={s.goalButtonText}>{tr("Anza Sasa →", "Get Started →")}</Text></Pressable>
          <View style={s.goalChart} accessibilityLabel="Grafu ya ukuaji wa biashara">
            {chartPoints.slice(-4).map((point, index) => (
              <View key={point.label} style={[s.goalBar, {
                height: Math.max(8, (point.amount / chartMax) * 62),
                backgroundColor: ["#2563EB", "#1D8CE0", "#16A085", "#16A34A"][index]
              }]} />
            ))}
            <Text style={s.goalArrow}>↗</Text>
          </View>
        </View>
      </View>
    </View>
      </View>
    </View>

    <Modal visible={menuOpen} transparent animationType="slide" onRequestClose={() => setMenuOpen(false)}>
      <Pressable style={s.modalBackdrop} onPress={() => setMenuOpen(false)}>
        <Pressable style={[s.drawer,darkMode&&{backgroundColor:"#102438",borderColor:"#2B4B61"}]} onPress={() => {}}>
          <View style={s.drawerHandle} /><View style={s.drawerHeader}><Text style={[s.drawerTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Menyu ya Mmiliki", "Owner Menu")}</Text><Pressable onPress={() => setMenuOpen(false)}><Text style={s.closeText}>✕</Text></Pressable></View>
          <Text style={[s.drawerBusiness,darkMode&&{color:"#F4F7FA"}]}>{businessName}</Text><Text style={[s.drawerSection,darkMode&&{color:"#F4F7FA"}]}>{tr("NEMBO YA BIASHARA", "BUSINESS BRANDING")}</Text>
          
          <Pressable style={s.drawerRow} disabled={mediaBusy} onPress={() => void pickHeroMedia("business_logo")}><Text style={[s.drawerRowText,darkMode&&{color:"#F4F7FA"}]}>{tr("Weka logo ya biashara", "Set business logo")}</Text><Text style={s.drawerChevron}>›</Text></Pressable>
          <Pressable style={s.drawerRow} disabled={mediaBusy} onPress={() => void pickHeroMedia("owner_photo")}><Text style={[s.drawerRowText,darkMode&&{color:"#F4F7FA"}]}>{tr("Weka picha ya mmiliki", "Set Owner Photo")}</Text><Text style={s.drawerChevron}>›</Text></Pressable>
          {!!heroMediaUrl && <Pressable style={s.drawerRow} onPress={() => void clearHeroMedia()}><Text style={[s.drawerRowText,darkMode&&{color:"#F4F7FA"}]}>{tr("Ondoa logo/picha", "Remove logo/image")}</Text><Text style={s.drawerChevron}>›</Text></Pressable>}
          <Text style={s.drawerFoot}>{mediaBusy ? tr("Inahifadhi picha...", "Saving image...") : tr("Picha huhifadhiwa kwenye mipangilio ya biashara.", "Images are saved in business settings.")}</Text>
        </Pressable>
      </Pressable>
    </Modal>
    <Modal visible={notificationsOpen} transparent animationType="fade" onRequestClose={() => setNotificationsOpen(false)}>
      <Pressable style={s.modalBackdrop} onPress={() => setNotificationsOpen(false)}>
        <Pressable style={[s.notificationPanel,darkMode&&{backgroundColor:"#102438",borderColor:"#2B4B61"}]} onPress={() => {}}>
          <View style={s.drawerHeader}><Text style={[s.drawerTitle,darkMode&&{color:"#F4F7FA"}]}>{tr("Arifa za Biashara", "Business Notifications")}</Text><Pressable onPress={() => setNotificationsOpen(false)}><Text style={s.closeText}>✕</Text></Pressable></View>
          {lowStock.length === 0 && pendingSales.length === 0 && !notice ? <Text style={[s.emptyNotice,darkMode&&{color:"#F4F7FA"}]}>{tr("Hakuna arifa mpya kwa sasa.", "No new notifications.")}</Text> : <>
            {lowStock.length > 0 && <Pressable onPress={() => { setNotificationsOpen(false); onNavigate("Stock"); }} style={[s.noticeRow,darkMode&&{backgroundColor:"#173247",borderColor:"#2B4B61"}]}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>{tr("Stock inakaribia kuisha", "Stock is running low")}</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{lowStock.length} {tr("bidhaa ziko chini ya kiwango cha kuagiza.", "products are below the reorder level.")}</Text></Pressable>}
            {pendingSales.length > 0 && <View style={[s.noticeRow,darkMode&&{backgroundColor:"#173247",borderColor:"#2B4B61"}]}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>{tr("Mauzo yanasubiri kusawazishwa", "Sales waiting to sync")}</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{pendingSales.length} {tr("mauzo yanasubiri muunganisho wa mtandao.", "sales are waiting for an internet connection.")}</Text></View>}
            {!!notice && <View style={s.noticeRow}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>{tr("Taarifa ya mfumo", "System Notice")}</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{notice}</Text></View>}
          </>}
        </Pressable>
      </Pressable>
    </Modal>
  </View>;
}

const s = StyleSheet.create({
  desktopShell: { flex: 1, flexDirection: "row", alignItems: "stretch", backgroundColor: "#F3F6FC", minHeight: "100%" },
  desktopMain: { flex: 1, minWidth: 0, backgroundColor: "#F3F6FC" },
  desktopHero: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#E5EAF2", flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 96, gap: 14 },
  desktopTopBar: { width: 90, minHeight: 42, flex: 0, justifyContent: "center" },
  desktopLogoWrap: { width: 72, height: 62, flex: 0 },
  desktopLogo: { width: 72, height: 62 },
  desktopLogoEmpty: { width: 72, height: 62, borderRadius: 10, borderWidth: 1 },
  desktopHeroIdentity: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-start", marginTop: 0, gap: 12, minWidth: 0 },
  desktopOwnerBanner: { flex: 0, minHeight: 70, padding: 8, marginTop: 0, marginBottom: 0, borderRadius: 14, gap: 8 },

  desktopLowerContent: { paddingHorizontal: 18, paddingTop: 16, gap: 14 },
  desktopSummaryGrid: { flexWrap: "nowrap", gap: 12 },
  desktopSummaryTile: { flex: 1, width: undefined, minHeight: 150 },
  desktopMidSection: { flexDirection: "row", alignItems: "stretch", gap: 14 },
  desktopCard: { flex: 1, width: undefined, minWidth: 0 },
  sidebar: { width: 238, backgroundColor: "#061B42", paddingHorizontal: 14, paddingTop: 20, paddingBottom: 16, minHeight: "100%", justifyContent: "flex-start" },
  sidebarBrand: { minHeight: 150, alignItems: "center", justifyContent: "center", borderBottomWidth: 1, borderBottomColor: "#25416B", marginBottom: 16 },
  sidebarBrandMark: { color: "#FFFFFF", fontSize: 36, fontWeight: "900", letterSpacing: 2 },
  sidebarBrandSub: { color: "#E8C34E", fontSize: 12, fontWeight: "900", letterSpacing: 1.2, marginTop: 2 },
  sidebarItem: { minHeight: 49, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 12, marginBottom: 4 },
  sidebarItemActive: { backgroundColor: "#078C56", borderLeftWidth: 4, borderLeftColor: "#F2C500" },
  sidebarIcon: { color: "#F2F6FC", fontSize: 23, width: 27, textAlign: "center" },
  sidebarLabel: { color: "#E7EEF9", fontSize: 14, fontWeight: "800" },
  sidebarPromo: { marginTop: 30, borderWidth: 1, borderColor: "#CDAF49", borderRadius: 15, padding: 13, backgroundColor: "#102A55" },
  sidebarPromoTitle: { color: "#F5D34E", fontSize: 19, fontWeight: "900", textAlign: "center" },
  sidebarPromoText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700", textAlign: "center", marginTop: 7 },
  sidebarPromoButton: { backgroundColor: "#F2C94C", borderRadius: 18, paddingVertical: 9, marginTop: 12 },
  sidebarPromoButtonText: { color: "#09234C", fontWeight: "900", textAlign: "center", fontSize: 12 },
  container: { backgroundColor: "#FFFFFF", paddingBottom: 20, gap: 0 },
  hero: { backgroundColor: "#FFFFFF", paddingHorizontal: 13, paddingTop: 4, paddingBottom: 15 },
  topBar: { flexDirection: "row", flexWrap: "nowrap", alignItems: "center", justifyContent: "space-between", minHeight: 44, gap: 5 },
  topBarRight: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 9, flex: 1, minWidth: 0 },
  ownerWelcomeBanner: { flexDirection: "row", alignItems: "center", gap: 16, padding: 19, minHeight: 142, borderRadius: 22, borderWidth: 1.5, borderColor: "#C6A64A", backgroundColor: "#102A4C", marginTop: 12, marginBottom: 4, elevation: 4, shadowColor: "#102A4C", shadowOpacity: 0.2, shadowRadius: 9, shadowOffset: { width: 0, height: 4 } },
  ownerAvatarPicker: { position: "relative" },
  ownerAvatarPhoto: { width: 76, height: 76, borderRadius: 38 },
  ownerWelcomeAvatar: { width: 82, height: 82, borderRadius: 41, overflow: "visible", backgroundColor: "#173F70", borderWidth: 3, borderColor: "#D8B65A", alignItems: "center", justifyContent: "center" },
  ownerWelcomeAvatarIcon: { color: "#FFFFFF", fontSize: 34, fontWeight: "900" },
  ownerCrownBadge: { position: "absolute", top: -5, right: -5, width: 25, height: 25, borderRadius: 13, backgroundColor: "#EAB308", borderWidth: 2, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  ownerCrownBadgeText: { color: "#0F172A", fontSize: 18, fontWeight: "900" },
  ownerWelcomeCopy: { flex: 1, minWidth: 0 },
  ownerWelcome: { color: "#E9C96D", fontSize: 17, fontWeight: "900", letterSpacing: 0.5 },
  ownerProfileName: { color: "#FFFFFF", fontSize: 21, fontWeight: "900", marginTop: 4, letterSpacing: 0.2 },
  ownerProfileEmail: { color: "#DCE8F5", fontSize: 11, marginTop: 3 },
  ownerRoleBadge: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, backgroundColor: "#0B6B55", borderColor: "#41D5A2", borderWidth: 1, borderRadius: 20, paddingHorizontal: 13, paddingVertical: 6, marginTop: 9 },
  ownerRoleDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#4ADE80" },
  ownerRoleText: { color: "#D9FFEF", fontSize: 13, fontWeight: "900", letterSpacing: 1.1 },
  googleProfile: { flexDirection: "row", alignItems: "center", gap: 7, maxWidth: 190, minWidth: 0 },
  googleAvatar: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: "#D7B56D", backgroundColor: "#E2E8F0" },
  googleAvatarFallback: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: "#D7B56D", backgroundColor: "#102438", alignItems: "center", justifyContent: "center" },
  googleAvatarInitial: { color: "#F2D99F", fontSize: 16, fontWeight: "900" },
  googleProfileCopy: { flexShrink: 1, minWidth: 0 },
  googleProfileName: { color: "#0B1F4A", fontSize: 11, fontWeight: "900" },
  googleProfileEmail: { color: "#64748B", fontSize: 8, marginTop: 1 },
  
  
  
  
  
  
  
  brandLogo: { width: 190, height: 110 },
  headerIcon: { width: 34, height: 34, borderRadius: 18, backgroundColor: "#EFF6FF", borderWidth: 1, borderColor: "#DBEAFE", alignItems: "center", justifyContent: "center" },
  headerIconText: { color: "#0B1F4A", fontSize: 22, fontWeight: "900" },
  notificationDot: { position: "absolute", right: 4, top: 4, width: 7, height: 7, borderRadius: 4, backgroundColor: "#FACC15", borderWidth: 1, borderColor: "#FFFFFF" },
  heroIdentity: { flexDirection: "column", alignItems: "center", marginTop: 0, gap: 5 },
  singleLogoWrap: { width: "100%", height: 250, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  logoEmpty: { width: "100%", height: 250, alignItems: "center", justifyContent: "center", backgroundColor: "#F8FAFC", borderWidth: 2, borderStyle: "dashed", borderColor: "#94A3B8", borderRadius: 16 },
  logoCamera: { color: "#64748B", fontSize: 52, fontWeight: "800" },
  logoAdd: { color: "#0B1F4A", fontSize: 18, fontWeight: "900", letterSpacing: 1, marginTop: 10 },
  logoHint: { color: "#64748B", fontSize: 11, marginTop: 6 },
  singleLogo: { width: "100%", height: 250 },
  logoUploadBanner: { width: "100%", minHeight: 82, flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 13, borderWidth: 1, borderStyle: "dashed", borderColor: "#60A5FA", backgroundColor: "#FFFFFF" },
  logoPreview: { width: 58, height: 58, borderRadius: 10, backgroundColor: "#DBEAFE", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  logoUploadCopy: { flex: 1, minWidth: 0 },
  logoUploadTitle: { color: "#0B1F4A", fontSize: 14, fontWeight: "900" },
  logoUploadSubtitle: { color: "#475569", fontSize: 9, marginTop: 2 },
  heroCopy: { flex: 1 },
  ownerEmailText: { color: "#CBD5E1", fontSize: 8, marginTop: 2 },
  verifiedPill: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", backgroundColor: "#15803D", borderRadius: 20, paddingHorizontal: 7, paddingVertical: 3, marginTop: 5, gap: 4 },
  verifiedCheck: { color: "#15803D", backgroundColor: "#FFFFFF", width: 13, height: 13, borderRadius: 7, textAlign: "center", fontSize: 9, fontWeight: "900", overflow: "hidden" },
  verifiedText: { color: "#FFFFFF", fontSize: 8, fontWeight: "900" },
  businessName: { color: "#0B1F4A", fontSize: 20, fontWeight: "900" },
  heroTag: { color: "#E0F2FE", fontSize: 10, fontWeight: "800", marginTop: 4 },
  onlineText: { color: "#15803D", fontSize: 9, fontWeight: "900", marginTop: 7 },
  heroMedia: { width: 76, height: 76, borderRadius: 15, borderWidth: 2, borderColor: "#F2D99F", backgroundColor: "#075985", alignItems: "center", justifyContent: "center" },
  heroImage: { width: 72, height: 72, borderRadius: 13 },
  heroPlaceholder: { color: "#155EEF", fontSize: 27, fontWeight: "900" },
  cameraBadge: { position: "absolute", right: -5, bottom: -5, width: 21, height: 21, borderRadius: 11, backgroundColor: "#15803D", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#FFFFFF" },
  cameraBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  lowerContent: { backgroundColor: "#FFFFFF", paddingHorizontal: 11, paddingTop: 13, gap: 12 },
  serviceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "space-between" },
  serviceTile: { width: "48%", aspectRatio: 1.35, borderRadius: 11, paddingHorizontal: 8, paddingVertical: 6, justifyContent: "center", alignItems: "center", elevation: 2 },
  serviceIcon: { color: "#FFFFFF", fontSize: 68, fontWeight: "900" },
  serviceLabel: { color: "#FFFFFF", fontSize: 15, fontWeight: "900", marginTop: 5, textAlign: "center" },
  
  summarySection: { gap: 8 },
  summaryHeading: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: "#FFFFFF", paddingHorizontal: 2, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: "#E2E8F0" },
  summaryIcon: { color: "#155EEF", fontSize: 40, fontWeight: "900" },
  summaryTitle: { color: "#0B1F4A", fontSize: 14, fontWeight: "900", flex: 1 },
  summaryPeriod: { color: "#155EEF", backgroundColor: "#FFFFFF", borderRadius: 14, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 4, fontSize: 9, fontWeight: "900" },
  summaryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "space-between" },
  summaryTile: { width: "48%", minHeight: 112, backgroundColor: "#F0F7FF", borderRadius: 10, borderWidth: 1, borderColor: "#DBEAFE", padding: 10, justifyContent: "center" },
  statBlue:{backgroundColor:"#0B2B66",borderColor:"#1E40AF"}, statGreen:{backgroundColor:"#087A35",borderColor:"#16A34A"}, statGold:{backgroundColor:"#D99A00",borderColor:"#EAB308"}, statNavy:{backgroundColor:"#123D75",borderColor:"#1D4ED8"},
  quickQty:{color:"#334155",fontSize:10,fontWeight:"800"}, quickPrice:{color:"#0B1F4A",fontSize:10,fontWeight:"900"},
  summaryTileIcon: { fontSize: 54 },
  summaryTileLabel: { color: "#FFFFFF", fontSize: 12, fontWeight: "800", marginTop: 3 },
  summaryTileValue: { color: "#FFFFFF", fontSize: 17, fontWeight: "900", marginTop: 3 },
  systemCard: { backgroundColor: "#FFFFFF", borderRadius: 13, padding: 11, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1, gap: 2 },
  systemHeading: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 3 },
  systemBell: { color: "#155EEF", fontSize: 42, fontWeight: "900" },
  systemRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
  systemDot: { width: 8, height: 8, borderRadius: 5 },
  systemText: { flex: 1, color: "#334155", fontSize: 13, fontWeight: "700" },
  midSection: { flexDirection: "column", alignItems: "stretch", gap: 10 },
  splitCard: { width: "100%", minWidth: 0 },
  chartCard: { backgroundColor: "#FFFFFF", borderRadius: 13, padding: 9, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1 },
  quickCard: { backgroundColor: "#FFFFFF", borderRadius: 13, padding: 9, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1 },
  cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 3 },
  cardTitle: { color: "#0B1F4A", fontSize: 14, fontWeight: "900", flexShrink: 1 },
  chartTitleRow: { flexDirection: "row", alignItems: "center", gap: 4, flex: 1 },
  chartTitleIcon: { color: "#0B1F4A", fontSize: 34, fontWeight: "900" },
  quickTitleRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 2 },
  quickBolt: { color: "#D69E0B", fontSize: 38, fontWeight: "900" },
  periodSelect: { backgroundColor: "#EFF6FF", paddingHorizontal: 7, paddingVertical: 5, borderRadius: 7 },
  periodSelectText: { color: "#155EEF", fontSize: 9, fontWeight: "900" },
  periodOptions: { position: "absolute", zIndex: 5, right: 8, top: 35, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DBEAFE", borderRadius: 7, elevation: 4 },
  periodOption: { paddingHorizontal: 12, paddingVertical: 7 },
  periodOptionText: { color: "#0B1F4A", fontSize: 10, fontWeight: "800" },
  chartTotal: { color: "#0B1F4A", fontSize: 13, fontWeight: "900", marginTop: 8 },
  chartLegend: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 3, marginTop: 2 },
  chartSeriesLegend: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  chartSubLabel: { color: "#64748B", fontSize: 8 },
  trendPill: { fontSize: 7, fontWeight: "900" },
  chartEmpty: { flex: 1, minHeight: 125, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  chartEmptyTitle: { color: "#142D42", fontSize: 13, fontWeight: "900", textAlign: "center" },
  chartEmptyHint: { color: "#8194A5", fontSize: 11, textAlign: "center", marginTop: 6 },
  chartPlot: { height: 105, marginTop: 7, position: "relative", overflow: "hidden" },
  chartGridLine: { position: "absolute", left: 0, right: 0, borderTopWidth: 1, borderColor: "#E8EEF5", borderStyle: "dashed" },
  chartYAxis: { position: "absolute", left: 0, top: 0, bottom: 0, justifyContent: "space-between", zIndex: 3 },
  axisSmall: { color: "#94A3B8", fontSize: 7 },
  areaColumn: { position: "absolute", width: 21, opacity: 0.13, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  lineSegment: { position: "absolute", height: 2.5, borderRadius: 3, zIndex: 2 },
  chartDot: { position: "absolute", width: 7, height: 7, borderRadius: 4, backgroundColor: "#FFFFFF", borderWidth: 2, zIndex: 3 },
  chartCallout: { position: "absolute", top: 1, backgroundColor: "#FFFFFF", borderWidth: 1, borderRadius: 8, paddingHorizontal: 4, paddingVertical: 2, zIndex: 4 },
  chartCalloutText: { fontSize: 7, fontWeight: "900" },
  chartAxis: { flexDirection: "row", justifyContent: "space-between", paddingLeft: 12 },
  axisText: { color: "#64748B", fontSize: 7 },
  chartFoot: { color: "#94A3B8", fontSize: 7, marginTop: 6 },
  quickRow: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
  quickBadge: { width: 68, height: 68, borderRadius: 34, color: "#FFFFFF", fontSize: 44, fontWeight: "900", textAlign: "center", textAlignVertical: "center", overflow: "hidden" },
  quickLabel: { flex: 1, color: "#243B53", fontSize: 14, fontWeight: "800" },
  chevron: { color: "#94A3B8", fontSize: 16 },
  stockAlert: { backgroundColor: "#FFF8E8", borderColor: "#F4D58A", borderWidth: 1, borderRadius: 12, padding: 12 },
  alertTitle: { color: "#8A5A00", fontSize: 12, fontWeight: "900", marginBottom: 5 },
  alertText: { color: "#5B4826", fontSize: 11, paddingVertical: 3 },
  alertLink: { color: "#8A5A00", fontSize: 11, fontWeight: "900", marginTop: 5 },
  bottomNav: { flexDirection: "row", gap: 7, justifyContent: "space-between" },
  bottomNavItem: { flex: 1, minWidth: 0, minHeight: 94, borderRadius: 11, alignItems: "center", justifyContent: "center", paddingVertical: 7, paddingHorizontal: 3, elevation: 2 },
  bottomNavIcon: { color: "#FFFFFF", fontSize: 54 },
  bottomNavLabel: { color: "#FFFFFF", fontSize: 13, fontWeight: "900", textAlign: "center", marginTop: 3 },
  footer: { backgroundColor: "#FFFFFF", borderRadius: 12, padding: 11, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#E2E8F0" },
  footerLogo: { color: "#F2D99F", fontSize: 23, fontWeight: "900" },
  footerCopy: { flex: 1 },
  footerName: { color: "#0B1F4A", fontSize: 11, fontWeight: "900" },
  footerTag: { color: "#D7B56D", fontSize: 8, marginTop: 3 },
  footerValue: { color: "#F2D99F", fontSize: 9, fontWeight: "900" },
  goalCard: { width: "100%", backgroundColor: "#FFFFFF", borderRadius: 16, padding: 15, borderWidth: 1, borderColor: "#BFDBFE", elevation: 3, overflow: "hidden" },
  goalHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  goalIcon: { color: "#155EEF", fontSize: 50, fontWeight: "900" },
  goalTitle: { color: "#0B1F4A", fontSize: 15, fontWeight: "900" },
  goalMessage: { color: "#0B1F4A", fontSize: 17, fontWeight: "900", marginTop: 9 },
  goalBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12, minHeight: 76 },
  goalButton: { backgroundColor: "#159A70", borderRadius: 22, paddingHorizontal: 19, paddingVertical: 10, elevation: 2 },
  goalButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  goalChart: { flexDirection: "row", alignItems: "flex-end", gap: 6, height: 72, paddingRight: 15 },
  goalBar: { width: 13, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  goalArrow: { position: "absolute", right: -2, top: -2, color: "#159A70", fontSize: 50, fontWeight: "900" },
  footerPrivacy: { color: "#64748B", fontSize: 7, marginTop: 3 },

  notice: { color: "#166534", backgroundColor: "#DCFCE7", padding: 10, borderRadius: 9, fontSize: 10 },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(5,15,35,0.58)" },
  drawer: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 23, borderTopRightRadius: 23, padding: 19, paddingBottom: 30, borderTopWidth: 3, borderColor: "#D7B56D" },
  drawerHandle: { width: 42, height: 5, borderRadius: 4, backgroundColor: "#CBD5E1", alignSelf: "center", marginBottom: 17 },
  drawerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  drawerTitle: { color: "#0B1F4A", fontSize: 19, fontWeight: "900" },
  closeText: { color: "#334155", fontSize: 17, fontWeight: "900" },
  drawerBusiness: { color: "#64748B", fontSize: 12, fontWeight: "700", marginTop: 5, marginBottom: 15 },
  drawerSection: { color: "#64748B", fontSize: 10, fontWeight: "900", letterSpacing: 1.1, marginTop: 9, marginBottom: 4 },
  drawerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: "#EEF2F7" },
  drawerRowText: { color: "#243B53", fontSize: 13, fontWeight: "800" },
  drawerChevron: { color: "#94A3B8", fontSize: 21 },
  drawerFoot: { color: "#8A6415", fontSize: 10, fontWeight: "800", textAlign: "center", marginTop: 17 },
  notificationPanel: { backgroundColor: "#FFFFFF", margin: 18, borderRadius: 18, padding: 17, borderTopWidth: 3, borderColor: "#D7B56D" },
  noticeRow: { backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 11, padding: 12, marginTop: 10 },
  noticeHeading: { color: "#0B1F4A", fontSize: 13, fontWeight: "900" },
  noticeBody: { color: "#475569", fontSize: 12, lineHeight: 18, marginTop: 4 },
  emptyNotice: { color: "#64748B", fontSize: 13, paddingVertical: 22, textAlign: "center" },
});
