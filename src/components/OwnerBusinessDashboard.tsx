import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Modal, Pressable as NativePressable, StyleSheet, View } from "react-native";
import LocalizedPressable from "./LocalizedPressable";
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

export default function OwnerBusinessDashboard({ darkMode, shopId, sales, products, expenses, debts, refunds, refundsLoaded, pendingSales, notice, online, onNavigate }: Props) {
  const [businessName, setBusinessName] = useState("Biashara Yangu");
  const [ownerName, setOwnerName] = useState("Mmiliki wa Biashara");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [googlePhoto, setGooglePhoto] = useState<string | null>(null);
  const [staffCount, setStaffCount] = useState<number | null>(null);
  const [period, setPeriod] = useState<"Leo" | "Wiki">("Leo");
  const [periodMenu, setPeriodMenu] = useState(false);
  const [heroMediaType, setHeroMediaType] = useState<HeroMediaType | null>(null);
  const [heroMediaUrl, setHeroMediaUrl] = useState<string | null>(null);
  const [chartLiveSales, setChartLiveSales] = useState<ChartSale[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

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
        supabase.from("shop_members").select("user_id,role").eq("shop_id", shopId).neq("role", "owner").then(({ data, error }) => {
          if (active && !error) setStaffCount((data ?? []).length);
        });
      }
      return () => { active = false; authListener.subscription.unsubscribe(); };
    }
    return () => { active = false; };
  }, [shopId]);

  useEffect(() => {
    if (!supabase || !shopId) return;
    let active = true;
    const loadChartSales = async () => {
      const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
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
        if (!active || error || !data) return;
        rows.push(...data);
        if (data.length < pageSize) break;
        offset += pageSize;
      }
      if (active) setChartLiveSales(rows.map((row: any) => ({
        id: row.id, createdAt: row.created_at, total: Number(row.total), status: row.status
      })));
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
    return refundsLoaded ? Array.from(merged.values()).filter(item => item.status !== "pending_sync" && item.status !== "voided") : [];
  }, [sales, chartLiveSales, refundsLoaded]);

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

  const chartCurrentStart = new Date(todayStart);
  if (period === "Wiki") chartCurrentStart.setDate(chartCurrentStart.getDate() - 6);
  const chartPreviousStart = new Date(chartCurrentStart);
  chartPreviousStart.setDate(chartPreviousStart.getDate() - (period === "Leo" ? 1 : 7));
  const chartPreviousEnd = new Date(chartPreviousStart.getTime() + (now.getTime() - chartCurrentStart.getTime()));
  const currentPeriodSales = chartSales.filter(item => {
    const date = new Date(item.createdAt);
    return date >= chartCurrentStart && date <= now;
  });
  const previousPeriodSales = chartSales.filter(item => {
    const date = new Date(item.createdAt);
    return date >= chartPreviousStart && date < chartPreviousEnd;
  });
  const chartTotal = currentPeriodSales.reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(chartCurrentStart, new Date(now.getTime() + 1));
  const previousPeriodTotal = previousPeriodSales.reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(chartPreviousStart, chartPreviousEnd);
  const changePct = previousPeriodTotal > 0
    ? ((chartTotal - previousPeriodTotal) / previousPeriodTotal) * 100
    : chartTotal > 0 ? 100 : 0;
  const trendLabel = !refundsLoaded ? "Inapakia historia ya refunds" : previousPeriodTotal === 0
    ? (chartTotal > 0 ? "Mauzo mapya" : "Hakuna mauzo")
    : (changePct >= 0 ? "+" : "") + Math.round(changePct) + "% dhidi ya " + (period === "Leo" ? "jana" : "wiki iliyopita");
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
      return { label: start.toLocaleDateString("sw-TZ", { weekday: "short" }), amount };
    });
  }, [chartSales, period, now, refunds, refundsLoaded]);
  const chartMax = Math.max(1, ...chartPoints.map(point => point.amount));
  const chartCoords = chartPoints.map((point, index) => ({
    x: 7 + index * (126 / Math.max(1, chartPoints.length - 1)),
    y: 91 - (point.amount / chartMax) * 68,
  }));
  const peakIndex = chartPoints.reduce((best, point, index) =>
    point.amount > chartPoints[best].amount ? index : best, 0);

  const smoothCoords = smoothLinePoints(chartCoords);

  return <View style={[s.container,darkMode&&{backgroundColor:"#081522"}]}>
    <View style={[s.hero,darkMode&&{backgroundColor:"#081522"}]}>
      <View style={s.topBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Fungua mipangilio" onPress={() => onNavigate("Settings")} style={s.headerIcon}>
          <Text style={s.headerIconText}>☰</Text>
        </Pressable>
        <View style={s.topBarRight}>
          
          <Pressable accessibilityLabel="Arifa za biashara" onPress={() => setNotificationsOpen(true)} style={s.headerIcon}>
            <Text style={s.headerIconText}>♧</Text>{(lowStock.length > 0 || pendingSales.length > 0) && <View style={s.notificationDot} />}
          </Pressable>
        </View>
      </View>
      <View style={s.heroIdentity}>
        <View style={s.singleLogoWrap}>
          {heroMediaUrl && (heroMediaType === "business_logo" || heroMediaType === "owner_photo") ? <Image source={{ uri: heroMediaUrl }} resizeMode="contain" style={s.singleLogo} /> : <View style={s.logoEmpty}><View style={s.logoMark}><Text style={s.logoCamera}>G</Text></View><Text style={s.logoAdd}>ADD YOUR LOGO</Text><Text style={s.logoHint}>Nembo ya biashara</Text></View> }
        </View>
        <View style={s.heroIdentityCopy}>
          <Text numberOfLines={2} style={[s.businessName,darkMode&&{color:"#F4F7FA"}]}>{businessName}</Text>
          <View style={s.heroStatusRow}>
            <View style={s.verifiedPill}><Text style={s.verifiedCheck}>✓</Text><Text style={s.verifiedText}>Biashara Yako</Text></View>
            <Text style={s.onlineText}>{online === false ? "● OFFLINE" : online === true ? "● ONLINE" : "● INAANGALIA MUUNGANISHO"}</Text>
          </View>
        </View>
      </View>
      <View style={s.ownerWelcomeBanner}>
        <View accessibilityLabel={"Picha ya akaunti ya Google: " + ownerName} style={s.ownerAvatarPicker}>
          <View style={s.ownerWelcomeAvatar}>
            {googlePhoto ? <Image source={{ uri: googlePhoto }} style={s.ownerAvatarPhoto} /> : <Text style={s.ownerWelcomeAvatarIcon}>{(ownerName.trim()[0] || "M").toUpperCase()}</Text>}
            <View style={s.ownerCrownBadge}><Text style={s.ownerCrownBadgeText}>♛</Text></View>
          </View>
        </View>
        <View style={s.ownerWelcomeCopy}>
          <Text style={s.ownerWelcome}>Karibu Tena!</Text>
          <Text numberOfLines={1} style={s.ownerProfileName}>{ownerName}</Text>
          {!!ownerEmail && <Text numberOfLines={1} style={s.ownerProfileEmail}>{ownerEmail}</Text>}
          <View style={s.ownerRoleBadge}><View style={s.ownerRoleDot}/><Text style={s.ownerRoleText}>BUSINESS OWNER</Text></View>
        </View>
      </View>
    </View>

    <View style={[s.lowerContent,darkMode&&{backgroundColor:"#081522"}]}>
      <View style={s.serviceGrid}>
        <Pressable onPress={() => onNavigate("POS")} style={[s.serviceTile,darkMode&&s.serviceTileDark]}>
          <View style={s.serviceAccent}/><Text style={[s.serviceIcon,darkMode&&s.serviceIconDark]}>🛒</Text><Text style={[s.serviceLabel,darkMode&&s.serviceLabelDark]}>Mauzo ya Leo</Text>
        </Pressable>
        <Pressable onPress={() => onNavigate("Stock")} style={[s.serviceTile,darkMode&&s.serviceTileDark]}>
          <View style={s.serviceAccent}/><Text style={[s.serviceIcon,darkMode&&s.serviceIconDark]}>📦</Text><Text style={[s.serviceLabel,darkMode&&s.serviceLabelDark]}>Stock Kuu</Text>
        </Pressable>
        <Pressable onPress={() => onNavigate("Staff")} style={[s.serviceTile,darkMode&&s.serviceTileDark]}>
          <View style={s.serviceAccent}/><Text style={[s.serviceIcon,darkMode&&s.serviceIconDark]}>👥</Text><Text style={[s.serviceLabel,darkMode&&s.serviceLabelDark]}>Wafanyakazi</Text>
        </Pressable>
        <Pressable onPress={() => onNavigate("Reports")} style={[s.serviceTile,darkMode&&s.serviceTileDark]}>
          <View style={s.serviceAccent}/><Text style={[s.serviceIcon,darkMode&&s.serviceIconDark]}>📄</Text><Text style={[s.serviceLabel,darkMode&&s.serviceLabelDark]}>Ripoti</Text>
        </Pressable>
      </View>

      <View style={[s.summarySection,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
        <View style={s.summaryHeading}><Text style={s.summaryIcon}>▥</Text><Text style={[s.summaryTitle,darkMode&&{color:"#F4F7FA"}]}>Muhtasari wa Biashara</Text><Text style={s.summaryPeriod}>Leo</Text></View>
        <View style={s.summaryGrid}>
          <View style={[s.summaryTile,darkMode&&s.summaryTileDark]}><Text style={s.summaryTileIcon}>🛒</Text><Text style={[s.summaryTileLabel,darkMode&&{color:"#F4F7FA"}]}>Mauzo ya Leo</Text><View style={s.loadingValue}>{refundsLoaded ? <Text numberOfLines={1} style={[s.summaryTileValue,darkMode&&{color:"#F4F7FA"}]}>{formatTZS(todaySales.reduce((sum, item) => sum + item.total, 0) - refundAmountBetween(todayStart, new Date(now.getTime() + 1)))}</Text> : <><ActivityIndicator size="small" color={darkMode ? "#6EE7B7" : "#15803D"} /><Text style={[s.loadingLabel,darkMode&&{color:"#CBD5E1"}]}>Inapakia mauzo...</Text></>}</View></View>
          <View style={[s.summaryTile,darkMode&&s.summaryTileDark]}><Text style={s.summaryTileIcon}>📦</Text><Text style={[s.summaryTileLabel,darkMode&&{color:"#CBD5E1"}]}>Bidhaa Hai</Text><Text style={[s.summaryTileValue,darkMode&&{color:"#F4F7FA"}]}>{activeProducts}</Text></View>
          <View style={[s.summaryTile,darkMode&&s.summaryTileDark]}><Text style={[s.summaryTileIcon]}>👛</Text><Text style={[s.summaryTileLabel,darkMode&&{color:"#CBD5E1"}]}>Madeni</Text><Text numberOfLines={1} style={[s.summaryTileValue,darkMode&&{color:"#F4F7FA"}]}>{formatTZS(debts.reduce((sum, item) => sum + item.balance, 0))}</Text></View>
          <View style={[s.summaryTile,darkMode&&s.summaryTileDark]}><Text style={s.summaryTileIcon}>💰</Text><Text style={[s.summaryTileLabel,darkMode&&{color:"#CBD5E1"}]}>Thamani ya Stock</Text><Text numberOfLines={1} style={[s.summaryTileValue,darkMode&&{color:"#F4F7FA"}]}>{formatTZS(stockValue)}</Text></View>
        </View>
      </View>

      <View style={s.midSection}>
        <View style={[s.chartCard, s.splitCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
          <View style={s.cardHeader}>
            <View style={s.chartTitleRow}><Text style={s.chartTitleIcon}>▥</Text><Text style={[s.cardTitle,darkMode&&{color:"#F4F7FA"}]}>Muhtasari wa Mauzo</Text></View>
            <Pressable onPress={() => setPeriodMenu(value => !value)} style={s.periodSelect}>
              <Text style={s.periodSelectText}>{period}⌄</Text>
            </Pressable>
          </View>
          {periodMenu && <View style={s.periodOptions}>
            {(["Leo", "Wiki"] as const).map(option => <Pressable key={option} onPress={() => { setPeriod(option); setPeriodMenu(false); }} style={s.periodOption}><Text style={s.periodOptionText}>{option}</Text></Pressable>)}
          </View>}
          <View style={s.chartTotalRow}>{refundsLoaded ? <Text numberOfLines={1} style={[s.chartTotal,darkMode&&{color:"#F4F7FA"}]}>{formatTZS(chartTotal)}</Text> : <><ActivityIndicator size="small" color={darkMode ? "#6EE7B7" : "#15803D"} /><Text style={[s.chartLoadingText,darkMode&&{color:"#CBD5E1"}]}>Inapakia muhtasari wa mauzo...</Text></>}</View>
          <View style={s.chartLegend}><Text style={[s.chartSubLabel,darkMode&&{color:"#F4F7FA"}]}>Mauzo {period.toLowerCase()}</Text><Text style={[s.trendPill, { color: chartColor }]}>{trendLabel}</Text></View>
          {refundsLoaded ? <>
          <View style={s.chartPlot}>
            <View style={[s.chartGridLine, { top: 22 }]} /><View style={[s.chartGridLine, { top: 57 }]} />
            <View style={s.chartYAxis}><Text style={s.axisSmall}>{formatTZS(chartMax)}</Text><Text style={s.axisSmall}>0</Text></View>
            {chartPoints.map((point, index) => {
              const coord = chartCoords[index];
              const barHeight = Math.max(2, (point.amount / chartMax) * 70);
              return <View key={"fill-" + point.label} style={[s.areaColumn, { left: coord.x - 5, height: barHeight, backgroundColor: chartColor }]} />;
            })}
            {smoothCoords.slice(1).map((point, index) => {
              const previous = smoothCoords[index];
              const dx = point.x - previous.x; const dy = point.y - previous.y;
              return <View key={"line-" + index} style={[s.lineSegment, { left: previous.x, top: previous.y, width: Math.sqrt(dx * dx + dy * dy), backgroundColor: chartColor, transform: [{ rotate: Math.atan2(dy, dx) * 180 / Math.PI + "deg" }] }]} />;
            })}
            {chartCoords.map((point, index) => <View key={"dot-" + index} style={[s.chartDot, { left: point.x - 3.5, top: point.y - 3.5, borderColor: chartColor }]} />)}
            <View style={[s.chartCallout, { left: Math.min(92, Math.max(4, chartCoords[peakIndex].x - 20)), borderColor: chartColor }]}><Text style={[s.chartCalloutText, { color: chartColor }]}>{formatTZS(chartPoints[peakIndex].amount)}</Text></View>
          </View>
          <View style={s.chartAxis}>{chartPoints.map(point => <Text key={point.label} style={s.axisText}>{period === "Leo" ? point.label.slice(0, 2) : point.label.slice(0, 3)}</Text>)}</View>
          <Text style={s.chartFoot}>Hujisasisha mauzo yanapoingia · Ulinganisho wa kipindi kilichopita</Text>
          </> : <View style={[s.chartLoadingPanel,darkMode&&{backgroundColor:"#173247",borderColor:"#2B4B61"}]}><ActivityIndicator size="large" color={darkMode ? "#6EE7B7" : "#15803D"} /><Text style={[s.chartLoadingText,darkMode&&{color:"#CBD5E1"}]}>Tunasoma taarifa za mauzo...</Text><Text style={[s.chartFoot,darkMode&&{color:"#CBD5E1"}]}>Taarifa zitaonekana zikishapakiwa.</Text></View>}
        </View>

        <View style={[s.quickCard, s.splitCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
          <View style={s.quickTitleRow}><Text style={s.quickBolt}>ϟ</Text><Text style={[s.cardTitle,darkMode&&{color:"#F4F7FA"}]}>Vitendo vya Haraka</Text></View>
          <Pressable onPress={() => onNavigate("Stock")} style={s.quickRow}><Text style={[s.quickBadge, { backgroundColor: "#16A34A" }]}>＋</Text><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>Ongeza Bidhaa</Text><Text style={s.chevron}>›</Text></Pressable>
          <Pressable onPress={() => onNavigate("Staff")} style={s.quickRow}><Text style={[s.quickBadge, { backgroundColor: "#2563EB" }]}>♟</Text><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>Ongeza Mfanyakazi</Text><Text style={s.chevron}>›</Text></Pressable>
          <Pressable onPress={() => onNavigate("Reports")} style={s.quickRow}><Text style={[s.quickBadge, { backgroundColor: "#D69E0B" }]}>▥</Text><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>Angalia Ripoti</Text><Text style={s.chevron}>›</Text></Pressable>
          <Pressable onPress={() => onNavigate("Stock")} style={s.quickRow}><Text style={[s.quickBadge, { backgroundColor: "#2563EB" }]}>↓</Text><Text style={[s.quickLabel,darkMode&&{color:"#F4F7FA"}]}>Dhibiti Stock</Text><Text style={s.chevron}>›</Text></Pressable>
        </View>
      </View>

      <View style={[s.systemCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
        <View style={s.systemHeading}><Text style={s.systemBell}>♧</Text><Text style={[s.cardTitle,darkMode&&{color:"#F4F7FA"}]}>Taarifa za Mfumo</Text></View>
        {lowStock.length > 0 && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#F59E0B"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>{lowStock.length} bidhaa zinahitaji kuongezewa stock</Text><Text style={s.chevron}>›</Text></View>}
        {pendingSales.length > 0 && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#2563EB"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>{pendingSales.length} mauzo yanasubiri kusawazishwa</Text><Text style={s.chevron}>›</Text></View>}
        {online === false && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#EA580C"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>Hakuna muunganisho wa intaneti kwa sasa</Text><Text style={s.chevron}>›</Text></View>}
        {lowStock.length === 0 && pendingSales.length === 0 && online !== false && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#16A34A"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>Biashara yako iko tayari — hakuna tahadhari mpya</Text><Text style={s.chevron}>›</Text></View>}
        {!!notice && <View style={s.systemRow}><View style={[s.systemDot,{backgroundColor:"#7C3AED"}]}/><Text style={[s.systemText,darkMode&&{color:"#F4F7FA"}]}>{notice}</Text><Text style={s.chevron}>›</Text></View>}
      </View>
      {lowStock.length > 0 && <View style={s.stockAlert}>
        <Text style={s.alertTitle}>Tahadhari ya Stock · {lowStock.length}</Text>
        {lowStock.slice(0, 3).map(item => <Text key={item.id} style={s.alertText}>{item.name} — {item.stockQuantity} {item.unit}</Text>)}
        <Pressable onPress={() => onNavigate("Stock")}><Text style={s.alertLink}>Fungua Stock →</Text></Pressable>
      </View>}
      <View style={[s.bottomNav,darkMode&&s.bottomNavDark]}>
        <Pressable onPress={() => onNavigate("POS")} style={[s.bottomNavItem,darkMode&&s.bottomNavItemDark]}><Text style={[s.bottomNavIcon,darkMode&&s.bottomNavTextDark]}>🛒</Text><Text style={[s.bottomNavLabel,darkMode&&s.bottomNavTextDark]}>Mauzo</Text></Pressable>
        <Pressable onPress={() => onNavigate("Stock")} style={[s.bottomNavItem,darkMode&&s.bottomNavItemDark]}><Text style={[s.bottomNavIcon,darkMode&&s.bottomNavTextDark]}>📦</Text><Text style={[s.bottomNavLabel,darkMode&&s.bottomNavTextDark]}>Stock</Text></Pressable>
        <Pressable onPress={() => onNavigate("Staff")} style={[s.bottomNavItem,darkMode&&s.bottomNavItemDark]}><Text style={[s.bottomNavIcon,darkMode&&s.bottomNavTextDark]}>👥</Text><Text style={[s.bottomNavLabel,darkMode&&s.bottomNavTextDark]}>Wafanyakazi</Text></Pressable>
        <Pressable onPress={() => onNavigate("Reports")} style={[s.bottomNavItem,darkMode&&s.bottomNavItemDark]}><Text style={[s.bottomNavIcon,darkMode&&s.bottomNavTextDark]}>▤</Text><Text style={[s.bottomNavLabel,darkMode&&s.bottomNavTextDark]}>Ripoti</Text></Pressable>
      </View>
      <View style={[s.footer,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}><View style={s.footerCopy}><Text style={[s.footerName,darkMode&&{color:"#F4F7FA"}]}>{businessName}</Text><Text style={s.footerTag}>Smart Business Better Future</Text><Text style={s.footerPrivacy}>Your Business, Your Data, Your Privacy.</Text></View><Text style={s.footerValue}>{formatTZS(stockValue)}</Text></View>
      <View style={[s.goalCard,darkMode&&{backgroundColor:"#102438",borderColor:"#1D3A50"}]}>
        <View style={s.goalHeading}><Text style={s.goalIcon}>◎</Text><Text style={[s.goalTitle,darkMode&&{color:"#F4F7FA"}]}>Malengo ya Biashara</Text></View>
        <Text style={[s.goalMessage,darkMode&&{color:"#F4F7FA"}]}>Pamoja Tunaijenga Biashara Yako</Text>
        <View style={s.goalBottom}>
          <Pressable onPress={() => onNavigate("Reports")} style={s.goalButton}><Text style={s.goalButtonText}>Anza Sasa →</Text></Pressable>
          <View style={s.goalChart} accessibilityLabel="Grafu ya ukuaji wa biashara">
            {chartPoints.slice(-4).map((point, index) => (
              <View key={point.label} style={[s.goalBar, {
                height: Math.max(8, (point.amount / chartMax) * 62),
                backgroundColor: ["#94A3B8", "#64748B", "#2D8A72", "#159A70"][index]
              }]} />
            ))}
            <Text style={s.goalArrow}>↗</Text>
          </View>
        </View>
      </View>
      {!!pendingSales.length && <Text style={s.notice}>{pendingSales.length} mauzo yanasubiri kusawazishwa.</Text>}
      {!!notice && <Text style={s.notice}>{notice}</Text>}
    </View>

    <Modal visible={notificationsOpen} transparent animationType="fade" onRequestClose={() => setNotificationsOpen(false)}>
      <Pressable style={s.modalBackdrop} onPress={() => setNotificationsOpen(false)}>
        <Pressable style={[s.notificationPanel,darkMode&&{backgroundColor:"#102438",borderColor:"#2B4B61"}]} onPress={() => {}}>
          <View style={s.drawerHeader}><Text style={[s.drawerTitle,darkMode&&{color:"#F4F7FA"}]}>Arifa za Biashara</Text><Pressable onPress={() => setNotificationsOpen(false)}><Text style={s.closeText}>✕</Text></Pressable></View>
          {lowStock.length === 0 && pendingSales.length === 0 && !notice ? <Text style={[s.emptyNotice,darkMode&&{color:"#F4F7FA"}]}>Hakuna arifa mpya kwa sasa.</Text> : <>
            {lowStock.length > 0 && <Pressable onPress={() => { setNotificationsOpen(false); onNavigate("Stock"); }} style={[s.noticeRow,darkMode&&{backgroundColor:"#173247",borderColor:"#2B4B61"}]}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>Stock inakaribia kuisha</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{lowStock.length} bidhaa ziko chini ya kiwango cha kuagiza.</Text></Pressable>}
            {pendingSales.length > 0 && <View style={[s.noticeRow,darkMode&&{backgroundColor:"#173247",borderColor:"#2B4B61"}]}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>Mauzo yanasubiri kusawazishwa</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{pendingSales.length} mauzo yanasubiri muunganisho wa mtandao.</Text></View>}
            {!!notice && <View style={s.noticeRow}><Text style={[s.noticeHeading,darkMode&&{color:"#F4F7FA"}]}>Taarifa ya mfumo</Text><Text style={[s.noticeBody,darkMode&&{color:"#F4F7FA"}]}>{notice}</Text></View>}
          </>}
        </Pressable>
      </Pressable>
    </Modal>
  </View>;
}

const s = StyleSheet.create({
  container: { backgroundColor: "#FFFFFF", paddingBottom: 20, gap: 0 },
  hero: { backgroundColor: "#FFFFFF", paddingHorizontal: 13, paddingTop: 4, paddingBottom: 15 },
  topBar: { flexDirection: "row", flexWrap: "nowrap", alignItems: "center", justifyContent: "space-between", minHeight: 44, gap: 5 },
  topBarRight: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 9, flex: 1, minWidth: 0 },
  ownerWelcomeBanner: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, minHeight: 112, borderRadius: 18, borderWidth: 1, borderColor: "#DCE5EE", backgroundColor: "#102A4C", marginTop: 12, marginBottom: 4, elevation: 2, shadowColor: "#102438", shadowOpacity: 0.12, shadowRadius: 7, shadowOffset: { width: 0, height: 3 } },
  ownerAvatarPicker: { position: "relative" },
  ownerAvatarPhoto: { width: 60, height: 60, borderRadius: 30 },
  ownerWelcomeAvatar: { width: 66, height: 66, borderRadius: 33, overflow: "visible", backgroundColor: "#173F70", borderWidth: 2, borderColor: "#D8B65A", alignItems: "center", justifyContent: "center" },
  ownerWelcomeAvatarIcon: { color: "#FFFFFF", fontSize: 34, fontWeight: "900" },
  ownerCrownBadge: { position: "absolute", top: -5, right: -5, width: 25, height: 25, borderRadius: 13, backgroundColor: "#EAB308", borderWidth: 2, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  ownerCrownBadgeText: { color: "#0F172A", fontSize: 18, fontWeight: "900" },
  ownerWelcomeCopy: { flex: 1, minWidth: 0 },
  ownerWelcome: { color: "#E9C96D", fontSize: 15, fontWeight: "900", letterSpacing: 0.3 },
  ownerProfileName: { color: "#FFFFFF", fontSize: 19, fontWeight: "900", marginTop: 3, letterSpacing: 0.1 },
  ownerProfileEmail: { color: "#F1F5F9", fontSize: 11, fontWeight: "600", marginTop: 3 },
  ownerRoleBadge: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, backgroundColor: "#0B6B55", borderColor: "#41D5A2", borderWidth: 1, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 5, marginTop: 7 },
  ownerRoleDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#4ADE80" },
  ownerRoleText: { color: "#F0FFF8", fontSize: 13, fontWeight: "900", letterSpacing: 1.1 },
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
  heroIdentity: { flexDirection: "row", alignItems: "center", justifyContent: "flex-start", marginTop: 8, gap: 13, minHeight: 82 },
  singleLogoWrap: { width: 88, height: 76, flexShrink: 0, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF", borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0", overflow: "hidden" },
  logoEmpty: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center", backgroundColor: "#F8FAFC", padding: 4, gap: 1 },
  logoMark: { width: 30, height: 30, borderRadius: 9, backgroundColor: "#E8F7F0", borderWidth: 1, borderColor: "#B7E4CE", alignItems: "center", justifyContent: "center" },
  logoCamera: { color: "#116B4A", fontSize: 21, fontWeight: "900" },
  logoAdd: { color: "#0B1F4A", fontSize: 8, fontWeight: "900", letterSpacing: 0.3, marginTop: 3, textAlign: "center" },
  logoHint: { color: "#475569", fontSize: 7, fontWeight: "600", marginTop: 2, textAlign: "center" },
  singleLogo: { width: "100%", height: "100%" },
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
  heroIdentityCopy: { flex: 1, minWidth: 0, justifyContent: "center", gap: 3 },
  heroStatusRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  businessName: { color: "#0B1F4A", fontSize: 19, fontWeight: "900", letterSpacing: -0.2 },
  heroTag: { color: "#E0F2FE", fontSize: 10, fontWeight: "800", marginTop: 4 },
  onlineText: { color: "#166534", fontSize: 10, fontWeight: "900", marginTop: 0 },
  heroMedia: { width: 76, height: 76, borderRadius: 15, borderWidth: 2, borderColor: "#F2D99F", backgroundColor: "#075985", alignItems: "center", justifyContent: "center" },
  heroImage: { width: 72, height: 72, borderRadius: 13 },
  heroPlaceholder: { color: "#155EEF", fontSize: 27, fontWeight: "900" },
  cameraBadge: { position: "absolute", right: -5, bottom: -5, width: 21, height: 21, borderRadius: 11, backgroundColor: "#15803D", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#FFFFFF" },
  cameraBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  lowerContent: { backgroundColor: "#FFFFFF", paddingHorizontal: 14, paddingTop: 14, gap: 14 },
  serviceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "space-between" },
  serviceTile: { width: "48%", minHeight: 104, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 12, justifyContent: "center", alignItems: "center", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E2E8F0", elevation: 1, shadowColor: "#0F172A", shadowOpacity: 0.04, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
  serviceTileDark: { backgroundColor: "#102438", borderColor: "#1D3A50" },
  serviceAccent: { width: 26, height: 3, borderRadius: 2, backgroundColor: "#159A70", marginBottom: 8 },
  serviceIcon: { color: "#173247", fontSize: 32, fontWeight: "900" },
  serviceIconDark: { color: "#DCE8F5" },
  serviceLabel: { color: "#102438", fontSize: 13, fontWeight: "800", marginTop: 5, textAlign: "center" },
  serviceLabelDark: { color: "#F1F5F9" },
  
  summarySection: { gap: 12, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 16, padding: 14 },
  summaryHeading: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "transparent", paddingHorizontal: 1, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: "#E2E8F0" },
  summaryIcon: { color: "#159A70", fontSize: 25, fontWeight: "900" },
  summaryTitle: { color: "#102438", fontSize: 16, fontWeight: "900", flex: 1 },
  summaryPeriod: { color: "#166B50", backgroundColor: "#EAF7F1", borderRadius: 14, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 5, fontSize: 10, fontWeight: "900" },
  summaryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "space-between" },
  summaryTile: { width: "48%", minHeight: 112, backgroundColor: "#FFFFFF", borderRadius: 12, borderWidth: 1, borderColor: "#E2E8F0", padding: 12, justifyContent: "center" },
  summaryTileDark: { backgroundColor: "#173247", borderColor: "#2B4B61" },
  summaryTileIcon: { fontSize: 28 },
  summaryTileLabel: { color: "#475569", fontSize: 12, fontWeight: "700", marginTop: 5 },
  summaryTileValue: { color: "#102438", fontSize: 18, fontWeight: "900", marginTop: 4 },
  loadingValue: { minHeight: 28, flexDirection: "row", alignItems: "center", gap: 7, marginTop: 4 },
  loadingLabel: { color: "#475569", fontSize: 10, fontWeight: "700" },
  systemCard: { backgroundColor: "#FFFFFF", borderRadius: 15, padding: 16, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1, gap: 4 },
  systemHeading: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 3 },
  systemBell: { color: "#159A70", fontSize: 25, fontWeight: "900" },
  systemRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
  systemDot: { width: 8, height: 8, borderRadius: 5 },
  systemText: { flex: 1, color: "#334155", fontSize: 13, fontWeight: "700" },
  midSection: { flexDirection: "column", alignItems: "stretch", gap: 10 },
  splitCard: { width: "100%", minWidth: 0 },
  chartCard: { backgroundColor: "#FFFFFF", borderRadius: 15, padding: 16, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1 },
  quickCard: { backgroundColor: "#FFFFFF", borderRadius: 15, padding: 16, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1 },
  cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 3 },
  cardTitle: { color: "#0B1F4A", fontSize: 14, fontWeight: "900", flexShrink: 1 },
  chartTitleRow: { flexDirection: "row", alignItems: "center", gap: 4, flex: 1 },
  chartTitleIcon: { color: "#0B1F4A", fontSize: 34, fontWeight: "900" },
  quickTitleRow: { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 2 },
  quickBolt: { color: "#159A70", fontSize: 27, fontWeight: "900" },
  periodSelect: { backgroundColor: "#EFF6FF", paddingHorizontal: 7, paddingVertical: 5, borderRadius: 7 },
  periodSelectText: { color: "#155EEF", fontSize: 9, fontWeight: "900" },
  periodOptions: { position: "absolute", zIndex: 5, right: 8, top: 35, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DBEAFE", borderRadius: 7, elevation: 4 },
  periodOption: { paddingHorizontal: 12, paddingVertical: 7 },
  periodOptionText: { color: "#0B1F4A", fontSize: 10, fontWeight: "800" },
  chartTotal: { color: "#0B1F4A", fontSize: 13, fontWeight: "900", marginTop: 8 },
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
  lineSegment: { position: "absolute", height: 2.5, borderRadius: 3, zIndex: 2 },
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
  bottomNavDark: { backgroundColor: "#102438", borderColor: "#1D3A50" },
  bottomNavItem: { flex: 1, minWidth: 0, minHeight: 48, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingVertical: 5, paddingHorizontal: 2 },
  bottomNavItemDark: { backgroundColor: "#173247" },
  bottomNavIcon: { color: "#173247", fontSize: 20 },
  bottomNavLabel: { color: "#334155", fontSize: 10, fontWeight: "800", textAlign: "center", marginTop: 2 },
  bottomNavTextDark: { color: "#F1F5F9" },
  footer: { backgroundColor: "#FFFFFF", borderRadius: 12, padding: 11, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: "#E2E8F0" },
  footerLogo: { color: "#F2D99F", fontSize: 23, fontWeight: "900" },
  footerCopy: { flex: 1 },
  footerName: { color: "#0B1F4A", fontSize: 11, fontWeight: "900" },
  footerTag: { color: "#159A70", fontSize: 10, fontWeight: "700", marginTop: 3 },
  footerValue: { color: "#166B50", fontSize: 11, fontWeight: "900" },
  goalCard: { width: "100%", backgroundColor: "#FFFFFF", borderRadius: 15, padding: 16, borderWidth: 1, borderColor: "#E2E8F0", elevation: 1, overflow: "hidden" },
  goalHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  goalIcon: { color: "#159A70", fontSize: 30, fontWeight: "900" },
  goalTitle: { color: "#102438", fontSize: 15, fontWeight: "900" },
  goalMessage: { color: "#102438", fontSize: 16, fontWeight: "900", marginTop: 8 },
  goalBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12, minHeight: 76 },
  goalButton: { backgroundColor: "#159A70", borderRadius: 22, paddingHorizontal: 19, paddingVertical: 10, elevation: 2 },
  goalButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  goalChart: { flexDirection: "row", alignItems: "flex-end", gap: 6, height: 72, paddingRight: 15 },
  goalBar: { width: 13, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  goalArrow: { position: "absolute", right: -2, top: -2, color: "#159A70", fontSize: 50, fontWeight: "900" },
  footerPrivacy: { color: "#64748B", fontSize: 9, marginTop: 3 },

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
