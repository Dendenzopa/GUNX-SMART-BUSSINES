import React, { useEffect, useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { Product, Sale, Expense, DebtEntry } from "../domain/types";
import { formatTZS } from "../domain/money";
import type { ProductUnitOption } from "../services/productUnits";

type Branch = { id: string; name: string; is_primary?: boolean };
type CartLine = { productId: string; quantity: number; unit?: string; unitMultiplier?: number; unitOptionId?: string; unitPrice?: number };
type PharmacyDetail = { product_id: string; base_unit?: string | null; pack_unit?: string | null; units_per_pack?: number | null };
type CustomerOption = { id: string; name: string; phone?: string | null };
type PaymentSplit = { method: "cash" | "mobile_money" | "bank"; amount: number; provider?: "mpesa" | "halopesa" | "mixx_by_yas" | "airtel_money" | "nmb" | "crdb" | "nbc"; reference?: string };
type PaymentRow = { id: string; method: "cash" | "mobile_money" | "bank"; provider: string; amount: string; reference: string };
type Props = {
  language: "sw" | "en";
  darkMode: boolean;
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  debts: DebtEntry[];
  customers: CustomerOption[];
  cart: CartLine[];
  branches: Branch[];
  activeBranchId: string | null;
  canSwitchBranch: boolean;
  pharmacyMode: boolean;
  pharmacyProductDetails: PharmacyDetail[];
  productUnitOptions: ProductUnitOption[];
  online: boolean | null;
  pendingSales: number;
  notice: string;
  profitValue: number | null;
  showProfit: boolean;
  checkoutBusy: boolean;
  visibleScreens: string[];
  onAdd: (product: Product, unit?: string, unitMultiplier?: number, unitOptionId?: string, unitPrice?: number) => void;
  onDecrease: (productId: string, unit?: string) => void;
  onSetQuantity: (productId: string, quantity: number, unit?: string) => void;
  onClearCart: () => void;
  onCheckout: (input: { payments: PaymentSplit[]; customerId?: string }) => void;
  onCreateCustomer: (name: string, phone: string) => Promise<string | null>;
  onNavigate: (screen: "Stock" | "Expenses" | "Reports") => void;
  onSelectBranch: (branch: Branch) => void;
};

const TZ = "Africa/Dar_es_Salaam";
const dateKey = (value: string | Date) => (value instanceof Date ? value : new Date(value)).toLocaleDateString("en-CA", { timeZone: TZ });
const completed = (sale: Sale) => sale.status === "completed" || sale.status === "partially_paid";

export default function PosDashboard(p: Props) {
  const [activeTab, setActiveTab] = useState<"overview" | "sell">("overview");
  const [range, setRange] = useState<"week" | "month" | "year">("week");
  const [chartWidth, setChartWidth] = useState(0);
  const [selectedChartIndex, setSelectedChartIndex] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [paymentRows, setPaymentRows] = useState<PaymentRow[]>([{ id: "payment-1", method: "cash", provider: "", amount: "", reference: "" }]);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({});
  const [customerSearch, setCustomerSearch] = useState("");
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [customerSaving, setCustomerSaving] = useState(false);
  useEffect(() => {
    if (!p.cart.length) {
      setPaymentRows([{ id: "payment-1", method: "cash", provider: "", amount: "", reference: "" }]);
      setSelectedCustomerId("");
      setCustomerSearch("");
      setNewCustomerName("");
      setNewCustomerPhone("");
    }
  }, [p.cart.length]);
  useEffect(() => {
    setQuantityDrafts(Object.fromEntries(p.cart.map((line, index) => [line.productId + ":" + (line.unit ?? "base") + index, String(line.quantity)])));
  }, [p.cart]);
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
  const chartPoints = chart.map((item, index) => ({
    ...item,
    x: chart.length <= 1 ? 0 : 8 + (index / (chart.length - 1)) * Math.max(0, chartWidth - 16),
    y: 82 - (item.value / chartMax) * 66,
  }));
  const chartSegments = chartPoints.slice(0, -1).map((point, index) => {
    const next = chartPoints[index + 1];
    const dx = next.x - point.x;
    const dy = next.y - point.y;
    const width = Math.sqrt(dx * dx + dy * dy);
    return { left: (point.x + next.x) / 2 - width / 2, top: (point.y + next.y) / 2, width, angle: Math.atan2(dy, dx) };
  });
  const visibleProducts = p.products.filter(product => product.active && product.name.toLowerCase().includes(search.trim().toLowerCase()));
  const cartCount = p.cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = p.cart.reduce((sum, line) => {
    const product = p.products.find(item => item.id === line.productId);
    return sum + (line.unitPrice ?? (product?.sellingPrice ?? 0) * (line.unitMultiplier ?? 1)) * line.quantity;
  }, 0);
  const allowed = (screen: string) => p.visibleScreens.includes(screen);
  const resolvedPaymentRows = paymentRows.map((row, index) => ({
    ...row,
    value: row.amount.trim() ? Number(row.amount) : (paymentRows.length === 1 && index === 0 && row.method === "cash" ? cartTotal : 0),
  }));
  const enteredPaidTotal = resolvedPaymentRows.reduce((sum, row) => sum + (Number.isFinite(row.value) && row.value > 0 ? row.value : 0), 0);
  const remainingBalance = Math.max(0, cartTotal - enteredPaidTotal);
  const filteredCustomers = p.customers.filter(customer => (customer.name + " " + (customer.phone ?? "")).toLowerCase().includes(customerSearch.trim().toLowerCase())).slice(0, 8);
  const addPaymentRow = () => setPaymentRows(rows => [...rows, { id: "payment-" + Date.now(), method: "mobile_money", provider: "mpesa", amount: "", reference: "" }]);
  const handleCheckout = () => {
    const payments: PaymentSplit[] = resolvedPaymentRows.filter(row => Number.isFinite(row.value) && row.value > 0).map(row => ({
      method: row.method,
      amount: Math.round(row.value * 100) / 100,
      ...(row.method !== "cash" ? { provider: row.provider as PaymentSplit["provider"], reference: row.reference.trim() } : {}),
    }));
    p.onCheckout({ payments, customerId: selectedCustomerId || undefined });
  };
  const handleCreateCustomer = async () => {
    if (!newCustomerName.trim()) return;
    setCustomerSaving(true);
    try {
      const id = await p.onCreateCustomer(newCustomerName.trim(), newCustomerPhone.trim());
      if (id) { setSelectedCustomerId(id); setNewCustomerName(""); setNewCustomerPhone(""); }
    } finally { setCustomerSaving(false); }
  };

  return (
    <View style={s.content}>
      <View style={s.titleRow}>
        <View style={s.brandMark}><Text style={s.brandMarkText}>G</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={s.eyebrow}>GUNX SMART BUSINESS</Text><Text style={s.title}>{activeTab === "sell" ? t("Uza Bidhaa", "Sell Products") : t("Muhtasari", "Overview")}</Text>
          <Text style={s.muted}>{activeTab === "sell" ? t("Tafuta bidhaa, ongeza kikapuni na kamilisha mauzo", "Find products, add to cart and complete the sale") : t("Mauzo na shughuli za biashara yako", "Your business sales and activity")}</Text>
        </View>
        <View style={s.status}>
          <View style={[s.dot, { backgroundColor: p.online === false ? "#F59E0B" : "#1E9E6A" }]} />
          <Text style={s.statusText}>{p.online === false ? "OFFLINE" : "ONLINE"}</Text>
        </View>
      </View>

      <View style={s.mainTabs}>
        <Pressable accessibilityRole="tab" accessibilityState={{ selected: activeTab === "overview" }} onPress={() => setActiveTab("overview")} style={[s.mainTab, activeTab === "overview" && s.mainTabActive]}>
          <Text style={[s.mainTabText, activeTab === "overview" && s.mainTabTextActive]}>{t("Muhtasari", "Overview")}</Text>
        </Pressable>
        <Pressable accessibilityRole="tab" accessibilityState={{ selected: activeTab === "sell" }} onPress={() => setActiveTab("sell")} style={[s.mainTab, activeTab === "sell" && s.mainTabActive]}>
          <Text style={[s.mainTabText, activeTab === "sell" && s.mainTabTextActive]}>{t("Uza", "Sell")}{cartCount ? " · " + cartCount : ""}</Text>
        </Pressable>
      </View>

      {p.online === false && (
        <View style={s.offline}>
          <Text style={s.offlineText}>● {t("Mtandao umekatika. Mauzo yanayosubiri yatasawazishwa mtandao utakaporejea.", "You are offline. Pending sales will sync when your connection returns.")} {p.pendingSales > 0 ? p.pendingSales + " " + t("mauzo yanasubiri.", "sales pending.") : ""}</Text>
        </View>
      )}

      {activeTab === "overview" && <View style={s.dashboardWorkspace}>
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
        <Pressable style={s.quickBtn} onPress={() => { setSearch(""); setActiveTab("sell"); }}><Text style={s.quickIcon}>＋</Text><Text style={s.quickText}>{t("Uza", "Sell")}</Text></Pressable>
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
        <View style={s.lineChartWrap}>
          {selectedChartIndex !== null && chart[selectedChartIndex] && (
            <View style={s.chartTooltip}>
              <Text style={s.chartTooltipDate}>{chart[selectedChartIndex].label}</Text>
              <Text style={s.chartTooltipValue}>{formatTZS(chart[selectedChartIndex].value)}</Text>
            </View>
          )}
          <View onLayout={event => setChartWidth(event.nativeEvent.layout.width)} style={s.linePlot}>
            {[0, 1, 2].map(level => <View key={level} style={[s.chartGridLine, { top: 12 + level * 35 }]} />)}
            {chartSegments.map((segment, index) => (
              <View key={index} style={[s.chartLineSegment, { left: segment.left, top: segment.top, width: segment.width, transform: [{ rotate: segment.angle + "rad" }] }]} />
            ))}
            {chartPoints.map((point, index) => (
              <Pressable key={index} accessibilityRole="button" accessibilityLabel={t("Mauzo "+point.label+": "+formatTZS(point.value), "Sales "+point.label+": "+formatTZS(point.value))} onPress={() => setSelectedChartIndex(index)} style={[s.chartPointHit, { left: point.x - 13, top: point.y - 13 }]}>
                <View style={[s.chartPoint, index === (selectedChartIndex ?? chart.length - 1) && s.chartPointSelected, index === chart.length - 1 && s.chartPointLatest]} />
              </Pressable>
            ))}
          </View>
          <View style={s.chartLabels}>
            {chart.map((item, index) => {
              const showLabel = range === "week" || index === 0 || index === chart.length - 1 || index % (range === "month" ? 5 : 2) === 0;
              return <Text key={index} numberOfLines={1} style={[s.chartLabel, { flex: 1, textAlign: index === 0 ? "left" : index === chart.length - 1 ? "right" : "center" }]}>{showLabel ? item.label : ""}</Text>;
            })}
          </View>
          <Text style={s.chartHint}>{t("Gusa nukta kuona mauzo ya siku/kipindi", "Tap a point to view sales for that day/period")}</Text>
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

      </View>}

      {activeTab === "sell" && <View style={s.salesWorkspace}>
      <View style={s.sellIntro}>
        <View style={{ flex: 1 }}>
          <Text style={s.sellEyebrow}>{t("SEHEMU YA MAUZO", "SALES WORKSPACE")}</Text>
          <Text style={s.sellTitle}>{t("Tayari kuuza?", "Ready to sell?")}</Text>
          <Text style={s.sellCaption}>{t("Chagua bidhaa zilizo kwenye stock ya tawi hili.", "Choose products available in this branch stock.")}</Text>
        </View>
        <View style={s.sellCartBadge}>
          <Text style={s.sellCartCount}>{cartCount}</Text>
          <Text style={s.sellCartLabel}>{t("KIKAPU", "CART")}</Text>
        </View>
      </View>
      <View style={s.panel}>
        <View style={s.row}>
          <Text style={s.section}>{t("BIDHAA ZA KUUZA", "PRODUCTS")}</Text>
          <Text style={s.productCount}>{visibleProducts.length} {t("bidhaa", "items")}</Text>
        </View>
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
                <View style={s.productMetaRow}>
                  <Text numberOfLines={1} style={s.skuText}>{product.sku || "SKU —"}</Text>
                  <View style={[s.stockBadge,{backgroundColor:product.stockQuantity<=0?"#7F1D1D":product.stockQuantity<=product.reorderLevel?"#78350F":"#14532D"}]}>
                    <Text style={s.stockBadgeText}>{product.stockQuantity<=0?t("IMEISHA","OUT"):product.stockQuantity<=product.reorderLevel?t("CHINI","LOW"):t("IPO","IN STOCK")}</Text>
                  </View>
                </View>
                <Text style={s.price}>{formatTZS(product.sellingPrice)} / {product.unit}</Text>
                <Text style={s.muted}>{t("Salio la tawi", "Branch balance")}: {product.stockQuantity} {product.unit}</Text>
                <Pressable disabled={product.stockQuantity<1} style={[s.addButton,product.stockQuantity<1&&{opacity:0.45}]} onPress={() => p.onAdd(product, p.pharmacyMode ? (detail?.base_unit ?? product.unit) : undefined, 1, undefined, p.pharmacyMode ? undefined : product.sellingPrice)}>
                  <Text style={s.addButtonText}>{p.pharmacyMode ? t("Ongeza", "Add") + " " + (detail?.base_unit ?? product.unit) : t("Ongeza kipimo 1", "Add 1 unit")}</Text>
                </Pressable>
                {!p.pharmacyMode && p.productUnitOptions.filter(option => option.productId === product.id && option.active).map(option => (
                  <Pressable key={option.id} disabled={product.stockQuantity<option.conversionFactor} style={[s.packButton,product.stockQuantity<option.conversionFactor&&{opacity:0.4}]} onPress={() => p.onAdd(product, option.unitName, option.conversionFactor, option.id, option.sellingPrice)}>
                    <Text style={s.packButtonText}>{t("Uza ", "Sell ")}{option.unitName} · {formatTZS(option.sellingPrice)} ({option.conversionFactor} {product.unit})</Text>
                  </Pressable>
                ))}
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

      <View style={s.cartPanel}>
        <View style={s.row}>
          <View>
            <Text style={s.section}>{t("KIKAPU CHAKO", "YOUR CART")}</Text>
            <Text style={s.cartSubheading}>{cartCount} {t("vipengee vimechaguliwa", "items selected")}</Text>
          </View>
          <Pressable disabled={!cartCount} onPress={p.onClearCart}><Text style={s.clear}>{t("Futa kikapu", "Clear cart")}</Text></Pressable>
        </View>
        {!p.cart.length && <View style={s.emptyCart}><Text style={s.emptyCartIcon}>＋</Text><Text style={s.emptyCartTitle}>{t("Kikapu bado kitupu", "Your cart is empty")}</Text><Text style={s.muted}>{t("Chagua bidhaa hapo juu ili kuanza mauzo.", "Select a product above to start a sale.")}</Text></View>}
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
                  <TextInput
                    accessibilityLabel={t("Idadi", "Quantity")}
                    value={quantityDrafts[line.productId + ":" + (line.unit ?? "base") + index] ?? String(line.quantity)}
                    onChangeText={value => setQuantityDrafts(current => ({ ...current, [line.productId + ":" + (line.unit ?? "base") + index]: value.replace(/[^0-9]/g, "") }))}
                    onBlur={() => {
                      const key = line.productId + ":" + (line.unit ?? "base") + index;
                      const parsed = Number(quantityDrafts[key]);
                      if (Number.isInteger(parsed) && parsed > 0) p.onSetQuantity(line.productId, parsed, line.unit);
                      else setQuantityDrafts(current => ({ ...current, [key]: String(line.quantity) }));
                    }}
                    keyboardType="number-pad"
                    selectTextOnFocus
                    style={s.quantityValue}
                  />
                  <Pressable accessibilityRole="button" accessibilityLabel={t("Ongeza idadi", "Increase quantity")} onPress={() => p.onAdd(product, line.unit, multiplier, line.unitOptionId, line.unitPrice)} style={s.quantityButton}>
                    <Text style={s.quantityButtonText}>＋</Text>
                  </Pressable>
                </View>
              </View>
              <Text style={s.amount}>{formatTZS((line.unitPrice ?? product.sellingPrice * multiplier) * line.quantity)}</Text>
            </View>
          );
        })}
        <Text style={s.total}>{t("Jumla", "TOTAL")}: {formatTZS(cartTotal)}</Text>
        {!p.pharmacyMode ? (
          <View style={s.paymentPanel}>
            <Text style={s.section}>{t("NJIA ZA MALIPO", "PAYMENT METHODS")}</Text>
            {paymentRows.map((row, index) => (
              <View key={row.id} style={s.paymentRow}>
                <View style={s.paymentMethodList}>
                  {(["cash", "mobile_money", "bank"] as const).map(method => (
                    <Pressable key={method} onPress={() => setPaymentRows(rows => rows.map(item => item.id === row.id ? { ...item, method, provider: method === "mobile_money" ? "mpesa" : method === "bank" ? "nmb" : "" } : item))} style={[s.paymentMethod, row.method === method && s.paymentMethodActive]}>
                      <Text style={[s.paymentMethodText, row.method === method && s.paymentMethodTextActive]}>{method === "cash" ? t("Cash", "Cash") : method === "mobile_money" ? t("Simu", "Mobile") : t("Benki", "Bank")}</Text>
                    </Pressable>
                  ))}
                  {paymentRows.length > 1 && <Pressable onPress={() => setPaymentRows(rows => rows.filter(item => item.id !== row.id))} style={s.paymentRemove}><Text style={s.paymentRemoveText}>×</Text></Pressable>}
                </View>
                {row.method !== "cash" && (
                  <View style={s.paymentMethodList}>
                    {(row.method === "mobile_money" ? [
                      ["mpesa", "M-Pesa"], ["halopesa", "HaloPesa"], ["mixx_by_yas", "Mixx by Yas"], ["airtel_money", "Airtel Money"]
                    ] : [["nmb", "NMB"], ["crdb", "CRDB"], ["nbc", "NBC"]]).map(([provider, label]) => (
                      <Pressable key={provider} onPress={() => setPaymentRows(rows => rows.map(item => item.id === row.id ? { ...item, provider } : item))} style={[s.providerChip, row.provider === provider && s.providerChipActive]}>
                        <Text style={[s.providerText, row.provider === provider && s.providerTextActive]}>{label}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                <TextInput keyboardType="decimal-pad" value={row.amount} onChangeText={amount => setPaymentRows(rows => rows.map(item => item.id === row.id ? { ...item, amount } : item))} placeholder={paymentRows.length === 1 && row.method === "cash" ? formatTZS(cartTotal) + " · " + t("jumla yote", "full total") : t("Kiasi TZS", "Amount TZS")} placeholderTextColor={p.darkMode ? "#94A3B8" : "#64748B"} style={s.paymentInput}/>
                {row.method !== "cash" && <TextInput value={row.reference} onChangeText={reference => setPaymentRows(rows => rows.map(item => item.id === row.id ? { ...item, reference } : item))} placeholder={t("Namba ya kumbukumbu ya muamala", "Transaction reference")} placeholderTextColor={p.darkMode ? "#94A3B8" : "#64748B"} style={s.paymentInput}/>}
              </View>
            ))}
            <View style={s.paymentActions}>
              <Pressable onPress={addPaymentRow} style={s.addPayment}><Text style={s.addPaymentText}>＋ {t("Ongeza njia nyingine", "Add another method")}</Text></Pressable>
              <Pressable onPress={() => setPaymentRows([])} style={s.debtOnly}><Text style={s.debtOnlyText}>{t("Mauzo yote ni deni", "Entire sale on credit")}</Text></Pressable>
            </View>
            <Text style={s.paymentSummary}>{t("Ulipaji uliorekodiwa", "Recorded as paid")}: {formatTZS(enteredPaidTotal)}</Text>
            <Text style={[s.paymentBalance, remainingBalance > 0 && { color: "#F2C879" }]}>{t("Salio / Deni", "Balance / Debt")}: {formatTZS(remainingBalance)}</Text>
            {remainingBalance > 0 && (
              <View style={s.customerPanel}>
                <Text style={s.section}>{t("CHAGUA MTEJA WA DENI", "SELECT DEBT CUSTOMER")}</Text>
                <TextInput value={customerSearch} onChangeText={setCustomerSearch} placeholder={t("Tafuta jina au simu ya mteja", "Search customer name or phone")} placeholderTextColor={p.darkMode ? "#94A3B8" : "#64748B"} style={s.paymentInput}/>
                <View style={s.paymentMethodList}>
                  {filteredCustomers.map(customer => (
                    <Pressable key={customer.id} onPress={() => setSelectedCustomerId(customer.id)} style={[s.providerChip, selectedCustomerId === customer.id && s.providerChipActive]}>
                      <Text style={[s.providerText, selectedCustomerId === customer.id && s.providerTextActive]}>{customer.name}{customer.phone ? " · " + customer.phone : ""}</Text>
                    </Pressable>
                  ))}
                </View>
                {!filteredCustomers.length && <Text style={s.muted}>{t("Hakuna mteja aliyepatikana. Ongeza mteja hapa chini.", "No customer found. Add a customer below.")}</Text>}
                <TextInput value={newCustomerName} onChangeText={setNewCustomerName} placeholder={t("Jina la mteja mpya", "New customer name")} placeholderTextColor={p.darkMode ? "#94A3B8" : "#64748B"} style={s.paymentInput}/>
                <TextInput value={newCustomerPhone} onChangeText={setNewCustomerPhone} placeholder={t("Namba ya simu (hiari)", "Phone number (optional)")} keyboardType="phone-pad" placeholderTextColor={p.darkMode ? "#94A3B8" : "#64748B"} style={s.paymentInput}/>
                <Pressable disabled={!newCustomerName.trim() || customerSaving} onPress={handleCreateCustomer} style={s.addPayment}><Text style={s.addPaymentText}>{customerSaving ? t("Inahifadhi...", "Saving...") : t("Hifadhi mteja mpya", "Save new customer")}</Text></Pressable>
                {!!selectedCustomerId && <Text style={s.customerSelected}>{t("Mteja amechaguliwa", "Customer selected")}: {p.customers.find(customer => customer.id === selectedCustomerId)?.name ?? "OK"}</Text>}
              </View>
            )}
            <Text style={s.smallHint}>{t("Malipo ya simu na benki yatarekodiwa kama hayajathibitishwa. Kuchagua M-Pesa au benki hakuthibitishi kupokea fedha.", "Mobile and bank entries are recorded as unverified. Selecting a provider does not confirm receipt of funds.")}</Text>
          </View>
        ) : (
          <Text style={s.smallHint}>{t("Pharmacy checkout itaendelea kutumia utaratibu wake wa FEFO na malipo ya kawaida kwa sasa.", "Pharmacy checkout continues through its FEFO flow and standard payment path for now.")}</Text>
        )}
        <Pressable disabled={!cartCount || p.checkoutBusy || (remainingBalance > 0 && !selectedCustomerId)} style={[s.checkout, (!cartCount || p.checkoutBusy || (remainingBalance > 0 && !selectedCustomerId)) && s.checkoutDisabled]} onPress={handleCheckout}>
          <Text style={[s.checkoutText, (!cartCount || p.checkoutBusy || (remainingBalance > 0 && !selectedCustomerId)) && s.checkoutDisabledText]}>{p.checkoutBusy ? t("Inakamilisha...", "Processing...") : t("Kamilisha mauzo", "Complete sale")}</Text>
        </Pressable>
      </View>

      </View>}

      {!!p.notice && <Text style={s.notice}>{p.notice}</Text>}
    </View>
  );
}

function createStyles(darkMode: boolean) {
  const tone = (dark: string, light: string) => darkMode ? dark : light;
  return StyleSheet.create({
  content: { padding: 14, paddingTop: 10, paddingBottom: 34, maxWidth: 980, width: "100%", alignSelf: "center", backgroundColor: tone("#04163A", "#F3F6FB") },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 14, padding: 13, borderRadius: 20, backgroundColor: tone("#08234F", "#FFFFFF"), borderWidth: 1, borderColor: tone("#1D477B", "#D8E1EE") },
  brandMark: { width: 50, height: 50, borderRadius: 15, backgroundColor: "#0D347C", borderWidth: 1.5, borderColor: "#F5B800", alignItems: "center", justifyContent: "center" },
  brandMarkText: { color: "#FFD54A", fontSize: 30, fontWeight: "900" },
  mainTabs: { flexDirection: "row", gap: 7, marginBottom: 15, padding: 5, borderRadius: 16, backgroundColor: tone("#08234F", "#E6ECF5"), borderWidth: 1, borderColor: tone("#24518A", "#D5DCE8") },
  mainTab: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  mainTabActive: { backgroundColor: "#1E9E6A", shadowColor: "#1E9E6A", shadowOpacity: 0.22, shadowRadius: 8, elevation: 2 },
  mainTabText: { color: tone("#C5D2DE", "#475569"), fontSize: 14, fontWeight: "900" },
  mainTabTextActive: { color: "#FFFFFF" },
  dashboardWorkspace: { width: "100%", gap: 2 },
  salesWorkspace: { width: "100%", gap: 3 },
  sellIntro: { flexDirection: "row", alignItems: "center", gap: 12, padding: 18, borderRadius: 20, backgroundColor: tone("#0A3476", "#FFFFFF"), borderWidth: 1.5, borderColor: tone("#1E9E6A", "#D5DCE8"), marginBottom: 13, shadowColor: "#000000", shadowOpacity: darkMode ? 0 : 0.06, shadowRadius: 10, elevation: darkMode ? 0 : 2 },
  sellEyebrow: { color: "#1FC231", fontSize: 10, fontWeight: "900", letterSpacing: 1.1 },
  sellTitle: { color: tone("#FFFFFF", "#0B1B3A"), fontSize: 22, fontWeight: "900", marginTop: 5 },
  sellCaption: { color: tone("#9DB2D6", "#5A6B8C"), fontSize: 12, fontWeight: "600", lineHeight: 18, marginTop: 4 },
  sellCartBadge: { width: 64, height: 64, borderRadius: 17, backgroundColor: tone("#174A40", "#E8F8EF"), borderWidth: 1, borderColor: "#1E9E6A", alignItems: "center", justifyContent: "center" },
  sellCartCount: { color: tone("#FFFFFF", "#065F46"), fontSize: 22, fontWeight: "900" },
  sellCartLabel: { color: tone("#A7F3D0", "#065F46"), fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  productCount: { color: tone("#9DB2D6", "#5A6B8C"), fontSize: 11, fontWeight: "800" },
  cartPanel: { backgroundColor: tone("#08234F", "#FFFFFF"), borderWidth: 1.5, borderColor: tone("#1E9E6A", "#C9D8D2"), borderRadius: 21, padding: 17, marginBottom: 15, shadowColor: "#000000", shadowOpacity: darkMode ? 0 : 0.06, shadowRadius: 10, elevation: darkMode ? 0 : 2 },
  cartSubheading: { color: tone("#9DB2D6", "#5A6B8C"), fontSize: 11, fontWeight: "700", marginTop: 3 },
  emptyCart: { alignItems: "center", justifyContent: "center", paddingVertical: 25, borderWidth: 1, borderStyle: "dashed", borderColor: tone("#456176", "#CBD5E1"), borderRadius: 13, marginTop: 12 },
  emptyCartIcon: { color: "#1FC231", fontSize: 27, fontWeight: "900" },
  emptyCartTitle: { color: tone("#F1F5F9", "#0B1B3A"), fontSize: 14, fontWeight: "900", marginTop: 7 },
  title: { color: tone("#F1F5F9", "#142D42"), fontSize: 24, fontWeight: "900" },
  muted: { color: tone("#B8C7D5", "#475569"), fontSize: 13, fontWeight: "600", marginTop: 6, lineHeight: 20 },
  status: { flexDirection: "row", alignItems: "center", gap: 6, padding: 9, borderRadius: 20, borderWidth: 1, borderColor: tone("#29475D", "#DCE5EC"), backgroundColor: tone("#0A2A66", "#FFFFFF") },
  dot: { width: 7, height: 7, borderRadius: 5 },
  statusText: { color: tone("#D7E2EA", "#334155"), fontSize: 11, fontWeight: "900" },
  offline: { backgroundColor: tone("#332719", "#FFF7ED"), borderColor: tone("#9A6427", "#C2410C"), borderWidth: 1, borderRadius: 14, padding: 15, marginBottom: 13 },
  offlineText: { color: tone("#FFE0AD", "#7C2D12"), fontSize: 13, fontWeight: "700", lineHeight: 20 },
  hero: { backgroundColor: "#0A3476", borderRadius: 23, borderWidth: 1.5, borderColor: "#1E9E6A", padding: 22, marginBottom: 14, minHeight: 176, overflow: "hidden", shadowColor: "#000000", shadowOpacity: 0.12, shadowRadius: 12, elevation: 3 },
  eyebrow: { color: "#D1FAE5", fontSize: 12, fontWeight: "900", letterSpacing: 1.2 },
  heroValue: { color: "#FFFFFF", fontSize: 35, fontWeight: "900", marginTop: 10, letterSpacing: 0.2 },
  compare: { color: "#ECFDF5", fontSize: 13, fontWeight: "800", marginTop: 7, lineHeight: 19 },
  spark: { height: 38, flexDirection: "row", alignItems: "flex-end", gap: 5, marginTop: 10 },
  sparkBar: { flex: 1, backgroundColor: tone("#A7F3D0", "#065F46"), borderRadius: 4 },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 15 },
  metric: { width: "48%", minHeight: 122, backgroundColor: tone("#0B2B60", "#FFFFFF"), borderRadius: 19, borderWidth: 1.4, borderColor: tone("#244B80", "#D5DCE8"), padding: 15, shadowColor: "#0F172A", shadowOpacity: darkMode ? 0 : 0.06, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: darkMode ? 0 : 2 },
  metricIcon: { color: "#1E9E6A", fontSize: 18, fontWeight: "900" },
  metricLabel: { color: tone("#C5D2DE", "#475569"), fontSize: 11, fontWeight: "900", marginTop: 7, lineHeight: 16 },
  metricValue: { color: tone("#F2C879", "#14532D"), fontSize: 18, fontWeight: "900", marginTop: 8 },
  panel: { backgroundColor: tone("#0A2859", "#FFFFFF"), borderWidth: 1, borderColor: tone("#244B80", "#DCE3ED"), borderRadius: 20, padding: 16, marginBottom: 14, shadowColor: "#0F172A", shadowOpacity: darkMode ? 0 : 0.055, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: darkMode ? 0 : 2 },
  section: { color: tone("#F1F5F9", "#0F172A"), fontSize: 14, fontWeight: "900", letterSpacing: 0.3, lineHeight: 20 },
  branchList: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 10 },
  branchChip: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: "#456176", backgroundColor: tone("#0D347C", "#F8FAFC") },
  branchChipActive: { backgroundColor: tone("#174A40", "#D1FAE5"), borderColor: "#1E9E6A" },
  branchText: { color: tone("#D6E1EA", "#334155"), fontSize: 12, fontWeight: "800" },
  branchTextActive: { color: tone("#A7F3D0", "#065F46") },
  smallHint: { color: tone("#F2C879", "#854D0E"), fontSize: 12, fontWeight: "700", marginTop: 10, lineHeight: 18 },
  pharmacyNote: { backgroundColor: tone("#18382F", "#ECFDF5"), borderWidth: 1, borderColor: "#1E9E6A", borderRadius: 14, padding: 12, marginBottom: 13 },
  pharmacyTitle: { color: tone("#A7F3D0", "#065F46"), fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  pharmacyText: { color: tone("#E2F8EE", "#14532D"), fontSize: 13, fontWeight: "600", marginTop: 7, lineHeight: 20 },
  quick: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 10, marginBottom: 14 },
  quickBtn: { flexGrow: 1, flexBasis: "22%", minHeight: 68, borderRadius: 15, borderWidth: 1, borderColor: tone("#29475D", "#DCE5EC"), backgroundColor: tone("#0A2A66", "#FFFFFF"), alignItems: "center", justifyContent: "center" },
  quickIcon: { color: "#1E9E6A", fontSize: 23, fontWeight: "900" },
  quickText: { color: tone("#F1F5F9", "#0F172A"), fontSize: 12, fontWeight: "800", marginTop: 5 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 5 },
  tabs: { flexDirection: "row", gap: 2 },
  tab: { paddingHorizontal: 7, paddingVertical: 7, borderRadius: 8 },
  tabOn: { backgroundColor: tone("#174A40", "#D1FAE5") },
  tabText: { color: tone("#C5D2DE", "#475569"), fontSize: 11, fontWeight: "800" },
  tabTextOn: { color: tone("#A7F3D0", "#475569") },
  lineChartWrap: { marginTop: 12 },
  linePlot: { height: 108, width: "100%", position: "relative", overflow: "hidden" },
  chartGridLine: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: tone("rgba(255,255,255,0.10)", "#E2E8F0") },
  chartLineSegment: { position: "absolute", height: 3, borderRadius: 3, backgroundColor: "#1FC231" },
  chartPointHit: { position: "absolute", width: 26, height: 26, alignItems: "center", justifyContent: "center" },
  chartPoint: { width: 7, height: 7, borderRadius: 5, backgroundColor: "#1FC231", borderWidth: 1, borderColor: tone("#04163A", "#FFFFFF") },
  chartPointSelected: { width: 11, height: 11, borderRadius: 7, borderWidth: 2, borderColor: "#FFFFFF" },
  chartPointLatest: { backgroundColor: "#F5B800", borderColor: "#FFD54A", width: 10, height: 10, borderRadius: 6 },
  chartLabels: { flexDirection: "row", alignItems: "center", marginTop: 2, minHeight: 18 },
  chartLabel: { color: tone("#C5D2DE", "#475569"), fontSize: 10, fontWeight: "700" },
  chartTooltip: { alignSelf: "flex-start", backgroundColor: tone("#0D347C", "#FFFFFF"), borderWidth: 1, borderColor: tone("#1FC231", "#16A34A"), borderRadius: 9, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 5 },
  chartTooltipDate: { color: tone("#C5D2DE", "#475569"), fontSize: 10, fontWeight: "700" },
  chartTooltipValue: { color: tone("#FFD54A", "#14532D"), fontSize: 12, fontWeight: "900", marginTop: 2 },
  chartHint: { color: tone("#94A3B8", "#64748B"), fontSize: 10, marginTop: 4 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 12 },
  rank: { width: 24, height: 24, borderRadius: 9, backgroundColor: "#173D36", alignItems: "center", justifyContent: "center" },
  rankText: { color: tone("#A7F3D0", "#065F46"), fontSize: 11, fontWeight: "900" },
  topThumb: { width: 34, height: 34, borderRadius: 9, backgroundColor: tone("#173247", "#E2E8F0"), alignItems: "center", justifyContent: "center", overflow: "hidden" },
  productName: { color: tone("#F1F5F9", "#0F172A"), fontSize: 13, fontWeight: "800", lineHeight: 19 },
  progress: { height: 5, backgroundColor: tone("#0D347C", "#F8FAFC"), borderRadius: 4, marginTop: 6, overflow: "hidden" },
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
  search: { backgroundColor: tone("#061B3E", "#F8FAFC"), borderWidth: 1.4, borderColor: tone("#315D91", "#CBD5E1"), borderRadius: 15, color: tone("#F1F5F9", "#0F172A"), paddingHorizontal: 16, paddingVertical: 14, minHeight: 54, marginVertical: 13, fontSize: 15 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  productCard: { width: "48%", backgroundColor: tone("#0B2B60", "#FFFFFF"), borderWidth: 1.3, borderColor: tone("#315B91", "#D5DCE8"), borderRadius: 19, padding: 11, minHeight: 205, shadowColor: "#000000", shadowOpacity: darkMode ? 0 : 0.07, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: darkMode ? 0 : 2 },
  productImage: { height: 104, backgroundColor: tone("#061B3E", "#E8EEF6"), borderRadius: 13, alignItems: "center", justifyContent: "center", overflow: "hidden", marginBottom: 10 },
  productMetaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 5, marginTop: 4 },
  skuText: { color: tone("#94A3B8", "#64748B"), fontSize: 9, flex: 1 },
  stockBadge: { paddingHorizontal: 6, paddingVertical: 4, borderRadius: 6 },
  stockBadgeText: { color: "#FFFFFF", fontSize: 8, fontWeight: "900" },
  price: { color: tone("#F2C879", "#14532D"), fontSize: 13, fontWeight: "900", marginTop: 7 },
  addButton: { minHeight: 44, borderRadius: 12, backgroundColor: "#1E9E6A", alignItems: "center", justifyContent: "center", paddingHorizontal: 7, marginTop: 10, shadowColor: "#1E9E6A", shadowOpacity: 0.2, shadowRadius: 5, elevation: 1 },
  addButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  packButton: { minHeight: 34, borderRadius: 9, borderWidth: 1, borderColor: tone("#9A6427", "#D97706"), alignItems: "center", justifyContent: "center", paddingHorizontal: 6, marginTop: 6 },
  packButtonText: { color: tone("#F2C879", "#854D0E"), fontSize: 11, fontWeight: "800" },
  clear: { color: tone("#F08A91", "#BE123C"), fontSize: 10, fontWeight: "900" },
  total: { color: tone("#F2C879", "#14532D"), fontSize: 21, fontWeight: "900", marginTop: 15 },
  paymentPanel: { marginTop: 15, padding: 15, borderRadius: 17, borderWidth: 1.2, borderColor: tone("#315B91", "#CBD5E1"), backgroundColor: tone("#061B3E", "#F8FAFC") },
  paymentRow: { marginTop: 11, paddingBottom: 11, borderBottomWidth: 1, borderBottomColor: tone("#29475D", "#E2E8F0"), gap: 8 },
  paymentMethodList: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  paymentMethod: { borderRadius: 9, borderWidth: 1, borderColor: tone("#456176", "#CBD5E1"), paddingHorizontal: 10, paddingVertical: 9, backgroundColor: tone("#0A2A66", "#FFFFFF") },
  paymentMethodActive: { borderColor: "#1E9E6A", backgroundColor: tone("#174A40", "#D1FAE5") },
  paymentMethodText: { color: tone("#D6E1EA", "#334155"), fontSize: 12, fontWeight: "800" },
  paymentMethodTextActive: { color: tone("#A7F3D0", "#065F46") },
  providerChip: { borderRadius: 18, borderWidth: 1, borderColor: tone("#456176", "#CBD5E1"), paddingHorizontal: 10, paddingVertical: 8, backgroundColor: tone("#0A2A66", "#FFFFFF") },
  providerChipActive: { borderColor: "#1E9E6A", backgroundColor: tone("#174A40", "#D1FAE5") },
  providerText: { color: tone("#D6E1EA", "#334155"), fontSize: 11, fontWeight: "800" },
  providerTextActive: { color: tone("#A7F3D0", "#065F46") },
  paymentInput: { minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: tone("#456176", "#CBD5E1"), backgroundColor: tone("#04163A", "#FFFFFF"), color: tone("#F1F5F9", "#0F172A"), paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginTop: 7 },
  paymentRemove: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: tone("#3B1D29", "#FEE2E2"), marginLeft: "auto" },
  paymentRemoveText: { color: tone("#FDA4AF", "#BE123C"), fontSize: 21, fontWeight: "900" },
  paymentActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  addPayment: { borderRadius: 10, borderWidth: 1, borderColor: "#1E9E6A", paddingHorizontal: 12, paddingVertical: 10, marginTop: 8, alignSelf: "flex-start" },
  addPaymentText: { color: tone("#A7F3D0", "#065F46"), fontSize: 12, fontWeight: "900" },
  debtOnly: { borderRadius: 10, borderWidth: 1, borderColor: tone("#9A6427", "#D97706"), paddingHorizontal: 12, paddingVertical: 10, marginTop: 8 },
  debtOnlyText: { color: tone("#F2C879", "#854D0E"), fontSize: 12, fontWeight: "900" },
  paymentSummary: { color: tone("#C5D2DE", "#475569"), fontSize: 13, fontWeight: "800", marginTop: 11 },
  paymentBalance: { color: tone("#F1F5F9", "#142D42"), fontSize: 15, fontWeight: "900", marginTop: 5 },
  customerPanel: { marginTop: 12, padding: 11, borderRadius: 12, borderWidth: 1, borderColor: tone("#36556B", "#CBD5E1") },
  customerSelected: { color: tone("#A7F3D0", "#065F46"), fontSize: 12, fontWeight: "900", marginTop: 8 },
  checkout: { minHeight: 56, backgroundColor: "#1E9E6A", borderRadius: 15, alignItems: "center", justifyContent: "center", marginTop: 13, shadowColor: "#1E9E6A", shadowOpacity: 0.2, shadowRadius: 7, elevation: 2 },
  checkoutText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
  checkoutDisabled: { backgroundColor: tone("#174A40", "#DCFCE7") },
  checkoutDisabledText: { color: tone("#A7F3D0", "#166534") },
  notice: { color: tone("#D1FAE5", "#7C2D12"), backgroundColor: tone("#173D36", "#FFF7ED"), borderWidth: 1, borderColor: tone("#2B6A56", "#FDBA74"), padding: 15, borderRadius: 12, fontSize: 13, fontWeight: "700", lineHeight: 20, marginTop: 14 },
  });
}

