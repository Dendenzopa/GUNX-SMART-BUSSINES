import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Modal, Pressable as NativePressable, StyleSheet, View } from "react-native";
import LocalizedPressable from "./LocalizedPressable";
import BusinessBrandBlock from "./BusinessBrandBlock";
const Pressable = LocalizedPressable;
import LocalizedText from "./LocalizedText";
const Text = LocalizedText;
import type { Product, Sale, Expense, DebtEntry } from "../domain/types";
import type { PendingSale } from "../services/offlineSales";
import { supabase } from "../lib/supabase";
import type { RefundRecord } from "../domain/money";
import { formatTZS } from "../domain/money";

type Props = {
  darkMode: boolean;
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
  onNavigate: (screen: "POS" | "Stock" | "Staff" | "Reports" | "Debts" | "Expenses" | "Subscription" | "Settings") => void;
};
type HeroMediaType = "owner_photo" | "business_logo";
type ChartSale = { id: string; createdAt: string; total: number; status: string };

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


export default function OwnerBusinessDashboard({ darkMode, shopId, sales, products, debts, refunds, refundsLoaded, pendingSales, notice, online, onNavigate }: Props) {
  const [businessName, setBusinessName] = useState("Biashara Yangu");
  const [ownerName, setOwnerName] = useState("Mmiliki wa Biashara");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [googlePhoto, setGooglePhoto] = useState<string | null>(null);
  const [heroMediaType, setHeroMediaType] = useState<HeroMediaType | null>(null);
  const [heroMediaUrl, setHeroMediaUrl] = useState<string | null>(null);
  const [chartLiveSales, setChartLiveSales] = useState<ChartSale[]>([]);
  const [chartSalesLoading, setChartSalesLoading] = useState(true);
  const [lineChartWidth, setLineChartWidth] = useState(0);
  const [salesPeriod, setSalesPeriod] = useState<"day" | "week" | "month" | "year">("week");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [dashboardWidth, setDashboardWidth] = useState(0);
  const isLandscapeDashboard = dashboardWidth >= 900;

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
      if (shopId) {
        supabase.from("shops").select("name,hero_media_type,hero_media_url").eq("id", shopId).maybeSingle().then(({ data }) => {
          if (!active || !data) return;
          if (data.name) setBusinessName(data.name);
          if (data.hero_media_type === "owner_photo" || data.hero_media_type === "business_logo") setHeroMediaType(data.hero_media_type);
          if (typeof data.hero_media_url === "string" && data.hero_media_url) setHeroMediaUrl(data.hero_media_url);
        });
      }
      return () => { active = false; authListener.subscription.unsubscribe(); };
    }
    return () => { active = false; };
  }, [shopId]);

  useEffect(() => {
    if (!supabase || !shopId) { setChartLiveSales([]); setChartSalesLoading(false); return; }
    let active = true;
    setChartLiveSales([]);
    setChartSalesLoading(true);
    const loadChartSales = async () => {
      const since = new Date(Date.now() - 800 * 24 * 60 * 60 * 1000).toISOString();
      const pageSize = 500;
      const rows: any[] = [];
      let offset = 0;
      while (active) {
        const { data, error } = await supabase!.from("sales")
          .select("id,created_at,total,status")
          .eq("shop_id", shopId)
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (!active) return;
        if (error || !data) { setChartSalesLoading(false); return; }
        rows.push(...data);
        if (data.length < pageSize) break;
        offset += pageSize;
      }
      if (active) {
        setChartLiveSales(rows.map((row: any) => ({
          id: row.id, createdAt: row.created_at, total: Number(row.total), status: row.status
        })));
        setChartSalesLoading(false);
      }
    };
    void loadChartSales();
    const channel = supabase.channel("owner-sales-chart-" + shopId)
      .on("postgres_changes", { event: "*", schema: "public", table: "sales", filter: "shop_id=eq." + shopId }, () => { void loadChartSales(); })
      .subscribe();
    return () => { active = false; void supabase!.removeChannel(channel); };
  }, [shopId]);

  const chartSales = useMemo(() => {
    const merged = new Map<string, ChartSale>();
    sales.forEach(item => merged.set(item.id, { id: item.id, createdAt: item.createdAt, total: item.total, status: item.status }));
    chartLiveSales.forEach(item => merged.set(item.id, item));
    return Array.from(merged.values()).filter(item => item.status !== "pending_sync" && item.status !== "voided");
  }, [sales, chartLiveSales]);

  const now = new Date();
  const tz = "Africa/Dar_es_Salaam";
  const dateKey = (value: Date) => value.toLocaleDateString("en-CA", { timeZone: tz });
  const shiftDateKey = (key: string, days: number) => {
    const value = new Date(key + "T12:00:00+03:00");
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  };
  const dayStart = (key: string) => new Date(key + "T00:00:00+03:00");
  const todayKey = dateKey(now);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const todayStart = dayStart(todayKey);
  const tomorrowStart = dayStart(shiftDateKey(todayKey, 1));
  const refundAmountBetween = (start: Date, end: Date) => refundsLoaded
    ? refunds.filter(item => { const date = new Date(item.createdAt); return date >= start && date < end; })
      .reduce((sum, item) => sum + item.amount, 0)
    : 0;
  const todaySales = chartSales.filter(item => dateKey(new Date(item.createdAt)) === todayKey);
  const yesterdaySales = chartSales.filter(item => dateKey(new Date(item.createdAt)) === yesterdayKey);
  const todayTotal = Math.max(0, todaySales.reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(todayStart, tomorrowStart));
  const yesterdayTotal = Math.max(0, yesterdaySales.reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(dayStart(yesterdayKey), todayStart));
  const changePct = yesterdayTotal > 0 ? ((todayTotal - yesterdayTotal) / yesterdayTotal) * 100 : todayTotal > 0 ? 100 : 0;
  const changeLabel = yesterdayTotal === 0 ? (todayTotal > 0 ? "Mauzo mapya" : "Hakuna mauzo jana") :
    (changePct >= 0 ? "+" : "") + Math.round(changePct) + "% dhidi ya jana";
  const lowStock = products.filter(item => item.active && item.stockQuantity <= item.reorderLevel);
  const activeProducts = products.filter(item => item.active).length;
  const stockValue = products.filter(item => item.active).reduce((sum, item) => sum + item.costPrice * item.stockQuantity, 0);
  const dateFromKey = (key: string) => new Date(key + "T00:00:00+03:00");
  const keyFromUtcParts = (year: number, month: number, day: number) =>
    new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  const todayParts = todayKey.split("-").map(Number);
  const currentYear = todayParts[0];
  const currentMonth = todayParts[1] - 1;
  const currentDay = todayParts[2];
  const currentDateUtc = new Date(Date.UTC(currentYear, currentMonth, currentDay));
  const mondayOffset = (currentDateUtc.getUTCDay() + 6) % 7;
  const weekStartKey = keyFromUtcParts(currentYear, currentMonth, currentDay - mondayOffset);
  const monthStartKey = keyFromUtcParts(currentYear, currentMonth, 1);
  const yearStartKey = keyFromUtcParts(currentYear, 0, 1);
  const periodStartKey = salesPeriod === "day" ? todayKey : salesPeriod === "week" ? weekStartKey : salesPeriod === "month" ? monthStartKey : yearStartKey;
  const periodEndKey = salesPeriod === "day" ? shiftDateKey(todayKey, 1) : salesPeriod === "week" ? shiftDateKey(weekStartKey, 7) : salesPeriod === "month" ? keyFromUtcParts(currentYear, currentMonth + 1, 1) : keyFromUtcParts(currentYear + 1, 0, 1);
  const previousStartKey = salesPeriod === "day" ? shiftDateKey(periodStartKey, -1) : salesPeriod === "week" ? shiftDateKey(periodStartKey, -7) : salesPeriod === "month" ? keyFromUtcParts(currentYear, currentMonth - 1, 1) : keyFromUtcParts(currentYear - 1, 0, 1);
  const previousEndKey = periodStartKey;
  const sumNetSalesBetween = (start: Date, end: Date) => {
    const gross = chartSales.filter(item => { const d = new Date(item.createdAt); return d >= start && d < end; })
      .reduce((sum, item) => sum + Math.max(0, item.total), 0);
    return Math.max(0, gross - refundAmountBetween(start, end));
  };
  const sumNetSales = (startKey: string, endKey: string) =>
    sumNetSalesBetween(dateFromKey(startKey), dateFromKey(endKey));
  const tzClock = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).formatToParts(now);
  const clockPart = (type: string) => tzClock.find(part => part.type === type)?.value ?? "00";
  const periodAsOf = new Date(`${todayKey}T${clockPart("hour")}:${clockPart("minute")}:${clockPart("second")}+03:00`);
  const currentPeriodStart = dateFromKey(periodStartKey);
  const previousPeriodStart = dateFromKey(previousStartKey);
  const elapsedPeriodMs = Math.max(0, periodAsOf.getTime() - currentPeriodStart.getTime());
  const previousPeriodAsOf = new Date(previousPeriodStart.getTime() + elapsedPeriodMs);
  const executiveSalesTotal = sumNetSalesBetween(currentPeriodStart, periodAsOf);
  const previousPeriodTotal = sumNetSalesBetween(previousPeriodStart, previousPeriodAsOf);
  const executiveChangePct = previousPeriodTotal > 0 ? ((executiveSalesTotal - previousPeriodTotal) / previousPeriodTotal) * 100 : null;
  const executiveTrendLabel = previousPeriodTotal === 0
    ? (executiveSalesTotal > 0 ? "NEW" : "—")
    : (executiveChangePct! >= 0 ? "↑ +" : "↓ -") + Math.abs(executiveChangePct!).toFixed(1) + "%";
  const executiveTrendPositive = previousPeriodTotal > 0 && executiveSalesTotal >= previousPeriodTotal;
  const periodChartPoints = useMemo(() => {
    const points: { key: string; label: string; amount: number }[] = [];
    if (salesPeriod === "day") {
      for (let hour = 0; hour < 24; hour += 2) {
        const start = new Date(dateFromKey(todayKey).getTime() + hour * 3600000);
        const end = new Date(start.getTime() + 2 * 3600000);
        const amount = chartSales.filter(item => { const d = new Date(item.createdAt); return d >= start && d < end; }).reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(start, end);
        points.push({ key: String(hour), label: String(hour).padStart(2, "0"), amount: Math.max(0, amount) });
      }
    } else if (salesPeriod === "week") {
      for (let i = 0; i < 7; i++) {
        const key = shiftDateKey(weekStartKey, i);
        const start = dateFromKey(key);
        const end = dateFromKey(shiftDateKey(key, 1));
        points.push({ key, label: start.toLocaleDateString("sw-TZ", { weekday: "short", timeZone: tz }), amount: sumNetSales(key, shiftDateKey(key, 1)) });
      }
    } else if (salesPeriod === "month") {
      const daysInMonth = new Date(Date.UTC(currentYear, currentMonth + 1, 0)).getUTCDate();
      for (let i = 1; i <= daysInMonth; i++) {
        const key = keyFromUtcParts(currentYear, currentMonth, i);
        points.push({ key, label: i % 5 === 1 || i === daysInMonth ? String(i) : "", amount: sumNetSales(key, shiftDateKey(key, 1)) });
      }
    } else {      for (let month = 0; month < 12; month++) {
        const startKey = keyFromUtcParts(currentYear, month, 1);
        const endKey = keyFromUtcParts(currentYear, month + 1, 1);
        const label = new Date(Date.UTC(currentYear, month, 1)).toLocaleDateString("sw-TZ", { month: "short", timeZone: "UTC" });
        points.push({ key: startKey, label, amount: sumNetSales(startKey, endKey) });
      }
    }
    return points;
  }, [salesPeriod, chartSales, refunds, refundsLoaded, todayKey, weekStartKey, currentYear, currentMonth]);
  const previousPeriodChartPoints = useMemo(() => periodChartPoints.map((point, index) => {
    let startKey = "";
    let endKey = "";
    if (salesPeriod === "day") {
      const start = new Date(dateFromKey(yesterdayKey).getTime() + index * 2 * 3600000);
      const end = new Date(start.getTime() + 2 * 3600000);
      return { ...point, amount: sumNetSalesBetween(start, end) };
    }
    if (salesPeriod === "week") {
      startKey = shiftDateKey(weekStartKey, index - 7);
      endKey = shiftDateKey(startKey, 1);
    } else if (salesPeriod === "month") {
      const previousMonthStart = keyFromUtcParts(currentYear, currentMonth - 1, 1);
      const previousMonthParts = previousMonthStart.split("-").map(Number);
      const previousMonthDays = new Date(Date.UTC(previousMonthParts[0], previousMonthParts[1], 0)).getUTCDate();
      const day = index + 1;
      if (day > previousMonthDays) return { ...point, amount: 0 };
      startKey = keyFromUtcParts(previousMonthParts[0], previousMonthParts[1] - 1, day);
      endKey = shiftDateKey(startKey, 1);
    } else {
      startKey = keyFromUtcParts(currentYear - 1, index, 1);
      endKey = keyFromUtcParts(currentYear - 1, index + 1, 1);
    }
    return { ...point, amount: sumNetSales(startKey, endKey) };
  }), [periodChartPoints, salesPeriod, chartSales, refunds, refundsLoaded, yesterdayKey, weekStartKey, currentYear, currentMonth]);
  const chartMax = Math.max(1, ...periodChartPoints.map(point => point.amount), ...previousPeriodChartPoints.map(point => point.amount));
  const compactMoney = (amount: number) => amount >= 1000000 ? (amount / 1000000).toFixed(1) + "M" : amount >= 1000 ? Math.round(amount / 1000) + "k" : String(Math.round(amount));
  const hasNotices = lowStock.length > 0 || pendingSales.length > 0 || online === false || Boolean(notice);

  return <View onLayout={event => setDashboardWidth(event.nativeEvent.layout.width)} style={[s.shell,darkMode&&s.shellDark,isLandscapeDashboard&&s.shellLandscape]}>
    {isLandscapeDashboard && <View style={[s.sidebar,darkMode&&s.sidebarDark]}>
      <View style={s.sidebarBrand}><Text style={s.sidebarBrandMark}>G</Text><View><Text style={s.sidebarBrandName}>GUNX</Text><Text style={s.sidebarBrandSub}>SMART BUSINESS</Text></View></View>
      <Text style={s.sidebarSection}>BUSINESS MENU</Text>
      <View style={s.sidebarNav}>
        <View style={s.sidebarActive}><Text style={s.sidebarActiveIcon}>⌂</Text><Text style={s.sidebarActiveText}>Dashboard</Text></View>
        <Pressable onPress={() => onNavigate("POS")} style={s.sidebarItem}><Text style={s.sidebarIcon}>▣</Text><Text style={s.sidebarText}>POS & Mauzo</Text></Pressable>
        <Pressable onPress={() => onNavigate("Stock")} style={s.sidebarItem}><Text style={s.sidebarIcon}>▤</Text><Text style={s.sidebarText}>Stock</Text></Pressable>
        <Pressable onPress={() => onNavigate("Staff")} style={s.sidebarItem}><Text style={s.sidebarIcon}>♟</Text><Text style={s.sidebarText}>Wafanyakazi</Text></Pressable>
        <Pressable onPress={() => onNavigate("Expenses")} style={s.sidebarItem}><Text style={s.sidebarIcon}>◈</Text><Text style={s.sidebarText}>Matumizi</Text></Pressable>
        <Pressable onPress={() => onNavigate("Debts")} style={s.sidebarItem}><Text style={s.sidebarIcon}>◉</Text><Text style={s.sidebarText}>Madeni</Text></Pressable>
        <Pressable onPress={() => onNavigate("Reports")} style={s.sidebarItem}><Text style={s.sidebarIcon}>▥</Text><Text style={s.sidebarText}>Ripoti</Text></Pressable>
        <Pressable onPress={() => onNavigate("Settings")} style={s.sidebarItem}><Text style={s.sidebarIcon}>⚙</Text><Text style={s.sidebarText}>Mipangilio</Text></Pressable>
      </View>
      <View style={s.sidebarFooter}><Text style={s.sidebarFooterTitle}>YOUR BUSINESS</Text><Text style={s.sidebarFooterCopy}>Your Data. Your Privacy.</Text></View>
    </View>}
    <View style={s.dashboardMain}>
    <View style={[s.hero,darkMode&&{backgroundColor:"#081522"},isLandscapeDashboard&&s.heroLandscape]}>
      <View style={s.topBar}>
        {!isLandscapeDashboard && <Pressable accessibilityRole="button" accessibilityLabel="Fungua mipangilio" onPress={() => onNavigate("Settings")} style={s.headerIcon}>
          <Text style={s.headerIconText}>☰</Text>
        </Pressable>}
        <View style={s.commandTitleWrap}><Text style={[s.commandTitle,darkMode&&{color:"#F8FAFC"}]}>Business Command Center</Text><Text style={s.commandSubtitle}>Muhtasari wa biashara yako kwa wakati halisi</Text></View>
        <View style={s.topBarRight}>
          
          <Pressable accessibilityLabel="Arifa za biashara" onPress={() => setNotificationsOpen(true)} style={s.headerIcon}>
            <Text style={s.headerIconText}>♧</Text>{(lowStock.length > 0 || pendingSales.length > 0) && <View style={s.notificationDot} />}
          </Pressable>
        </View>
      </View>
      <View style={s.heroIdentity}>
        <BusinessBrandBlock
          name={businessName}
          logoUrl={heroMediaUrl && (heroMediaType === "business_logo" || heroMediaType === "owner_photo") ? heroMediaUrl : null}
          darkMode={darkMode}
          statusLabel="Biashara Yako"
          connectionLabel={online === false ? "● OFFLINE" : online === true ? "● ONLINE" : "● INAANGALIA MUUNGANISHO"}
        />
      </View>
      <View style={s.ownerWelcomeBanner}>
        <View accessibilityLabel={"Picha ya akaunti ya Google: " + ownerName} style={s.ownerAvatarPicker}>
          <View style={s.ownerWelcomeAvatar}>
            {googlePhoto ? <Image source={{ uri: googlePhoto }} style={s.ownerAvatarPhoto} /> : <Text style={s.ownerWelcomeAvatarIcon}>{(ownerName.trim()[0] || "M").toUpperCase()}</Text>}
            <View style={s.ownerCrownBadge}><Text style={s.ownerCrownBadgeText}>♛</Text></View>
          </View>
        </View>
        <View style={s.ownerWelcomeCopy}>
          <View style={s.ownerGreetingRow}>
            <View accessibilityLabel="Google" style={s.googleMark}>
              <Text style={s.googleMarkLetter}>G</Text>
              <View style={s.googleMarkDots}>
                <View style={[s.googleMarkDot,{backgroundColor:"#EA4335"}]}/>
                <View style={[s.googleMarkDot,{backgroundColor:"#FBBC05"}]}/>
                <View style={[s.googleMarkDot,{backgroundColor:"#34A853"}]}/>
              </View>
            </View>
            <Text style={s.ownerWelcome}>Karibu,</Text>
          </View>
          <Text numberOfLines={1} style={s.ownerProfileName}>{ownerName}</Text>
          {!!ownerEmail && <Text numberOfLines={1} style={s.ownerProfileEmail}>{ownerEmail}</Text>}
          <View style={s.ownerRoleBadge}><View style={s.ownerRoleDot}/><Text style={s.ownerRoleText}>BUSINESS OWNER</Text></View>
        </View>
      </View>
    </View>

    <View style={[s.lowerContent,darkMode&&{backgroundColor:"#081522"},isLandscapeDashboard&&s.lowerContentLandscape]}>
      <View style={[s.salesHeroCard,darkMode&&s.salesHeroCardDark,isLandscapeDashboard&&s.landscapeFull]}>
        <View style={s.salesHeroTop}>
          <Text style={[s.salesHeroLabel,darkMode&&s.dashboardMuted]}>Mauzo ya Leo</Text>
          <View style={[s.deltaChip, changePct >= 0 ? s.deltaPositive : s.deltaNegative]}>
            <Text style={[s.deltaText, changePct >= 0 ? s.deltaPositiveText : s.deltaNegativeText]}>{changeLabel}</Text>
          </View>
        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[s.salesHeroAmount,darkMode&&{color:"#F1F5F9"}]}>{formatTZS(todayTotal)}</Text>
        <Text style={[s.salesHeroFoot,darkMode&&s.dashboardMuted]}>{todaySales.length} miamala leo · Jana {formatTZS(yesterdayTotal)} · {refundsLoaded ? "NET baada ya marejesho" : "GROSS · marejesho yanasubiri"}</Text>
      </View>

      <View style={[s.kpiSticky,darkMode&&s.kpiStickyDark]}>
      <View style={[s.kpiGrid,isLandscapeDashboard&&s.landscapeFull]}>
        <View style={[s.kpiCard,isLandscapeDashboard?s.kpiCardLandscape:s.kpiCardPortrait,darkMode&&s.kpiCardDark]}>
          <Text style={[s.kpiIcon,{color:"#16A34A"}]}>▦</Text>
          <Text style={[s.kpiLabel,darkMode&&s.dashboardMuted]}>Bidhaa Hai</Text>
          <Text style={[s.kpiValue,darkMode&&{color:"#F1F5F9"}]}>{activeProducts}</Text>
        </View>
        <View style={[s.kpiCard,isLandscapeDashboard?s.kpiCardLandscape:s.kpiCardPortrait,darkMode&&s.kpiCardDark]}>
          <Text style={[s.kpiIcon,{color:"#D6A84F"}]}>◉</Text>
          <Text style={[s.kpiLabel,darkMode&&s.dashboardMuted]}>Madeni</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.kpiValue,darkMode&&{color:"#F1F5F9"}]}>{formatTZS(debts.reduce((sum, item) => sum + item.balance, 0))}</Text>
        </View>
        <View style={[s.kpiCard,isLandscapeDashboard?s.kpiCardLandscape:s.kpiCardPortrait,darkMode&&s.kpiCardDark]}>
          <Text style={[s.kpiIcon,{color:"#D69E0B"}]}>▣</Text>
          <Text style={[s.kpiLabel,darkMode&&s.dashboardMuted]}>Thamani ya Stock</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.kpiValue,darkMode&&{color:"#F1F5F9"}]}>{formatTZS(stockValue)}</Text>
        </View>
        <View style={[s.kpiCard,isLandscapeDashboard?s.kpiCardLandscape:s.kpiCardPortrait,darkMode&&s.kpiCardDark]}>
          <Text style={[s.kpiIcon,{color:"#D97706"}]}>!</Text>
          <Text style={[s.kpiLabel,darkMode&&s.dashboardMuted]}>Bidhaa Chini</Text>
          <Text style={[s.kpiValue,darkMode&&{color:"#F1F5F9"}]}>{lowStock.length}</Text>
        </View>
      </View>
      </View>

      <View style={[s.sectionCard,darkMode&&s.sectionCardDark,isLandscapeDashboard&&s.landscapeHalf]}>
        <Text style={[s.sectionTitle,darkMode&&{color:"#F1F5F9"}]}>Hatua za Haraka</Text>
        <View style={s.actionGrid}>
          <Pressable onPress={() => onNavigate("POS")} style={s.actionItem}>
            <View style={[s.actionIcon,{backgroundColor:"#DCFCE7"}]}><Text style={[s.actionIconText,{color:"#15803D"}]}>🛒</Text></View>
            <Text style={[s.actionLabel,darkMode&&{color:"#F1F5F9"}]}>Uza bidhaa</Text>
          </Pressable>
          <Pressable onPress={() => onNavigate("Stock")} style={s.actionItem}>
            <View style={[s.actionIcon,{backgroundColor:"#DBEAFE"}]}><Text style={[s.actionIconText,{color:"#1D4ED8"}]}>＋</Text></View>
            <Text style={[s.actionLabel,darkMode&&{color:"#F1F5F9"}]}>Ongeza bidhaa</Text>
          </Pressable>
          <Pressable onPress={() => onNavigate("Staff")} style={s.actionItem}>
            <View style={[s.actionIcon,{backgroundColor:"#F3E8FF"}]}><Text style={[s.actionIconText,{color:"#7E22CE"}]}>♟</Text></View>
            <Text style={[s.actionLabel,darkMode&&{color:"#F1F5F9"}]}>Wafanyakazi</Text>
          </Pressable>
          <Pressable onPress={() => onNavigate("Reports")} style={s.actionItem}>
            <View style={[s.actionIcon,{backgroundColor:"#FEF3C7"}]}><Text style={[s.actionIconText,{color:"#A16207"}]}>▤</Text></View>
            <Text style={[s.actionLabel,darkMode&&{color:"#F1F5F9"}]}>Ripoti</Text>
          </Pressable>
        </View>
      </View>

      <View style={[s.sectionCard,darkMode&&s.sectionCardDark,isLandscapeDashboard&&s.landscapeHalf]}>
        <View style={s.executiveHeading}>
          <Text style={[s.sectionTitle,darkMode&&{color:"#F1F5F9"}]}>Sales Executive Summary</Text>
          <View style={s.liveStatus}><View style={s.liveDot}/><Text style={s.liveStatusText}>LIVE</Text></View>
        </View>
        <Text style={[s.executiveCaption,darkMode&&s.dashboardMuted]}>Jumla ya mauzo kwa kipindi kilichochaguliwa · {refundsLoaded ? "NET baada ya marejesho" : "GROSS · marejesho yanasubiri"}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[s.executiveAmount,darkMode&&{color:"#F1F5F9"}]}>{formatTZS(executiveSalesTotal)}</Text>
        <View style={s.executiveMeta}>
          <View style={[s.executiveTrend, executiveTrendPositive ? s.executiveTrendUp : previousPeriodTotal === 0 ? s.executiveTrendNeutral : s.executiveTrendDown]}>
            <Text style={[s.executiveTrendText, executiveTrendPositive ? s.executiveTrendTextUp : previousPeriodTotal === 0 ? s.executiveTrendTextNeutral : s.executiveTrendTextDown]}>{executiveTrendLabel}</Text>
          </View>
          <Text style={[s.executiveCompare,darkMode&&s.dashboardMuted]}>dhidi ya muda unaolingana wa kipindi kilichopita</Text>
        </View>
        <View style={s.periodTabs}>
          {([{key:"day",label:"Day"},{key:"week",label:"Week"},{key:"month",label:"Month"},{key:"year",label:"Year"}] as const).map(option => (
            <NativePressable key={option.key} accessibilityRole="button" accessibilityState={{selected:salesPeriod===option.key}} onPress={() => setSalesPeriod(option.key)} style={[s.periodTab, salesPeriod===option.key&&s.periodTabActive, darkMode&&salesPeriod!==option.key&&s.periodTabDark]}>
              <Text style={[s.periodTabText,salesPeriod===option.key&&s.periodTabTextActive,darkMode&&salesPeriod!==option.key&&{color:"#CBD5E1"}]}>{option.label}</Text>
            </NativePressable>
          ))}
        </View>
      </View>
      <View style={[s.sectionCard,darkMode&&s.sectionCardDark,isLandscapeDashboard&&s.landscapeHalf]}>
        <View style={s.sectionHeadingRow}>
          <Text style={[s.sectionTitle,darkMode&&{color:"#F1F5F9"}]}>Live Sales Line Graph</Text>
          <Text style={[s.weekTotal,darkMode&&{color:"#6EE7B7"}]}>{formatTZS(executiveSalesTotal)}</Text>
        </View>
        {!chartSalesLoading ? <>
          <View style={[s.lineChart,darkMode&&s.lineChartDark]} onLayout={event => setLineChartWidth(event.nativeEvent.layout.width)}>
            {[0,1,2,3,4].map(step => {
              const y = 12 + step * 37.5;
              const value = chartMax * (1 - step / 4);
              return <React.Fragment key={step}>
                <View style={[s.chartGridRule,darkMode&&s.chartGridRuleDark,{top:y}]}/>
                <Text style={[s.chartYAxisValue,darkMode&&s.dashboardMuted,{top:y-6}]}>{compactMoney(value)}</Text>
              </React.Fragment>;
            })}
            {[{points:previousPeriodChartPoints,color:"#DC4C4C",previous:true},{points:periodChartPoints,color:"#16A34A",previous:false}].map(series => series.points.map((point,index) => {
              const plotWidth = Math.max(0, lineChartWidth - 54);
              const x = 46 + (series.points.length < 2 ? plotWidth/2 : (index/(series.points.length-1))*plotWidth);
              const y = 12 + (1 - point.amount/chartMax)*150;
              const previous = series.points[index-1];
              const previousX = index > 0 ? 46 + ((index-1)/(series.points.length-1))*plotWidth : x;
              const previousY = index > 0 ? 12 + (1 - previous.amount/chartMax)*150 : y;
              const dx = x-previousX;
              const dy = y-previousY;
              const length = Math.sqrt(dx*dx+dy*dy);
              const angle = Math.atan2(dy,dx)*180/Math.PI;
              const isLast = index === series.points.length-1;
              return <React.Fragment key={(series.previous?"previous-":"current-")+point.key}>
                {index>0 && <View style={[s.lineSegment,series.previous&&s.lineSegmentPrevious,{backgroundColor:series.color,left:(x+previousX)/2-length/2,top:(y+previousY)/2-1.5,width:length,transform:[{rotate:angle+"deg"}]}]}/>}
                <View accessibilityLabel={(series.previous?"Kipindi kilichopita, ":"Kipindi cha sasa, ")+point.label+": "+formatTZS(point.amount)} style={[s.linePoint,series.previous&&s.linePointPrevious,!series.previous&&isLast&&s.linePointLatest,darkMode&&s.linePointDark,{left:x,top:y,borderColor:series.color,backgroundColor:!series.previous&&isLast?series.color:(darkMode?"#0D1D2D":"#FFFFFF")}]}/>
                {!series.previous && !!point.label && <Text style={[s.lineAxisLabel,darkMode&&s.dashboardMuted,{left:x-12}]}>{point.label}</Text>}
              </React.Fragment>;
            }))}
          </View>
          <View style={s.chartLegendRow}>
            <View style={s.chartLegendLeft}>
              <View style={s.chartLegendItem}><View style={s.chartLegendStroke}/><Text style={[s.chartLegendText,darkMode&&s.dashboardMuted]}>Kipindi cha sasa</Text></View>
              <View style={s.chartLegendItem}><View style={s.chartLegendStrokePrevious}/><Text style={[s.chartLegendText,darkMode&&s.dashboardMuted]}>Kipindi kilichopita</Text></View>
            </View>
            <Text style={[s.chartLegendText,darkMode&&s.dashboardMuted]}>{salesPeriod==="day"?"Kila saa 2":salesPeriod==="week"?"Siku 7":salesPeriod==="month"?"Siku za mwezi":"Miezi 12"}</Text>
          </View>
          <Text style={[s.weekChartFoot,darkMode&&s.dashboardMuted]}>{refundsLoaded ? "NET baada ya marejesho · Saa za Tanzania" : "GROSS · marejesho yanasubiri · Saa za Tanzania"}</Text>
        </> : <View style={s.chartLoadingPanel}><ActivityIndicator size="large" color={darkMode ? "#6EE7B7" : "#15803D"}/><Text style={[s.chartLoadingText,darkMode&&s.dashboardMuted]}>Tunasoma taarifa za mauzo...</Text></View>}
      </View>

      <View style={[s.sectionCard,darkMode&&s.sectionCardDark,isLandscapeDashboard&&s.landscapeHalf]}>
        <View style={s.sectionHeadingRow}>
          <Text style={[s.sectionTitle,darkMode&&{color:"#F1F5F9"}]}>Zinahitaji Uangalizi</Text>
          {(lowStock.length > 0 || pendingSales.length > 0) && <View style={s.noticeCount}><Text style={s.noticeCountText}>{lowStock.length + pendingSales.length}</Text></View>}
        </View>
        {!hasNotices
          ? <Text style={[s.noticeEmpty,darkMode&&s.dashboardMuted]}>Hakuna cha kushughulikia. Biashara iko sawa.</Text>
          : <>
            {lowStock.length > 0 && <Pressable onPress={() => onNavigate("Stock")} style={s.noticeRowNew}>
              <Text style={s.noticeSymbol}>!</Text>
              <View style={s.noticeCopy}><Text style={[s.noticeHeadingNew,darkMode&&{color:"#F1F5F9"}]}>Bidhaa zinaisha stoo</Text><Text style={[s.noticeBodyNew,darkMode&&s.dashboardMuted]}>{lowStock.length} bidhaa ziko chini ya kiwango cha kuagiza. {lowStock.slice(0,2).map(item=>item.name).join(", ")}</Text></View>
              <Text style={s.noticeArrow}>›</Text>
            </Pressable>}
            {pendingSales.length > 0 && <View style={s.noticeRowNew}>
              <Text style={[s.noticeSymbol,{backgroundColor:"#DBEAFE",color:"#1D4ED8"}]}>↻</Text>
              <View style={s.noticeCopy}><Text style={[s.noticeHeadingNew,darkMode&&{color:"#F1F5F9"}]}>Mauzo yanasubiri kusawazishwa</Text><Text style={[s.noticeBodyNew,darkMode&&s.dashboardMuted]}>{pendingSales.length} mauzo yatasawazishwa mtandao utakaporejea.</Text></View>
            </View>}
            {online === false && <View style={s.noticeRowNew}>
              <Text style={[s.noticeSymbol,{backgroundColor:"#FFEDD5",color:"#C2410C"}]}>⌁</Text>
              <View style={s.noticeCopy}><Text style={[s.noticeHeadingNew,darkMode&&{color:"#F1F5F9"}]}>Nje ya mtandao</Text><Text style={[s.noticeBodyNew,darkMode&&s.dashboardMuted]}>Taarifa mpya zitasawazishwa mtandao utakaporejea.</Text></View>
            </View>}
            {!!notice && <View style={s.noticeRowNew}>
              <Text style={[s.noticeSymbol,{backgroundColor:"#EDE9FE",color:"#6D28D9"}]}>i</Text>
              <View style={s.noticeCopy}><Text style={[s.noticeHeadingNew,darkMode&&{color:"#F1F5F9"}]}>Taarifa ya Mfumo</Text><Text style={[s.noticeBodyNew,darkMode&&s.dashboardMuted]}>{notice}</Text></View>
            </View>}
          </>}      </View>

      {!isLandscapeDashboard && <View style={[s.bottomNavNew,darkMode&&s.bottomNavDark]}>
        <View style={[s.bottomNavNewItem,s.bottomNavNewActive]}><Text style={s.bottomNavNewIcon}>⌂</Text><Text style={s.bottomNavNewLabel}>Nyumbani</Text></View>
        <Pressable onPress={() => onNavigate("POS")} style={s.bottomNavNewItem}><Text style={[s.bottomNavNewIcon,darkMode&&s.bottomNavNewIconDark]}>🛒</Text><Text style={[s.bottomNavNewLabel,darkMode&&s.bottomNavNewLabelDark]}>POS</Text></Pressable>
        <Pressable onPress={() => onNavigate("Stock")} style={s.bottomNavNewItem}><Text style={[s.bottomNavNewIcon,darkMode&&s.bottomNavNewIconDark]}>▣</Text><Text style={[s.bottomNavNewLabel,darkMode&&s.bottomNavNewLabelDark]}>Stock</Text></Pressable>
        <Pressable onPress={() => onNavigate("Reports")} style={s.bottomNavNewItem}><Text style={[s.bottomNavNewIcon,darkMode&&s.bottomNavNewIconDark]}>▤</Text><Text style={[s.bottomNavNewLabel,darkMode&&s.bottomNavNewLabelDark]}>Ripoti</Text></Pressable>
        <Pressable onPress={() => onNavigate("Settings")} style={s.bottomNavNewItem}><Text style={[s.bottomNavNewIcon,darkMode&&s.bottomNavNewIconDark]}>⚙</Text><Text style={[s.bottomNavNewLabel,darkMode&&s.bottomNavNewLabelDark]}>Zaidi</Text></Pressable>
      </View>}
      <Text style={[s.footerPrivacyNew,darkMode&&s.dashboardMuted]}>Your Business, Your Data, Your Privacy.</Text>
    </View>
    </View>

    <Modal visible={notificationsOpen} transparent animationType="fade" onRequestClose={() => setNotificationsOpen(false)}>
      <Pressable style={s.modalBackdrop} onPress={() => setNotificationsOpen(false)}>
        <Pressable style={[s.notificationPanel,darkMode&&{backgroundColor:"#102A43",borderColor:"#2B4B61"}]} onPress={() => {}}>
          <View style={s.drawerHeader}><Text style={[s.drawerTitle,darkMode&&{color:"#F4F7FA"}]}>Arifa za Biashara</Text><Pressable onPress={() => setNotificationsOpen(false)}><Text style={s.closeText}>✕</Text></Pressable></View>
          {lowStock.length === 0 && pendingSales.length === 0 && !notice ? <Text style={[s.emptyNotice,darkMode&&{color:"#F4F7FA"}]}>Hakuna arifa mpya kwa sasa.</Text> : <>
            {lowStock.length > 0 && <Pressable onPress={() => { setNotificationsOpen(false); onNavigate("Stock"); }} style={[s.noticeRow,darkMode&&{backgroundColor:"#102A43",borderColor:"#2B4B61"}]}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>Stock inakaribia kuisha</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{lowStock.length} bidhaa ziko chini ya kiwango cha kuagiza.</Text></Pressable>}
            {pendingSales.length > 0 && <View style={[s.noticeRow,darkMode&&{backgroundColor:"#102A43",borderColor:"#2B4B61"}]}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>Mauzo yanasubiri kusawazishwa</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{pendingSales.length} mauzo yanasubiri muunganisho wa mtandao.</Text></View>}
            {!!notice && <View style={s.noticeRow}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>Taarifa ya mfumo</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{notice}</Text></View>}
          </>}
        </Pressable>
      </Pressable>
    </Modal>
  </View>;
}

