import React, { useEffect, useMemo, useRef } from "react";
import { Animated, ScrollView, StyleSheet, Text, View } from "react-native";
import type { Expense, Product, Sale } from "../domain/types";
import { netProfit, type RefundRecord } from "../domain/money";

type Props = {
  sales: Sale[];
  products: Product[];
  expenses: Expense[];
  refunds: RefundRecord[];
  darkMode: boolean;
  language: "sw" | "en";
  online: boolean | null;
  databaseConfigured: boolean;
};

const money = (value: number) => "TZS " + Math.round(value).toLocaleString("en-TZ");
const dayKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });

function ecgSegments(values: Array<number | null>, color: string) {
  const finiteValues = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (finiteValues.length < 2) return [];
  const min = Math.min(...finiteValues);
  const max = Math.max(...finiteValues);
  const span = max - min || 1;
  const points = values.map((value, index) => value === null || !Number.isFinite(value) ? null : [
    (index / Math.max(1, values.length - 1)) * 480,
    36 - ((value - min) / span) * 28
  ] as [number, number] | null);
  const segments: React.ReactNode[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (!start || !end) continue;
    const [x1, y1] = start;
    const [x2, y2] = end;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.sqrt(dx * dx + dy * dy);
    const angle = Math.atan2(dy, dx) + "rad";
    segments.push(<View key={String(i)} style={{
      position: "absolute", left: (x1 + x2) / 2 - length / 2,
      top: (y1 + y2) / 2 - 1, width: length, height: 2,
      borderRadius: 2, backgroundColor: color, opacity: 0.96,
      shadowColor: color, shadowOpacity: 0.9, shadowRadius: 5,
      elevation: 3, transform: [{ rotate: angle }]
    }} />);
  }
  return segments;
}

