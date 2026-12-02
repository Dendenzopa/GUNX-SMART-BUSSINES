import React, { useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { Product, Sale, Expense, DebtEntry } from "../domain/types";
import { formatTZS } from "../domain/money";

type Branch = { id: string; name: string; is_primary?: boolean };
type CartLine = { productId: string; quantity: number; unit?: string; unitMultiplier?: number };
type PharmacyDetail = { product_id: string; base_unit?: string | null; pack_unit?: string | null; units_per_pack?: number | null };
type Props = {
  language: "sw" | "en";
  darkMode: boolean;
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  debts: DebtEntry[];
  cart: CartLine[];
  branches: Branch[];
  activeBranchId: string | null;
  canSwitchBranch: boolean;
  pharmacyMode: boolean;
  pharmacyProductDetails: PharmacyDetail[];
  online: boolean | null;
  pendingSales: number;
  notice: string;
  profitValue: number | null;
  showProfit: boolean;
  checkoutBusy: boolean;
  visibleScreens: string[];
  onAdd: (product: Product, unit?: string, unitMultiplier?: number) => void;
  onDecrease: (productId: string, unit?: string) => void;
  onClearCart: () => void;
  onCheckout: () => void;
  onNavigate: (screen: "Stock" | "Expenses" | "Reports") => void;
  onSelectBranch: (branch: Branch) => void;
};

const TZ = "Africa/Dar_es_Salaam";
const dateKey = (value: string | Date) => (value instanceof Date ? value : new Date(value)).toLocaleDateString("en-CA", { timeZone: TZ });
const completed = (sale: Sale) => sale.status === "completed" || sale.status === "partially_paid";

export default function PosDashboard(p: Props) {
  const [range, setRange] = useState<"week" | "month" | "year">("week");
  const [search, setSearch] = useState("");
  const sw = p.language === "sw";
  const s = createStyles(p.darkMode);
  const t = (a: string, b: string) => sw ? a : b;
  const today = dateKey(new Date());
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = dateKey(yesterdayDate);
  const validSales = useMemo(() => p.sales.filter(completed), [p.sales]);
  const todaySales = validSales.filter(s => dateKey(s.createdAt) === today);
  const yesterdaySales = validSales.filter(s => dateKey(s.createdAt) === yesterday);
  const todayTotal = todaySales.reduce((sum, sale) => sum + sale.total, 0);
  const yesterdayTotal = yesterdaySales.reduce((sum, sale) => sum + sale.total, 0);
  const change = yesterdayTotal > 0 ? ((todayTotal - yesterdayTotal) / yesterdayTotal) * 100 : null;
  const lowStock = p.products.filter(product => product.active && product.stockQuantity <= product.reorderLevel);
  const totalDebt = p.debts.reduce((sum, debt) => sum + debt.balance, 0);
  const topProducts = useMemo(() => {
    const totals = new Map<string, { id: string; name: string; quantity: number }>();
    validSales.forEach(sale => sale.lines.forEach(line => {
      const item = totals.get(line.productId) ?? { id: line.productId, name: line.productName, quantity: 0 };
      item.quantity += line.quantity;
      totals.set(line.productId, item);
    }));
    return [...totals.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5);
  }, [validSales]);
  const chart = useMemo(() => {
    const count = range === "week" ? 7 : range === "month" ? 30 : 12;
    return Array.from({ length: count }, (_, index) => {
      const d = new Date();
      if (range === "year") {
        d.setDate(1);
        d.setMonth(d.getMonth() - (count - 1 - index));
      } else {
        d.setDate(d.getDate() - (count - 1 - index));
      }
      const key = dateKey(d);
      const periodKey = range === "year" ? key.slice(0, 7) : key;
      const value = validSales.filter(sale => {
        const saleKey = dateKey(sale.createdAt);
        return range === "year" ? saleKey.slice(0, 7) === periodKey : saleKey === periodKey;
      }).reduce((sum, sale) => sum + sale.total, 0);
      return {
        label: range === "year" ? d.toLocaleDateString(sw ? "sw-TZ" : "en-US", { month: "short", timeZone: TZ }) : d.toLocaleDateString(sw ? "sw-TZ" : "en-US", { day: "numeric", timeZone: TZ }),
        value,
      };
    });
  }, [validSales, range, sw]);
  const chartMax = Math.max(1, ...chart.map(item => item.value));
  const visibleProducts = p.products.filter(product => product.active && product.name.toLowerCase().includes(search.trim().toLowerCase()));
  const cartCount = p.cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = p.cart.reduce((sum, line) => {
    const product = p.products.find(item => item.id === line.productId);
    return sum + (product?.sellingPrice ?? 0) * line.quantity * (line.unitMultiplier ?? 1);
  }, 0);
  const allowed = (screen: string) => p.visibleScreens.includes(screen);

  return (
    <View style={s.content}>
      <View style={s.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t("Muhtasari wa POS", "POS Overview")}</Text>
          <Text style={s.muted}>{t("Mauzo na shughuli za biashara yako", "Your business sales and activity")}</Text>
        </View>
        <View style={s.status}>
          <View style={[s.dot, { backgroundColor: p.online === false ? "#F59E0B" : "#1E9E6A" }]} />
          <Text style={s.statusText}>{p.online === false ? "OFFLINE" : "ONLINE"}</Text>
        </View>
      </View>

      {p.online === false && (
        <View style={s.offline}>
          <Text style={s.offlineText}>● {t("Mtandao umekatika. Mauzo yanayosubiri yatasawazishwa mtandao utakaporejea.", "You are offline. Pending sales will sync when your connection returns.")} {p.pendingSales > 0 ? p.pendingSales + " " + t("mauzo yanasubiri.", "sales pending.") : ""}</Text>
        </View>
      )}

      <View style={s.hero}>
        <Text style={s.eyebrow}>{t("MAUZO YA LEO", "TODAY'S SALES")}</Text>
        <Text style={s.heroValue}>{formatTZS(todayTotal)}</Text>
        <Text style={s.compare}>
          {change === null ? t("Hakuna mauzo ya jana ya kulinganisha", "No sales yesterday to compare") : (change >= 0 ? "▲ " : "▼ ") + Math.abs(change).toFixed(1) + "% " + t("ikilinganishwa na jana", "compared with yesterday")}
        </Text>
        <View style={s.spark}>
          {chart.slice(-7).map((item, index) => <View key={index} style={[s.sparkBar, { height: Math.max(5, item.value / chartMax * 35) }]} />)}
        </View>
      </View>

      <View style={s.metrics}>
        {p.showProfit && (
          <View style={s.metric}>
            <Text style={s.metricIcon}>◈</Text>
            <Text style={s.metricLabel}>{t("FAIDA YA KIPINDI", "ESTIMATED PROFIT")}</Text>
            <Text style={s.metricValue}>{p.profitValue === null ? "—" : formatTZS(p.profitValue)}</Text>
          </View>
        )}
        <View style={s.metric}>
          <Text style={s.metricIcon}>▤</Text>
          <Text style={s.metricLabel}>{t("IDADI YA MAUZO LEO", "TODAY'S SALES COUNT")}</Text>
          <Text style={s.metricValue}>{todaySales.length}</Text>
        </View>
        <View style={[s.metric, { borderColor: "#9A6427" }]}>
          <Text style={[s.metricIcon, { color: "#F59E0B" }]}>⚠</Text>
          <Text style={s.metricLabel}>{t("STOCK INAYOISHA", "LOW STOCK")}</Text>
          <Text style={[s.metricValue, { color: "#F59E0B" }]}>{lowStock.length}</Text>
        </View>
        <View style={[s.metric, { borderColor: "#85404A" }]}>
          <Text style={[s.metricIcon, { color: "#F08A91" }]}>◉</Text>
          <Text style={s.metricLabel}>{t("MADENI YALIYOBAKI", "OUTSTANDING DEBTS")}</Text>
          <Text style={[s.metricValue, { color: "#F08A91" }]}>{formatTZS(totalDebt)}</Text>
        </View>
      </View>

      {p.branches.length > 0 && (
        <View style={s.panel}>
          <Text style={s.section}>{t("TAWI LINALOTUMIKA", "ACTIVE BRANCH")}</Text>
          <Text style={s.muted}>{p.branches.find(branch => branch.id === p.activeBranchId)?.name ?? t("Hakuna tawi lililochaguliwa", "No branch selected")}</Text>
          {p.branches.length > 1 && (
            <View style={s.branchList}>
              {p.branches.map(branch => (
                <Pressable key={branch.id} disabled={!p.canSwitchBranch} onPress={() => p.onSelectBranch(branch)} style={[s.branchChip, branch.id === p.activeBranchId && s.branchChipActive, !p.canSwitchBranch && { opacity: 0.45 }]}>
                  <Text style={[s.branchText, branch.id === p.activeBranchId && s.branchTextActive]}>{branch.name}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {!p.canSwitchBranch && p.branches.length > 1 && <Text style={s.smallHint}>{t("Malizia kikapu au shughuli zinazosubiri kabla ya kubadilisha tawi.", "Complete the cart or pending operations before switching branches.")}</Text>}
        </View>
      )}

      {p.pharmacyMode && (
        <View style={s.pharmacyNote}>
          <Text style={s.pharmacyTitle}>{t("PHARMACY MODE", "PHARMACY MODE")}</Text>
          <Text style={s.pharmacyText}>{t("Dawa hutolewa kwa utaratibu wa FEFO. Bidhaa zilizokwisha muda haziruhusiwi kuuzwa.", "Dispensing follows FEFO. Expired batches cannot be sold.")}</Text>
        </View>
      )}

      <Text style={s.section}>{t("VITENDO VYA HARAKA", "QUICK ACTIONS")}</Text>
      <View style={s.quick}>
        <Pressable style={s.quickBtn} onPress={() => setSearch("")}><Text style={s.quickIcon}>＋</Text><Text style={s.quickText}>{t("Uza", "Sell")}</Text></Pressable>
        {allowed("Stock") && <Pressable style={s.quickBtn} onPress={() => p.onNavigate("Stock")}><Text style={s.quickIcon}>▣</Text><Text style={s.quickText}>{t("Bidhaa", "Products")}</Text></Pressable>}
        {allowed("Expenses") && <Pressable style={s.quickBtn} onPress={() => p.onNavigate("Expenses")}><Text style={s.quickIcon}>↘</Text><Text style={s.quickText}>{t("Gharama", "Expenses")}</Text></Pressable>}
        {allowed("Reports") && <Pressable style={s.quickBtn} onPress={() => p.onNavigate("Reports")}><Text style={s.quickIcon}>▥</Text><Text style={s.quickText}>{t("Ripoti", "Reports")}</Text></Pressable>}
      </View>

      <View style={s.panel}>
        <View style={s.row}>
          <Text style={s.section}>{t("MWENENDO WA MAUZO", "SALES TREND")}</Text>
          <View style={s.tabs}>
            {(["week", "month", "year"] as const).map(value => (
              <Pressable key={value} onPress={() => setRange(value)} style={[s.tab, range === value && s.tabOn]}>
                <Text style={[s.tabText, range === value && s.tabTextOn]}>{value === "week" ? t("Wiki", "Week") : value === "month" ? t("Mwezi", "Month") : t("Mwaka", "Year")}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={s.chart}>
          {chart.map((item, index) => (
            <View key={index} style={s.chartCol}>
              <View style={s.track}><View style={[s.bar, { height: Math.max(3, item.value / chartMax * 108) }]} /></View>
              <Text style={s.chartLabel}>{item.label}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={s.panel}>
        <Text style={s.section}>{t("BIDHAA ZINAZOUZWA ZAIDI", "TOP-SELLING PRODUCTS")}</Text>
        {topProducts.length ? topProducts.map((item, index) => {
          const product = p.products.find(value => value.id === item.id);
          return (
            <View key={item.id} style={s.topRow}>
              <View style={s.rank}><Text style={s.rankText}>{index + 1}</Text></View>
              {product?.imageUrl ? <Image source={{ uri: product.imageUrl }} style={s.topThumb} resizeMode="cover" /> : <View style={s.topThumb}><Text style={{ color: "#F2C879" }}>▣</Text></View>}
              <View style={{ flex: 1 }}>
                <Text style={s.productName}>{item.name}</Text>
                <View style={s.progress}><View style={[s.progressFill, { width: ((item.quantity / Math.max(1, topProducts[0].quantity) * 100) + "%") as any }]} /></View>
              </View>
              <Text style={s.quantity}>{item.quantity}</Text>
            </View>
          );
        }) : <Text style={s.muted}>{t("Bado hakuna mauzo yaliyorekodiwa.", "No sales recorded yet.")}</Text>}
      </View>

      <View style={s.panel}>
        <Text style={s.section}>{t("MAUZO YA HIVI KARIBUNI", "RECENT SALES")}</Text>
        {validSales.slice(0, 5).map(sale => (
          <View key={sale.id} style={s.recent}>
            <View style={{ flex: 1 }}>
              <Text style={s.productName}>{sale.lines[0]?.productName ?? t("Mauzo", "Sale")}</Text>
              <Text style={s.muted}>{new Date(sale.createdAt).toLocaleTimeString(sw ? "sw-TZ" : "en-US", { hour: "2-digit", minute: "2-digit", timeZone: TZ })} · {sale.receiptNumber}</Text>
            </View>
            <Text style={s.amount}>{formatTZS(sale.total)}</Text>
          </View>
        ))}
        {!validSales.length && <Text style={s.muted}>{t("Hakuna mauzo ya hivi karibuni.", "No recent sales.")}</Text>}
      </View>

      {lowStock.length > 0 && (
        <View style={s.alert}>
          <View style={{ flex: 1 }}>
            <Text style={s.alertTitle}>⚠ {lowStock.length} {t("bidhaa zinaisha", "products running low")}</Text>
            <Text style={s.muted}>{t("Ongeza stock ili kuepuka kuishiwa.", "Restock to avoid running out.")}</Text>
          </View>
          {allowed("Stock") && <Pressable style={s.alertButton} onPress={() => p.onNavigate("Stock")}><Text style={s.alertButtonText}>{t("Ongeza stock", "Restock")}</Text></Pressable>}
        </View>
      )}

      <View style={s.panel}>
        <Text style={s.section}>{t("CHAGUA BIDHAA ZA KUUZA", "SELECT PRODUCTS TO SELL")}</Text>
        <TextInput value={search} onChangeText={setSearch} placeholder={t("Tafuta bidhaa...", "Search products...")} placeholderTextColor={p.darkMode ? "#94A3B8" : "#64748B"} style={s.search} />
        <View style={s.grid}>
          {visibleProducts.map(product => {
            const detail = p.pharmacyProductDetails.find(item => item.product_id === product.id);
            return (
              <View key={product.id} style={s.productCard}>
                <View style={s.productImage}>
                  {product.imageUrl ? <Image source={{ uri: product.imageUrl }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : <Text style={{ color: "#F2C879", fontSize: 25 }}>▣</Text>}
                </View>
                <Text numberOfLines={2} style={s.productName}>{product.name}</Text>
                <Text style={s.price}>{formatTZS(product.sellingPrice)}</Text>
                <Text style={s.muted}>{t("Stock", "Stock")}: {product.stockQuantity} {product.unit}</Text>
                <Pressable style={s.addButton} onPress={() => p.onAdd(product, p.pharmacyMode ? (detail?.base_unit ?? product.unit) : undefined, 1)}>
                  <Text style={s.addButtonText}>{p.pharmacyMode ? t("Ongeza", "Add") + " " + (detail?.base_unit ?? product.unit) : t("Ongeza", "Add")}</Text>
                </Pressable>
                {p.pharmacyMode && detail?.pack_unit && (
                  <Pressable style={s.packButton} onPress={() => p.onAdd(product, detail.pack_unit ?? product.unit, Number(detail.units_per_pack) || 1)}>
                    <Text style={s.packButtonText}>{t("Ongeza pakiti", "Add pack")} · {detail.pack_unit}</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
        {!visibleProducts.length && <Text style={s.muted}>{t("Hakuna bidhaa zinazolingana na utafutaji.", "No matching products.")}</Text>}
      </View>

      <View style={s.panel}>
        <View style={s.row}>
          <Text style={s.section}>{t("KIKAPU", "CART")} ({cartCount})</Text>
          <Pressable disabled={!cartCount} onPress={p.onClearCart}><Text style={s.clear}>{t("Futa kikapu", "Clear cart")}</Text></Pressable>
        </View>
        {p.cart.map((line, index) => {
          const product = p.products.find(item => item.id === line.productId);
          if (!product) return null;
          const multiplier = line.unitMultiplier ?? 1;
          return (
            <View key={line.productId + ":" + (line.unit ?? "base") + index} style={s.recent}>
              <View style={{ flex: 1 }}>
                <Text style={s.productName}>{product.name} · {line.unit ?? product.unit}</Text>
                {multiplier > 1 && <Text style={s.muted}>{line.quantity * multiplier} {t("vipimo vya msingi", "base units")}</Text>}
                <View style={s.quantityControls}>
                  <Pressable accessibilityRole="button" accessibilityLabel={t("Punguza idadi", "Decrease quantity")} onPress={() => p.onDecrease(line.productId, line.unit)} style={s.quantityButton}>
                    <Text style={s.quantityButtonText}>−</Text>
                  </Pressable>
                  <Text accessibilityLabel={t("Idadi", "Quantity")} style={s.quantityValue}>{line.quantity}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={t("Ongeza idadi", "Increase quantity")} onPress={() => p.onAdd(product, line.unit, multiplier)} style={s.quantityButton}>
                    <Text style={s.quantityButtonText}>＋</Text>
                  </Pressable>
                </View>
              </View>
              <Text style={s.amount}>{formatTZS(product.sellingPrice * line.quantity * multiplier)}</Text>
            </View>
          );
        })}
        <Text style={s.total}>{t("Jumla", "TOTAL")}: {formatTZS(cartTotal)}</Text>
        <Pressable disabled={!cartCount || p.checkoutBusy} style={[s.checkout, (!cartCount || p.checkoutBusy) && s.checkoutDisabled]} onPress={p.onCheckout}>
          <Text style={[s.checkoutText, (!cartCount || p.checkoutBusy) && s.checkoutDisabledText]}>{p.checkoutBusy ? t("Inakamilisha...", "Processing...") : t("Kamilisha mauzo ya fedha taslimu", "Complete cash sale")}</Text>
        </Pressable>
      </View>

      {!!p.notice && <Text style={s.notice}>{p.notice}</Text>}
    </View>
  );
}

function createStyles(darkMode: boolean) {
  const tone = (dark: string, light: string) => darkMode ? dark : light;
  return StyleSheet.create({
  content: { padding: 16, paddingTop: 8, paddingBottom: 30, maxWidth: 980, width: "100%", alignSelf: "center", backgroundColor: tone("#061018", "#F4F6F9") },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 },
  title: { color: tone("#F1F5F9", "#142D42"), fontSize: 24, fontWeight: "900" },
  muted: { color: tone("#B8C7D5", "#475569"), fontSize: 13, fontWeight: "600", marginTop: 6, lineHeight: 20 },
  status: { flexDirection: "row", alignItems: "center", gap: 6, padding: 9, borderRadius: 20, borderWidth: 1, borderColor: tone("#29475D", "#DCE5EC"), backgroundColor: tone("#112233", "#FFFFFF") },
  dot: { width: 7, height: 7, borderRadius: 5 },
  statusText: { color: tone("#D7E2EA", "#334155"), fontSize: 11, fontWeight: "900" },
  offline: { backgroundColor: tone("#332719", "#FFF7ED"), borderColor: tone("#9A6427", "#C2410C"), borderWidth: 1, borderRadius: 14, padding: 15, marginBottom: 13 },
  offlineText: { color: tone("#FFE0AD", "#7C2D12"), fontSize: 13, fontWeight: "700", lineHeight: 20 },
  hero: { backgroundColor: "#126C4D", borderRadius: 18, borderWidth: 1, borderColor: "#1E9E6A", padding: 19, marginBottom: 12 },
  eyebrow: { color: "#D1FAE5", fontSize: 12, fontWeight: "900", letterSpacing: 1.2 },
  heroValue: { color: "#FFFFFF", fontSize: 30, fontWeight: "900", marginTop: 8 },
  compare: { color: "#ECFDF5", fontSize: 13, fontWeight: "800", marginTop: 7, lineHeight: 19 },
  spark: { height: 38, flexDirection: "row", alignItems: "flex-end", gap: 5, marginTop: 10 },
  sparkBar: { flex: 1, backgroundColor: tone("#A7F3D0", "#065F46"), borderRadius: 4 },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 13 },
  metric: { width: "47%", minHeight: 108, backgroundColor: tone("#112230", "#FFFFFF"), borderRadius: 17, borderWidth: 1, borderColor: tone("#29475D", "#E2E8F0"), padding: 15, shadowColor: "#0F172A", shadowOpacity: darkMode ? 0 : 0.045, shadowRadius: 7, shadowOffset: { width: 0, height: 2 }, elevation: darkMode ? 0 : 1 },
  metricIcon: { color: "#1E9E6A", fontSize: 18, fontWeight: "900" },
  metricLabel: { color: tone("#C5D2DE", "#475569"), fontSize: 11, fontWeight: "900", marginTop: 7, lineHeight: 16 },
  metricValue: { color: tone("#F2C879", "#14532D"), fontSize: 18, fontWeight: "900", marginTop: 8 },
  panel: { backgroundColor: tone("#112230", "#FFFFFF"), borderWidth: 1, borderColor: tone("#29475D", "#E2E8F0"), borderRadius: 18, padding: 16, marginBottom: 14, shadowColor: "#0F172A", shadowOpacity: darkMode ? 0 : 0.04, shadowRadius: 7, shadowOffset: { width: 0, height: 2 }, elevation: darkMode ? 0 : 1 },
  section: { color: tone("#F1F5F9", "#0F172A"), fontSize: 14, fontWeight: "900", letterSpacing: 0.3, lineHeight: 20 },
  branchList: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 10 },
  branchChip: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: "#456176", backgroundColor: tone("#0A1622", "#F8FAFC") },
  branchChipActive: { backgroundColor: tone("#174A40", "#D1FAE5"), borderColor: "#1E9E6A" },
  branchText: { color: tone("#D6E1EA", "#334155"), fontSize: 12, fontWeight: "800" },
  branchTextActive: { color: tone("#A7F3D0", "#065F46") },
  smallHint: { color: tone("#F2C879", "#854D0E"), fontSize: 12, fontWeight: "700", marginTop: 10, lineHeight: 18 },
  pharmacyNote: { backgroundColor: tone("#18382F", "#ECFDF5"), borderWidth: 1, borderColor: "#1E9E6A", borderRadius: 14, padding: 12, marginBottom: 13 },
  pharmacyTitle: { color: tone("#A7F3D0", "#065F46"), fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  pharmacyText: { color: tone("#E2F8EE", "#14532D"), fontSize: 13, fontWeight: "600", marginTop: 7, lineHeight: 20 },
  quick: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 10, marginBottom: 14 },
  quickBtn: { flexGrow: 1, flexBasis: "22%", minHeight: 68, borderRadius: 15, borderWidth: 1, borderColor: tone("#29475D", "#DCE5EC"), backgroundColor: tone("#112233", "#FFFFFF"), alignItems: "center", justifyContent: "center" },
  quickIcon: { color: "#1E9E6A", fontSize: 23, fontWeight: "900" },
  quickText: { color: tone("#F1F5F9", "#0F172A"), fontSize: 12, fontWeight: "800", marginTop: 5 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 5 },
  tabs: { flexDirection: "row", gap: 2 },
  tab: { paddingHorizontal: 7, paddingVertical: 7, borderRadius: 8 },
  tabOn: { backgroundColor: tone("#174A40", "#D1FAE5") },
  tabText: { color: tone("#C5D2DE", "#475569"), fontSize: 11, fontWeight: "800" },
  tabTextOn: { color: tone("#A7F3D0", "#475569") },
  chart: { height: 142, flexDirection: "row", alignItems: "flex-end", gap: 3, marginTop: 12 },
  chartCol: { flex: 1, alignItems: "center", justifyContent: "flex-end", height: "100%" },
  track: { height: 110, width: "72%", backgroundColor: tone("#0A1622", "#F8FAFC"), borderRadius: 5, justifyContent: "flex-end", overflow: "hidden" },
  bar: { width: "100%", backgroundColor: "#1E9E6A", borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  chartLabel: { color: tone("#C5D2DE", "#475569"), fontSize: 10, fontWeight: "700", marginTop: 6 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 12 },
  rank: { width: 24, height: 24, borderRadius: 9, backgroundColor: "#173D36", alignItems: "center", justifyContent: "center" },
  rankText: { color: tone("#A7F3D0", "#065F46"), fontSize: 11, fontWeight: "900" },
  topThumb: { width: 34, height: 34, borderRadius: 9, backgroundColor: tone("#173247", "#E2E8F0"), alignItems: "center", justifyContent: "center", overflow: "hidden" },
  productName: { color: tone("#F1F5F9", "#0F172A"), fontSize: 13, fontWeight: "800", lineHeight: 19 },
  progress: { height: 5, backgroundColor: tone("#0A1622", "#F8FAFC"), borderRadius: 4, marginTop: 6, overflow: "hidden" },
  progressFill: { height: 5, backgroundColor: "#1E9E6A" },
  quantity: { color: tone("#F2C879", "#14532D"), fontSize: 13, fontWeight: "900" },
  recent: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: tone("#20384D", "#E2E8F0") },
  quantityControls: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 9 },
  quantityButton: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, borderColor: tone("#3A6475", "#CBD5E1"), backgroundColor: tone("#174A40", "#D1FAE5"), alignItems: "center", justifyContent: "center" },
  quantityButtonText: { color: tone("#A7F3D0", "#065F46"), fontSize: 21, fontWeight: "900" },
  quantityValue: { minWidth: 28, textAlign: "center", color: tone("#F1F5F9", "#142D42"), fontSize: 16, fontWeight: "900" },
  amount: { color: tone("#F2C879", "#14532D"), fontSize: 13, fontWeight: "900" },
  alert: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: tone("#382A1A", "#FFFBEB"), borderWidth: 1, borderColor: tone("#9A6427", "#D97706"), borderRadius: 16, padding: 15, marginBottom: 14 },
  alertTitle: { color: tone("#F8C77B", "#7C2D12"), fontSize: 13, fontWeight: "900" },
  alertButton: { backgroundColor: tone("#9A6427", "#D97706"), borderRadius: 10, paddingHorizontal: 11, paddingVertical: 11, minHeight: 42, justifyContent: "center" },
  alertButtonText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  search: { backgroundColor: tone("#061018", "#F8FAFC"), borderWidth: 1, borderColor: tone("#456176", "#CBD5E1"), borderRadius: 12, color: tone("#F1F5F9", "#0F172A"), paddingHorizontal: 15, paddingVertical: 13, minHeight: 52, marginVertical: 12, fontSize: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  productCard: { width: "47%", backgroundColor: tone("#0D1D2C", "#FFFFFF"), borderWidth: 1, borderColor: tone("#29475D", "#E2E8F0"), borderRadius: 15, padding: 12, minHeight: 174 },
  productImage: { height: 88, backgroundColor: tone("#173247", "#E2E8F0"), borderRadius: 10, alignItems: "center", justifyContent: "center", overflow: "hidden", marginBottom: 8 },
  price: { color: tone("#F2C879", "#14532D"), fontSize: 13, fontWeight: "900", marginTop: 7 },
  addButton: { minHeight: 36, borderRadius: 9, backgroundColor: tone("#174A40", "#D1FAE5"), alignItems: "center", justifyContent: "center", paddingHorizontal: 7, marginTop: 8 },
  addButtonText: { color: tone("#A7F3D0", "#064E3B"), fontSize: 12, fontWeight: "900" },
  packButton: { minHeight: 34, borderRadius: 9, borderWidth: 1, borderColor: tone("#9A6427", "#D97706"), alignItems: "center", justifyContent: "center", paddingHorizontal: 6, marginTop: 6 },
  packButtonText: { color: tone("#F2C879", "#854D0E"), fontSize: 11, fontWeight: "800" },
  clear: { color: tone("#F08A91", "#BE123C"), fontSize: 10, fontWeight: "900" },
  total: { color: tone("#F2C879", "#14532D"), fontSize: 21, fontWeight: "900", marginTop: 15 },
  checkout: { minHeight: 50, backgroundColor: "#1E9E6A", borderRadius: 13, alignItems: "center", justifyContent: "center", marginTop: 10 },
  checkoutText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
  checkoutDisabled: { backgroundColor: tone("#174A40", "#DCFCE7") },
  checkoutDisabledText: { color: tone("#A7F3D0", "#166534") },
  notice: { color: tone("#D1FAE5", "#7C2D12"), backgroundColor: tone("#173D36", "#FFF7ED"), borderWidth: 1, borderColor: tone("#2B6A56", "#FDBA74"), padding: 15, borderRadius: 12, fontSize: 13, fontWeight: "700", lineHeight: 20, marginTop: 14 },
  });
}