const s = StyleSheet.create({
  container: { backgroundColor: "#FFFFFF", paddingBottom: 20, gap: 0 },
  shell: { backgroundColor:"#F3F6FA", width:"100%" },
  shellDark: { backgroundColor:"#081522" },
  shellLandscape: { flexDirection:"row", alignItems:"stretch", minHeight:"100%" },
  dashboardMain: { flex:1, minWidth:0 },
  sidebar: { width:218, backgroundColor:"#0B1B30", paddingHorizontal:15, paddingTop:22, paddingBottom:18, minHeight:"100%", borderRightWidth:1, borderRightColor:"#1D3550" },
  sidebarDark: { backgroundColor:"#071321", borderRightColor:"#233B54" },
  sidebarBrand: { flexDirection:"row", alignItems:"center", gap:10, paddingHorizontal:5, paddingBottom:25, borderBottomWidth:1, borderBottomColor:"#29415A" },
  sidebarBrandMark: { width:40, height:40, borderRadius:13, textAlign:"center", textAlignVertical:"center", overflow:"hidden", backgroundColor:"#0E765B", color:"#FFFFFF", fontSize:27, fontWeight:"900", borderWidth:1, borderColor:"#D6A84F" },
  sidebarBrandName: { color:"#FFFFFF", fontSize:18, fontWeight:"900", letterSpacing:1.5 },
  sidebarBrandSub: { color:"#9FB3C8", fontSize:8, fontWeight:"800", letterSpacing:1.2, marginTop:2 },
  sidebarSection: { color:"#7990A8", fontSize:9, fontWeight:"900", letterSpacing:1.4, marginTop:25, marginBottom:10, paddingHorizontal:8 },
  sidebarNav: { gap:6 },
  sidebarActive: { flexDirection:"row", alignItems:"center", gap:12, minHeight:45, borderRadius:11, paddingHorizontal:12, backgroundColor:"#0E765B", borderWidth:1, borderColor:"#269C79" },
  sidebarActiveIcon: { color:"#FFFFFF", fontSize:20, width:20, textAlign:"center" },
  sidebarActiveText: { color:"#FFFFFF", fontSize:12, fontWeight:"900" },
  sidebarItem: { flexDirection:"row", alignItems:"center", gap:12, minHeight:44, borderRadius:10, paddingHorizontal:12 },
  sidebarIcon: { color:"#9DB2C7", fontSize:18, width:20, textAlign:"center" },
  sidebarText: { color:"#D6E0EA", fontSize:12, fontWeight:"700" },
  sidebarFooter: { marginTop:"auto", padding:12, borderRadius:12, borderWidth:1, borderColor:"#29415A", backgroundColor:"#102A43" },
  sidebarFooterTitle: { color:"#D6A84F", fontSize:9, fontWeight:"900", letterSpacing:1 },
  sidebarFooterCopy: { color:"#B9C9D8", fontSize:10, marginTop:5 },
  commandTitleWrap: { flex:1, minWidth:0, paddingLeft:4 },
  commandTitle: { color:"#102A43", fontSize:16, fontWeight:"900" },
  commandSubtitle: { color:"#718096", fontSize:10, marginTop:2 },
  heroLandscape: { paddingHorizontal:22, paddingTop:12, paddingBottom:14, borderBottomWidth:1, borderBottomColor:"#DCE5EE" },
  hero: { backgroundColor: "#FFFFFF", paddingHorizontal: 13, paddingTop: 4, paddingBottom: 15 },
  topBar: { flexDirection: "row", flexWrap: "nowrap", alignItems: "center", justifyContent: "space-between", minHeight: 44, gap: 5 },
  topBarRight: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 9, flex: 1, minWidth: 0 },
  ownerWelcomeBanner: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, minHeight: 112, borderRadius: 18, borderWidth: 1, borderColor: "#DCE5EE", backgroundColor: "#102A4C", marginTop: 12, marginBottom: 4, elevation: 2, shadowColor: "#102A43", shadowOpacity: 0.12, shadowRadius: 7, shadowOffset: { width: 0, height: 3 } },
  ownerAvatarPicker: { position: "relative" },
  ownerAvatarPhoto: { width: 60, height: 60, borderRadius: 30 },
  ownerWelcomeAvatar: { width: 66, height: 66, borderRadius: 33, overflow: "visible", backgroundColor: "#173F70", borderWidth: 2, borderColor: "#D8B65A", alignItems: "center", justifyContent: "center" },
  ownerWelcomeAvatarIcon: { color: "#FFFFFF", fontSize: 34, fontWeight: "900" },
  ownerCrownBadge: { position: "absolute", top: -5, right: -5, width: 25, height: 25, borderRadius: 13, backgroundColor: "#EAB308", borderWidth: 2, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  ownerCrownBadgeText: { color: "#0F172A", fontSize: 18, fontWeight: "900" },
  ownerWelcomeCopy: { flex: 1, minWidth: 0 },
  ownerGreetingRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  googleMark: { width: 23, height: 23, borderRadius: 12, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", position: "relative" },
  googleMarkLetter: { color: "#4285F4", fontSize: 19, fontWeight: "900", lineHeight: 22 },
  googleMarkDots: { position: "absolute", right: -2, bottom: -1, flexDirection: "row", gap: 1, backgroundColor: "#102A4C", padding: 1, borderRadius: 5 },
  googleMarkDot: { width: 4, height: 4, borderRadius: 2 },
  ownerWelcome: { color: "#E9C96D", fontSize: 15, fontWeight: "900", letterSpacing: 0.3 },
  ownerProfileName: { color: "#FFFFFF", fontSize: 19, fontWeight: "900", marginTop: 3, letterSpacing: 0.1 },
  ownerProfileEmail: { color: "#F1F5F9", fontSize: 11, fontWeight: "600", marginTop: 3 },
  ownerRoleBadge: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, backgroundColor: "#0B6B55", borderColor: "#41D5A2", borderWidth: 1, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 5, marginTop: 7 },
  ownerRoleDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#4ADE80" },
  ownerRoleText: { color: "#F0FFF8", fontSize: 13, fontWeight: "900", letterSpacing: 1.1 },
  googleProfile: { flexDirection: "row", alignItems: "center", gap: 7, maxWidth: 190, minWidth: 0 },
  googleAvatar: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: "#D6A84F", backgroundColor: "#E2E8F0" },
  googleAvatarFallback: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderColor: "#D6A84F", backgroundColor: "#102A43", alignItems: "center", justifyContent: "center" },
  googleAvatarInitial: { color: "#F3D58A", fontSize: 16, fontWeight: "900" },
  googleProfileCopy: { flexShrink: 1, minWidth: 0 },
  googleProfileName: { color: "#102A43", fontSize: 11, fontWeight: "900" },
  googleProfileEmail: { color: "#64748B", fontSize: 8, marginTop: 1 },
  
  
  
  
  
  
  
  brandLogo: { width: 190, height: 110 },
  headerIcon: { width: 34, height: 34, borderRadius: 18, backgroundColor: "#EFF6FF", borderWidth: 1, borderColor: "#DBEAFE", alignItems: "center", justifyContent: "center" },
  headerIconText: { color: "#102A43", fontSize: 22, fontWeight: "900" },
  notificationDot: { position: "absolute", right: 4, top: 4, width: 7, height: 7, borderRadius: 4, backgroundColor: "#FACC15", borderWidth: 1, borderColor: "#FFFFFF" },
  heroIdentity: { flexDirection: "row", alignItems: "center", justifyContent: "flex-start", marginTop: 8, gap: 13, minHeight: 82 },
  logoUploadBanner: { width: "100%", minHeight: 82, flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderRadius: 13, borderWidth: 1, borderStyle: "dashed", borderColor: "#60A5FA", backgroundColor: "#FFFFFF" },
  logoPreview: { width: 58, height: 58, borderRadius: 10, backgroundColor: "#DBEAFE", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  logoUploadCopy: { flex: 1, minWidth: 0 },
  logoUploadTitle: { color: "#102A43", fontSize: 14, fontWeight: "900" },
  logoUploadSubtitle: { color: "#475569", fontSize: 9, marginTop: 2 },
  heroCopy: { flex: 1 },
  ownerEmailText: { color: "#CBD5E1", fontSize: 8, marginTop: 2 },
  heroTag: { color: "#E0F2FE", fontSize: 10, fontWeight: "800", marginTop: 4 },
  heroMedia: { width: 76, height: 76, borderRadius: 15, borderWidth: 2, borderColor: "#F3D58A", backgroundColor: "#075985", alignItems: "center", justifyContent: "center" },
  heroImage: { width: 72, height: 72, borderRadius: 13 },
  heroPlaceholder: { color: "#155EEF", fontSize: 27, fontWeight: "900" },
  cameraBadge: { position: "absolute", right: -5, bottom: -5, width: 21, height: 21, borderRadius: 11, backgroundColor: "#15803D", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#FFFFFF" },
  cameraBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  lowerContent: { backgroundColor: "#FFFFFF", paddingHorizontal: 14, paddingTop: 14, gap: 14 },
  lowerContentLandscape: { flexDirection: "row", flexWrap: "wrap", alignItems: "stretch", justifyContent: "space-between", paddingHorizontal:22, paddingTop:20, columnGap:0, rowGap:2 },
  landscapeHalf: { width: "48%" },
  landscapeFull: { width: "100%" },
  serviceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "space-between" },
  serviceTile: { width: "48%", minHeight: 104, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 12, justifyContent: "center", alignItems: "center", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E2E8F0", elevation: 1, shadowColor: "#0F172A", shadowOpacity: 0.04, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
  serviceTileDark: { backgroundColor: "#102A43", borderColor: "#1D3A50" },
  serviceAccent: { width: 26, height: 3, borderRadius: 2, backgroundColor: "#16A34A", marginBottom: 8 },
  serviceIcon: { color: "#102A43", fontSize: 32, fontWeight: "900" },
  serviceIconDark: { color: "#DCE8F5" },
  serviceLabel: { color: "#102A43", fontSize: 13, fontWeight: "800", marginTop: 5, textAlign: "center" },
  serviceLabelDark: { color: "#F1F5F9" },
  
  summarySection: { gap: 12, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 16, padding: 14 },
  summaryHeading: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "transparent", paddingHorizontal: 1, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: "#E2E8F0" },
  summaryIcon: { color: "#16A34A", fontSize: 25, fontWeight: "900" },
  summaryTitle: { color: "#102A43", fontSize: 16, fontWeight: "900", flex: 1 },
  summaryPeriod: { color: "#166534", backgroundColor: "#E8F5EC", borderRadius: 14, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 5, fontSize: 10, fontWeight: "900" },
  summaryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "space-between" },
  summaryTile: { width: "48%", minHeight: 112, backgroundColor: "#FFFFFF", borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0", padding: 12, justifyContent: "center" },
  summaryTileDark: { backgroundColor: "#102A43", borderColor: "#2B4B61" },
  summaryTileIcon: { fontSize: 28 },
  summaryTileLabel: { color: "#475569", fontSize: 12, fontWeight: "700", marginTop: 5 },
  summaryTileValue: { color: "#102A43", fontSize: 18, fontWeight: "900", marginTop: 4 },
  loadingValue: { minHeight: 28, flexDirection: "row", alignItems: "center", gap: 7, marginTop: 4 },
  loadingLabel: { color: "#475569", fontSize: 10, fontWeight: "700" },
  systemCard: { backgroundColor: "#FFFFFF", borderRadius: 15, padding: 16, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1, gap: 4 },
  systemHeading: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 3 },
  systemBell: { color: "#16A34A", fontSize: 25, fontWeight: "900" },
  systemRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
  systemDot: { width: 8, height: 8, borderRadius: 5 },
  systemText: { flex: 1, color: "#334155", fontSize: 13, fontWeight: "700" },
  midSection: { flexDirection: "column", alignItems: "stretch", gap: 10 },
  splitCard: { width: "100%", minWidth: 0 },
  chartCard: { backgroundColor: "#FFFFFF", borderRadius: 15, padding: 16, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1 },
  quickCard: { backgroundColor: "#FFFFFF", borderRadius: 15, padding: 16, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1 },
  cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 3 },
  cardTitle: { color: "#102A43", fontSize: 14, fontWeight: "900", flexShrink: 1 },
  chartTitleRow: { flexDirection: "row", alignItems: "center", gap: 4, flex: 1 },
  chartTitleIcon: { color: "#102A43", fontSize: 34, fontWeight: "900" },
  quickTitleRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 2 },
  quickBolt: { color: "#16A34A", fontSize: 27, fontWeight: "900" },
  periodSelect: { backgroundColor: "#EFF6FF", paddingHorizontal: 7, paddingVertical: 5, borderRadius: 7 },
  periodSelectText: { color: "#155EEF", fontSize: 9, fontWeight: "900" },
  periodOptions: { position: "absolute", zIndex: 5, right: 8, top: 35, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DBEAFE", borderRadius: 7, elevation: 4 },
  periodOption: { paddingHorizontal: 12, paddingVertical: 7 },
  periodOptionText: { color: "#102A43", fontSize: 10, fontWeight: "800" },
  chartTotal: { color: "#102A43", fontSize: 13, fontWeight: "900", marginTop: 8 },
  chartTotalRow: { minHeight: 31, flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  chartLoadingText: { color: "#334155", fontSize: 11, fontWeight: "700" },
  chartLoadingPanel: { height: 105, marginTop: 7, borderRadius: 10, borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#F8FAFC", alignItems: "center", justifyContent: "center", gap: 6 },
  chartLegend: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 3, marginTop: 2 },
  chartSubLabel: { color: "#475569", fontSize: 11, fontWeight: "600" },
  trendPill: { fontSize: 7, fontWeight: "900" },
  chartPlot: { height: 105, marginTop: 7, position: "relative", overflow: "hidden" },
  chartGridLine: { position: "absolute", left: 0, right: 0, borderTopWidth: 1, borderColor: "#E8EEF5", borderStyle: "dashed" },
  chartYAxis: { position: "absolute", left: 0, top: 0, bottom: 0, justifyContent: "space-between", zIndex: 3 },
  axisSmall: { color: "#64748B", fontSize: 9 },
  areaColumn: { position: "absolute", bottom: 5, width: 21, opacity: 0.13, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  lineSegment: { position: "absolute", height: 2.5, borderRadius: 3, zIndex: 2, backgroundColor:"#16A34A" },
  lineSegmentPrevious: { backgroundColor:"#DC4C4C" },
  chartDot: { position: "absolute", width: 7, height: 7, borderRadius: 4, backgroundColor: "#FFFFFF", borderWidth: 2, zIndex: 3 },
  chartCallout: { position: "absolute", top: 1, backgroundColor: "#FFFFFF", borderWidth: 1, borderRadius: 8, paddingHorizontal: 4, paddingVertical: 2, zIndex: 4 },
  chartCalloutText: { fontSize: 7, fontWeight: "900" },
  chartAxis: { flexDirection: "row", justifyContent: "space-between", paddingLeft: 12 },
  axisText: { color: "#475569", fontSize: 9 },
  chartFoot: { color: "#475569", fontSize: 10, lineHeight: 15, marginTop: 8 },
  quickRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: "#F1F5F9" },
  quickBadge: { width: 38, height: 38, borderRadius: 12, color: "#FFFFFF", fontSize: 23, fontWeight: "900", textAlign: "center", textAlignVertical: "center", overflow: "hidden" },
  quickLabel: { flex: 1, color: "#243B53", fontSize: 13, fontWeight: "800" },
  chevron: { color: "#94A3B8", fontSize: 16 },
  stockAlert: { backgroundColor: "#FFF8E8", borderColor: "#F4D58A", borderWidth: 1, borderRadius: 12, padding: 12 },
  alertTitle: { color: "#8A5A00", fontSize: 12, fontWeight: "900", marginBottom: 5 },
  alertText: { color: "#5B4826", fontSize: 11, paddingVertical: 3 },
  alertLink: { color: "#8A5A00", fontSize: 11, fontWeight: "900", marginTop: 5 },
  bottomNav: { flexDirection: "row", gap: 4, justifyContent: "space-between", padding: 6, borderRadius: 14, borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#F8FAFC" },
  bottomNavDark: { backgroundColor: "#102A43", borderColor: "#1D3A50" },
  bottomNavItem: { flex: 1, minWidth: 0, minHeight: 48, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingVertical: 5, paddingHorizontal: 2 },
  bottomNavItemDark: { backgroundColor: "#102A43" },
  bottomNavIcon: { color: "#102A43", fontSize: 20 },
  bottomNavLabel: { color: "#334155", fontSize: 10, fontWeight: "800", textAlign: "center", marginTop: 2 },
  bottomNavTextDark: { color: "#F1F5F9" },
  footer: { backgroundColor: "#FFFFFF", borderRadius: 12, padding: 11, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#E2E8F0" },
  footerLogo: { color: "#F3D58A", fontSize: 23, fontWeight: "900" },
  footerCopy: { flex: 1 },
  footerName: { color: "#102A43", fontSize: 11, fontWeight: "900" },
  footerTag: { color: "#16A34A", fontSize: 10, fontWeight: "700", marginTop: 3 },
  footerValue: { color: "#166534", fontSize: 11, fontWeight: "900" },
  goalCard: { width: "100%", backgroundColor: "#FFFFFF", borderRadius: 15, padding: 16, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1, overflow: "hidden" },
  goalHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  goalIcon: { color: "#16A34A", fontSize: 30, fontWeight: "900" },
  goalTitle: { color: "#102A43", fontSize: 15, fontWeight: "900" },
  goalMessage: { color: "#102A43", fontSize: 16, fontWeight: "900", marginTop: 8 },
  goalBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12, minHeight: 76 },
  goalButton: { backgroundColor: "#16A34A", borderRadius: 22, paddingHorizontal: 19, paddingVertical: 10, elevation: 2 },
  goalButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  goalChart: { flexDirection: "row", alignItems: "flex-end", gap: 6, height: 72, paddingRight: 15 },
  goalBar: { width: 13, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  goalArrow: { position: "absolute", right: -2, top: -2, color: "#16A34A", fontSize: 50, fontWeight: "900" },
  footerPrivacy: { color: "#64748B", fontSize: 9, marginTop: 3 },

  notice: { color: "#166534", backgroundColor: "#DCFCE7", padding: 10, borderRadius: 9, fontSize: 10 },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(5,15,35,0.58)" },
  drawer: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 23, borderTopRightRadius: 23, padding: 19, paddingBottom: 30, borderTopWidth: 3, borderColor: "#D6A84F" },
  drawerHandle: { width: 42, height: 5, borderRadius: 4, backgroundColor: "#CBD5E1", alignSelf: "center", marginBottom: 17 },
  drawerHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  drawerTitle: { color: "#102A43", fontSize: 19, fontWeight: "900" },
  closeText: { color: "#334155", fontSize: 17, fontWeight: "900" },
  drawerBusiness: { color: "#64748B", fontSize: 12, fontWeight: "700", marginTop: 5, marginBottom: 15 },
  drawerSection: { color: "#64748B", fontSize: 10, fontWeight: "900", letterSpacing: 1.1, marginTop: 9, marginBottom: 4 },
  drawerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: "#EEF2F7" },
  drawerRowText: { color: "#243B53", fontSize: 13, fontWeight: "800" },
  drawerChevron: { color: "#94A3B8", fontSize: 21 },
  drawerFoot: { color: "#8A6415", fontSize: 10, fontWeight: "800", textAlign: "center", marginTop: 17 },
  notificationPanel: { backgroundColor: "#FFFFFF", margin: 18, borderRadius: 18, padding: 17, borderTopWidth: 3, borderColor: "#D6A84F" },
  noticeRow: { backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 11, padding: 12, marginTop: 10 },
  noticeHeading: { color: "#102A43", fontSize: 13, fontWeight: "900" },
  noticeBody: { color: "#475569", fontSize: 12, lineHeight: 18, marginTop: 4 },
  emptyNotice: { color: "#64748B", fontSize: 13, paddingVertical: 22, textAlign: "center" },

  salesHeroCard: { backgroundColor:"#FFFFFF", borderRadius:16, borderWidth:1, borderColor:"#DDE4EC", padding:17, marginBottom:13, elevation:1 },
  salesHeroCardDark: { backgroundColor:"#122234", borderColor:"#233B54" },
  salesHeroTop: { flexDirection:"row", alignItems:"center", justifyContent:"space-between", gap:8 },
  salesHeroLabel: { color:"#566679", fontSize:13, fontWeight:"700" },
  salesHeroAmount: { color:"#0F1B2A", fontSize:30, fontWeight:"900", marginTop:9 },
  salesHeroFoot: { color:"#566679", fontSize:12, marginTop:8 },
  dashboardMuted: { color:"#9AABBE" },
  deltaChip: { borderRadius:18, paddingHorizontal:9, paddingVertical:4 },
  deltaPositive: { backgroundColor:"#DCFCE7" },
  deltaNegative: { backgroundColor:"#FEE2E2" },
  deltaText: { fontSize:10, fontWeight:"800" },
  deltaPositiveText: { color:"#15803D" },
  deltaNegativeText: { color:"#B91C1C" },
  kpiSticky: ({ position:"sticky", top:0, zIndex:50, width:"100%", backgroundColor:"#F3F6FA", paddingTop:7, paddingBottom:7, borderBottomWidth:1, borderBottomColor:"#DCE5EE", elevation:8, shadowColor:"#0B1B30", shadowOpacity:0.08, shadowRadius:6, shadowOffset:{width:0,height:3} } as any),
  kpiStickyDark: { backgroundColor:"#081522", borderBottomColor:"#233B54" },
  kpiGrid: { flexDirection:"row", flexWrap:"wrap", justifyContent:"space-between", gap:8, marginBottom:0 },
  kpiCard: { flex:1, minWidth:0, backgroundColor:"#F6F8FB", borderColor:"#DDE4EC", borderWidth:1, borderRadius:12, padding:10, gap:4 },
  kpiCardLandscape: { flexGrow:1, flexBasis:0, minHeight:94, padding:14, borderRadius:15 },
  kpiCardPortrait: { flexGrow:0, flexBasis:"48%", width:"48%" },
  kpiCardDark: { backgroundColor:"#17293E", borderColor:"#233B54" },
  kpiIcon: { fontSize:19, fontWeight:"900" },
  kpiLabel: { color:"#566679", fontSize:10, fontWeight:"700" },
  kpiValue: { color:"#0F1B2A", fontSize:14, fontWeight:"900" },
  sectionCard: { backgroundColor:"#FFFFFF", borderColor:"#DDE4EC", borderWidth:1, borderRadius:16, padding:16, marginBottom:13, minWidth:0, elevation:1, shadowColor:"#0B1B30", shadowOpacity:0.04, shadowRadius:7, shadowOffset:{width:0,height:2} },
  sectionCardDark: { backgroundColor:"#122234", borderColor:"#233B54" },
  sectionTitle: { color:"#0F1B2A", fontSize:15, fontWeight:"800" },
  sectionHeadingRow: { flexDirection:"row", alignItems:"center", justifyContent:"space-between", gap:8, marginBottom:12 },
  actionGrid: { flexDirection:"row", justifyContent:"space-between", gap:4, marginTop:13 },
  actionItem: { flex:1, minWidth:0, alignItems:"center", gap:6, paddingVertical:5 },  actionIcon: { width:43, height:43, borderRadius:12, alignItems:"center", justifyContent:"center" },
  actionIconText: { fontSize:22, fontWeight:"900" },
  actionLabel: { color:"#243B53", fontSize:10, fontWeight:"700", textAlign:"center" },
  executiveHeading: { flexDirection:"row", alignItems:"center", justifyContent:"space-between", gap:8 },
  executiveCaption: { color:"#64748B", fontSize:11, marginTop:8 },
  executiveAmount: { color:"#102A43", fontSize:27, fontWeight:"900", marginTop:5 },
  executiveMeta: { flexDirection:"row", alignItems:"center", gap:8, marginTop:8 },
  executiveTrend: { borderRadius:14, paddingHorizontal:9, paddingVertical:4 },
  executiveTrendUp: { backgroundColor:"#DCFCE7" },
  executiveTrendDown: { backgroundColor:"#FEE2E2" },
  executiveTrendNeutral: { backgroundColor:"#E2E8F0" },
  executiveTrendText: { fontSize:11, fontWeight:"900" },
  executiveTrendTextUp: { color:"#15803D" },
  executiveTrendTextDown: { color:"#B91C1C" },
  executiveTrendTextNeutral: { color:"#475569" },
  executiveCompare: { color:"#64748B", fontSize:10 },
  liveStatus: { flexDirection:"row", alignItems:"center", gap:5, backgroundColor:"#E8F5EC", borderRadius:12, paddingHorizontal:8, paddingVertical:4 },
  liveDot: { width:6, height:6, borderRadius:4, backgroundColor:"#16A34A" },
  liveStatusText: { color:"#166534", fontSize:9, fontWeight:"900" },
  periodTabs: { flexDirection:"row", gap:6, marginTop:14 },
  periodTab: { flex:1, alignItems:"center", justifyContent:"center", minHeight:32, borderRadius:8, backgroundColor:"#F1F5F9" },
  periodTabActive: { backgroundColor:"#102A43" },
  periodTabDark: { backgroundColor:"#17293E" },
  periodTabText: { color:"#475569", fontSize:11, fontWeight:"800" },
  periodTabTextActive: { color:"#FFFFFF" },
  lineChart: { height:220, marginTop:16, marginBottom:8, position:"relative", borderRadius:12, overflow:"hidden", backgroundColor:"#FBFCFE" },
  lineChartDark: { backgroundColor:"#0D1D2D" },
  chartGridRule: { position:"absolute", left:44, right:4, height:1, backgroundColor:"#E7EDF3" },
  chartGridRuleDark: { backgroundColor:"#26394B" },
  chartYAxisValue: { position:"absolute", left:0, width:38, color:"#8290A0", fontSize:9, fontWeight:"700", textAlign:"right" },
  linePoint: { position:"absolute", width:9, height:9, marginLeft:-4.5, marginTop:-4.5, borderRadius:6, backgroundColor:"#FFFFFF", borderWidth:2.5, borderColor:"#16A34A", zIndex:3 },
  linePointPrevious: { borderColor:"#DC4C4C" },
  linePointLatest: { width:12, height:12, marginLeft:-6, marginTop:-6, backgroundColor:"#16A34A", borderColor:"#D6A84F", borderWidth:2.5 },
  linePointDark: { backgroundColor:"#0D1D2D" },
  lineAxisLabel: { position:"absolute", bottom:4, width:24, color:"#64748B", fontSize:9, fontWeight:"700", textAlign:"center" },
  chartLegendRow: { flexDirection:"row", alignItems:"center", justifyContent:"space-between", marginTop:2 },
  chartLegendLeft: { flexDirection:"row", alignItems:"center", gap:10, flexWrap:"wrap" },
  chartLegendItem: { flexDirection:"row", alignItems:"center", gap:5 },
  chartLegendStroke: { width:18, height:3, borderRadius:2, backgroundColor:"#16A34A" },
  chartLegendStrokePrevious: { width:18, height:3, borderRadius:2, backgroundColor:"#DC4C4C" },
  chartLegendText: { color:"#64748B", fontSize:10, fontWeight:"700" },
  weekTotal: { color:"#15803D", fontSize:12, fontWeight:"900" },
  weekChart: { flexDirection:"row", alignItems:"flex-end", justifyContent:"space-between", gap:5, minHeight:145, paddingTop:8 },
  weekBarColumn: { flex:1, minWidth:0, alignItems:"center", justifyContent:"flex-end", gap:5, height:145 },
  weekBarValue: { color:"#64748B", fontSize:8, fontWeight:"700" },
  weekBarTrack: { height:92, width:"100%", alignItems:"center", justifyContent:"flex-end", borderBottomWidth:1, borderBottomColor:"#DDE4EC" },
  weekBarFill: { width:"68%", minHeight:4, borderTopLeftRadius:5, borderTopRightRadius:5 },
  weekDay: { color:"#566679", fontSize:10, fontWeight:"700" },
  weekChartFoot: { color:"#64748B", fontSize:10, marginTop:10 },
  noticeCount: { backgroundColor:"#FEF3C7", minWidth:22, height:22, borderRadius:11, alignItems:"center", justifyContent:"center", paddingHorizontal:5 },
  noticeCountText: { color:"#92400E", fontSize:11, fontWeight:"900" },
  noticeEmpty: { color:"#64748B", fontSize:12, paddingVertical:8 },
  noticeRowNew: { flexDirection:"row", alignItems:"center", gap:10, paddingVertical:10, borderTopWidth:1, borderTopColor:"#EEF2F7" },
  noticeSymbol: { width:32, height:32, borderRadius:10, backgroundColor:"#FEF3C7", color:"#92400E", textAlign:"center", textAlignVertical:"center", overflow:"hidden", fontSize:18, fontWeight:"900", paddingTop:4 },
  noticeCopy: { flex:1, minWidth:0 },
  noticeHeadingNew: { color:"#243B53", fontSize:12, fontWeight:"800" },
  noticeBodyNew: { color:"#64748B", fontSize:10, marginTop:3, lineHeight:15 },
  noticeArrow: { color:"#94A3B8", fontSize:22, fontWeight:"700" },
  bottomNavNew: { flexDirection:"row", alignItems:"center", justifyContent:"space-between", borderWidth:1, borderColor:"#DDE4EC", borderRadius:14, padding:5, backgroundColor:"#F8FAFC", marginTop:2 },
  bottomNavNewItem: { flex:1, minWidth:0, minHeight:48, alignItems:"center", justifyContent:"center", gap:2, borderRadius:10 },
  bottomNavNewActive: { backgroundColor:"#DCFCE7" },
  bottomNavNewIcon: { color:"#15803D", fontSize:19, fontWeight:"900" },
  bottomNavNewIconDark: { color:"#F1F5F9" },
  bottomNavNewLabel: { color:"#15803D", fontSize:9, fontWeight:"900" },
  bottomNavNewLabelDark: { color:"#F1F5F9" },
  footerPrivacyNew: { color:"#64748B", fontSize:9, textAlign:"center", marginTop:10 },

});