function Wave({ points, color }: { points: Array<number | null>; color: string }) {
  const offset = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(offset, { toValue: -480, duration: 8400, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [offset]);
  const segments = useMemo(() => ecgSegments(points, color), [points, color]);
  return <View style={styles.wave}>
    <View style={styles.ecgClip}>
      <Animated.View style={[styles.ecgTrack, { transform: [{ translateX: offset }] }]}>
        {segments}
        <View pointerEvents="none" style={{ position: "absolute", left: 480, top: 0, width: 480, height: 42 }}>{segments}</View>
      </Animated.View>
    </View>
  </View>;
}

export default function BusinessICUMonitor({ sales, products, expenses, refunds, darkMode, language, online, databaseConfigured }: Props) {
  const sw = language === "sw";
  const data = useMemo(() => {
    const now = new Date();
    const keys = Array.from({ length: 7 }, (_, index) => {
      const d = new Date(now); d.setDate(now.getDate() - (6 - index)); return dayKey(d);
    });
    const countable = sales.filter(s => s.status !== "voided" && s.status !== "pending_sync");
    const todayKey = dayKey(now);
    const todaySales = countable.filter(s => dayKey(new Date(s.createdAt)) === todayKey);
    const todayRefunds = refunds.filter(r => dayKey(new Date(r.createdAt)) === todayKey);
    const todayExpenses = expenses.filter(e => !e.voidedAt && dayKey(new Date(e.expenseDate || e.createdAt)) === todayKey);
    const todayRevenue = todaySales.reduce((sum, s) => sum + Number(s.total || 0), 0) - todayRefunds.reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
    const todayProfit = netProfit(todaySales, todayExpenses, todayRefunds);
    const trend = keys.map(key => countable.filter(s => dayKey(new Date(s.createdAt)) === key).reduce((sum, s) => sum + Number(s.total || 0), 0) - refunds.filter(refund => dayKey(new Date(refund.createdAt)) === key).reduce((sum, refund) => sum + Number(refund.amount || 0), 0));
    const profitTrend = keys.map(key => netProfit(
      countable.filter(s => dayKey(new Date(s.createdAt)) === key),
      expenses.filter(e => !e.voidedAt && dayKey(new Date(e.expenseDate || e.createdAt)) === key),
      refunds.filter(r => dayKey(new Date(r.createdAt)) === key)
    ));
    const low = products.filter(p => p.active && Number(p.stockQuantity) <= Number(p.reorderLevel));
    const totalUnits = products.filter(p => p.active).reduce((sum, p) => sum + Math.max(0, Number(p.stockQuantity) || 0), 0);
    const risk = products.filter(p => p.active).length ? Math.round((low.length / products.filter(p => p.active).length) * 100) : 0;
    return { todayRevenue, todayProfit, trend, profitTrend, low, totalUnits, risk, saleCount: todaySales.length, productCount: products.filter(p => p.active).length };
  }, [sales, products, expenses, refunds]);

  const bg = darkMode ? "#071A35" : "#F1F5F9";
  const card = darkMode ? "#0D2B52" : "#FFFFFF";
  const border = darkMode ? "#1C4770" : "#D5E0EA";
  const fg = darkMode ? "#F4F8FC" : "#102A43";
  const muted = darkMode ? "#A9C0D5" : "#60758A";
  const labels = sw ? ["Mauzo","Stock","Faida","Hatari"] : ["Sales","Stock","Profit","Risk"];
  const alerts = [
    ...data.low.slice(0, 3).map(p => ({ level: "warning", text: (sw ? "Stock iko chini: " : "Low stock: ") + p.name })),
    ...(data.saleCount === 0 ? [{ level: "info", text: sw ? "Hakuna mauzo yaliyorekodiwa leo." : "No sales have been recorded today." }] : []),
    ...(data.low.length === 0 ? [{ level: "ok", text: sw ? "Hakuna bidhaa chini ya kiwango cha reorder." : "No products are below reorder level." }] : [])
  ];
  const panel = { backgroundColor: card, borderColor: border };
  const statusText = online === false ? (sw ? "OFFLINE" : "OFFLINE") : online === true ? "ONLINE" : (sw ? "HAIJATHIBITISHWA" : "UNKNOWN");
  const statusColor = online === false ? "#F87171" : online === true ? "#35D399" : "#FBBF24";

  return <ScrollView style={[styles.root, { backgroundColor: bg }]} contentContainerStyle={styles.content}>
    <View style={[styles.hero, { backgroundColor: darkMode ? "#09244A" : "#FFFFFF", borderColor: border }]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.eyebrow, { color: "#35D399" }]}>GUNX · BUSINESS HEALTH</Text>
        <Text style={[styles.title, { color: fg }]}>GUNX ICU Monitor</Text>
        <Text style={[styles.subtitle, { color: muted }]}>{sw ? "Ufuatiliaji wa afya ya biashara kwa wakati halisi" : "Real-time business health monitoring"}</Text>
      </View>
      <View style={[styles.live, { borderColor: statusColor }]}><View style={[styles.dot, { backgroundColor: statusColor }]} /><Text style={[styles.liveText, { color: statusColor }]}>{statusText}</Text></View>
    </View>

    <View style={styles.kpis}>
      {[
        { label: labels[0], value: money(data.todayRevenue), color: "#35D399", wave: data.trend },
        { label: labels[1], value: data.totalUnits.toLocaleString("en-TZ") + " pcs", color: "#FBBF24", wave: products.map(p => Math.max(0, p.stockQuantity)).slice(0, 7) },
        { label: labels[2], value: data.todayProfit === null ? (sw ? "Haijapatikana" : "Unavailable") : money(data.todayProfit), color: "#38BDF8", wave: data.profitTrend },
        { label: labels[3], value: data.risk + "%", color: data.risk > 35 ? "#F87171" : "#FBBF24", wave: Array(7).fill(data.risk) }
      ].map((item, index) => <View key={item.label} style={[styles.kpi, panel]}>
        <Text style={[styles.kpiLabel, { color: muted }]}>{item.label}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.kpiValue, { color: fg }]}>{item.value}</Text>
        <Wave points={item.wave.length ? item.wave : [0,0,0,0,0,0,0]} color={item.color} />
      </View>)}
    </View>

    <Text style={[styles.section, { color: fg }]}>{sw ? "Mifumo minne ya ufuatiliaji · LIVE" : "Four monitoring channels · LIVE"}</Text>
    <View style={styles.channels}>
      {[
        { name: sw ? "ECG ya Mauzo" : "Sales ECG", desc: sw ? "Mauzo ya siku 7" : "7-day sales trend", points: data.trend, color: "#35D399" },
        { name: sw ? "ECG ya Stock" : "Stock ECG", desc: sw ? "Bidhaa zinazopatikana" : "Available inventory", points: products.slice(0, 7).map(p => p.stockQuantity), color: "#FBBF24" },
        { name: sw ? "ECG ya Faida" : "Profit ECG", desc: sw ? "Faida halisi ya siku 7 baada ya matumizi na marejesho" : "7-day net profit after expenses and refunds", points: data.profitTrend, color: "#38BDF8" },
        { name: sw ? "ECG ya Hatari" : "Risk ECG", desc: sw ? "Kiwango cha stock alert" : "Stock alert ratio", points: Array(7).fill(data.risk), color: "#F87171" }
      ].map(item => <View key={item.name} style={[styles.channel, panel]}>
        <View style={styles.channelHeader}><Text style={[styles.channelTitle, { color: fg }]}>{item.name}</Text><View style={[styles.channelDot, { backgroundColor: item.color }]} /></View>
        <Text style={[styles.channelDesc, { color: muted }]}>{item.desc}</Text>
        <Wave points={item.points.length ? item.points : [0,0,0,0,0,0,0]} color={item.color} />
      </View>)}
    </View>

    <Text style={[styles.section, { color: fg }]}>{sw ? "Tahadhari za mfumo" : "System alerts"}</Text>
    <View style={[styles.alertPanel, panel]}>
      {alerts.map((alert, index) => <View key={index} style={styles.alertRow}>
        <View style={[styles.alertDot, { backgroundColor: alert.level === "warning" ? "#FBBF24" : alert.level === "ok" ? "#35D399" : "#38BDF8" }]} />
        <Text style={[styles.alertText, { color: fg }]}>{alert.text}</Text>
      </View>)}
    </View>

    <Text style={[styles.section, { color: fg }]}>{sw ? "Hali ya mfumo" : "System health"}</Text>
    <View style={[styles.system, panel]}>
      <View style={styles.systemItem}><Text style={[styles.systemLabel, { color: muted }]}>Database / Supabase</Text><Text style={[styles.systemValue, { color: databaseConfigured ? "#35D399" : "#FBBF24" }]}>{databaseConfigured ? "CONFIGURED" : "DEMO / NOT CONFIGURED"}</Text></View>
      <View style={styles.systemItem}><Text style={[styles.systemLabel, { color: muted }]}>Network</Text><Text style={[styles.systemValue, { color: statusColor }]}>{statusText}</Text></View>
      <View style={styles.systemItem}><Text style={[styles.systemLabel, { color: muted }]}>{sw ? "Bidhaa hai" : "Active products"}</Text><Text style={[styles.systemValue, { color: fg }]}>{data.productCount}</Text></View>
      <View style={styles.systemItem}><Text style={[styles.systemLabel, { color: muted }]}>{sw ? "Bidhaa za tahadhari" : "Products needing attention"}</Text><Text style={[styles.systemValue, { color: data.low.length ? "#FBBF24" : "#35D399" }]}>{data.low.length}</Text></View>
    </View>
    <Text style={[styles.footer, { color: muted }]}>{sw ? "Mstari wa ECG ni uigaji wa ufuatiliaji wa biashara; si kipimo cha ECG ya mgonjwa. Takwimu zinatokana na data ya biashara." : "ECG traces are simulated business-monitor visuals, not patient ECG measurements. Metrics are derived from business data."}</Text>
  </ScrollView>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 14, paddingBottom: 28, gap: 12 },
  hero: { borderRadius: 18, borderWidth: 1, padding: 16, flexDirection: "row", alignItems: "center", gap: 10 },
  eyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.5 },
  title: { fontSize: 22, fontWeight: "900", marginTop: 4 },
  subtitle: { fontSize: 12, fontWeight: "600", marginTop: 4 },
  live: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 7 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  liveText: { fontSize: 9, fontWeight: "900" },
  kpis: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  kpi: { width: "48%", flexGrow: 1, minWidth: 135, borderRadius: 15, borderWidth: 1, padding: 12, minHeight: 104, justifyContent: "space-between" },
  kpiLabel: { fontSize: 11, fontWeight: "800" },
  kpiValue: { fontSize: 17, fontWeight: "900", marginTop: 5 },
  wave: { height: 42, marginTop: 7, overflow: "hidden", justifyContent: "center", backgroundColor: "#020A12", borderRadius: 7, paddingHorizontal: 2 },
  ecgClip: { height: 42, overflow: "hidden", width: "100%" },
  ecgTrack: { width: 960, height: 42, position: "absolute", left: 0, top: 0 },
  section: { fontSize: 15, fontWeight: "900", marginTop: 4 },
  channels: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  channel: { width: "48%", flexGrow: 1, minWidth: 145, borderRadius: 15, borderWidth: 1, padding: 12 },
  channelHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  channelTitle: { fontSize: 12, fontWeight: "900", flex: 1 },
  channelDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 5 },
  channelDesc: { fontSize: 10, fontWeight: "600", marginTop: 4 },
  alertPanel: { borderRadius: 15, borderWidth: 1, padding: 12, gap: 10 },
  alertRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  alertDot: { width: 8, height: 8, borderRadius: 4 },
  alertText: { fontSize: 12, fontWeight: "700", flex: 1 },
  system: { borderRadius: 15, borderWidth: 1, padding: 12, gap: 12 },
  systemItem: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  systemLabel: { fontSize: 11, fontWeight: "700", flex: 1 },
  systemValue: { fontSize: 10, fontWeight: "900", textAlign: "right", flex: 1 },
  footer: { fontSize: 10, lineHeight: 15, textAlign: "center", marginTop: 4 }
});
