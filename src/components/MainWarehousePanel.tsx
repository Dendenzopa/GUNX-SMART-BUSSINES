import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { Product } from "../domain/types";
import type { ProductUnitOption } from "../services/productUnits";
import { supabase } from "../lib/supabase";

type Branch = { id: string; name: string; is_primary?: boolean };
type Props = {
  shopId: string | null;
  products: Product[];
  branches: Branch[];
  unitOptions: ProductUnitOption[];
  darkMode?: boolean;
  canManageStock: boolean;
  onChanged: () => void;
};
type Balance = { quantity: number; reorderLevel: number };
type Draft = { quantity: string; unitOptionId: string; unitCost: string; key: string | null };
const emptyDraft = (): Draft => ({ quantity: "1", unitOptionId: "", unitCost: "", key: null });
function makeKey() {
  return "main-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
}

export default function MainWarehousePanel({ shopId, products, branches, unitOptions, darkMode = true, canManageStock, onChanged }: Props) {
  const [balances, setBalances] = useState<Record<string, Balance>>({});
  const [branchBalances, setBranchBalances] = useState<Record<string, Record<string, number>>>({});
  const [branchLoadErrors, setBranchLoadErrors] = useState<Record<string, boolean>>({});
  const [receiveDrafts, setReceiveDrafts] = useState<Record<string, Draft>>({});
  const [transferDrafts, setTransferDrafts] = useState<Record<string, Draft>>({});
  const [destinationBranchId, setDestinationBranchId] = useState<string | null>(branches[0]?.id ?? null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [warehouseTab, setWarehouseTab] = useState<"receive" | "transfer">("transfer");

  const palette = useMemo(() => ({
    bg: darkMode ? "#102438" : "#FFFFFF",
    card: darkMode ? "#132B40" : "#F8FAFC",
    border: darkMode ? "#35546B" : "#DCE5EC",
    text: darkMode ? "#F4F7FA" : "#142D42",
    muted: darkMode ? "#B8C7D5" : "#526477",
    green: "#16785C",
    gold: "#D7B56D",
    input: darkMode ? "#0B1B2A" : "#FFFFFF",
  }), [darkMode]);

  const load = useCallback(async () => {
    if (!supabase || !shopId || !canManageStock) { setBalances({}); return; }
    setLoading(true);
    const [warehouseResult, ...branchResults] = await Promise.all([
      supabase.from("main_stock").select("product_id,quantity,reorder_level").eq("shop_id", shopId),
      ...branches.map(branch => supabase!.rpc("get_branch_stock", { p_shop_id: shopId, p_branch_id: branch.id })),
    ]);
    setLoading(false);
    if (warehouseResult.error) { setBalances({}); setBranchBalances({}); setBranchLoadErrors({}); setNotice("Stoo Kuu haikupakiwa. Hakiki ruhusa za stock kisha jaribu tena."); return; }
    const next: Record<string, Balance> = {};
    (warehouseResult.data ?? []).forEach((row: any) => { next[row.product_id] = { quantity: Number(row.quantity), reorderLevel: Number(row.reorder_level) }; });
    setBalances(next);
    const byBranch: Record<string, Record<string, number>> = {};
    const errors: Record<string, boolean> = {};
    branchResults.forEach((result: any, index) => {
      if (result.error) { errors[branches[index].id] = true; return; }
      byBranch[branches[index].id] = {};
      (result.data ?? []).forEach((row: any) => { byBranch[branches[index].id][row.product_id] = Number(row.quantity); });
    });
    setBranchBalances(byBranch);
    setBranchLoadErrors(errors);
    setNotice(Object.keys(errors).length ? "Baadhi ya salio la matawi halijapatikana. Jumla itaonyeshwa tu pale taarifa zote zitakapopatikana." : "");
  }, [shopId, canManageStock, branches]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (branches.length && !branches.some(branch => branch.id === destinationBranchId)) setDestinationBranchId(branches[0].id);
  }, [branches, destinationBranchId]);

  const activeProducts = products.filter(product => product.active);
  const hasPendingTransfer = Object.values(transferDrafts).some(draft => Boolean(draft.key));
  const getDraft = (drafts: Record<string, Draft>, productId: string) => drafts[productId] ?? emptyDraft();
  const updateDraft = (setter: React.Dispatch<React.SetStateAction<Record<string, Draft>>>, productId: string, patch: Partial<Draft>) => {
    setter(current => ({ ...current, [productId]: { ...emptyDraft(), ...current[productId], ...patch } }));
  };
  const getOptions = (productId: string) => unitOptions.filter(option => option.productId === productId && option.active);
  const getSelected = (draft: Draft, productId: string) => getOptions(productId).find(option => option.id === draft.unitOptionId);

  async function receive(product: Product) {
    if (!supabase || !shopId) return;
    const draft = getDraft(receiveDrafts, product.id);
    const quantity = Number(draft.quantity.replace(/,/g, ""));
    const unitCost = Number(draft.unitCost.replace(/,/g, ""));
    if (!Number.isFinite(quantity) || quantity <= 0 || draft.unitCost.trim() === "" || !Number.isFinite(unitCost) || unitCost < 0) {
      setNotice("Weka idadi na gharama ya kununua (andika 0 ikiwa ni bidhaa ya bure) kabla ya kupokea bidhaa."); return;
    }
    const key = draft.key ?? makeKey();
    updateDraft(setReceiveDrafts, product.id, { key });
    setBusyId(product.id + ":receive"); setNotice("");
    const { data, error } = await supabase.rpc("receive_main_stock_in_unit", {
      p_shop_id: shopId,
      p_items: [{ product_id: product.id, quantity, unit_option_id: draft.unitOptionId || null, unit_cost: unitCost }],
      p_idempotency_key: key,
      p_note: "Upokeaji wa bidhaa kupitia Stoo Kuu",
    });
    setBusyId(null);
    if (error || !data) { setNotice("Bidhaa haikupokelewa Stoo Kuu: " + (error?.message ?? "Jaribu tena.")); return; }
    setReceiveDrafts(current => ({ ...current, [product.id]: emptyDraft() }));
    setNotice("Bidhaa imepokelewa Stoo Kuu. Stock ya matawi haijabadilika.");
    await load(); onChanged();
  }

  async function transfer(product: Product) {
    if (!supabase || !shopId || !destinationBranchId) { setNotice("Chagua tawi la kupokea kwanza."); return; }
    const draft = getDraft(transferDrafts, product.id);
    const quantity = Number(draft.quantity.replace(/,/g, ""));
    if (!Number.isFinite(quantity) || quantity <= 0) { setNotice("Weka idadi ya kuhamisha kwa usahihi."); return; }
    const key = draft.key ?? makeKey();
    updateDraft(setTransferDrafts, product.id, { key });
    setBusyId(product.id + ":transfer"); setNotice("");
    const { data, error } = await supabase.rpc("transfer_main_stock_to_branch", {
      p_shop_id: shopId,
      p_branch_id: destinationBranchId,
      p_items: [{ product_id: product.id, quantity, unit_option_id: draft.unitOptionId || null }],
      p_idempotency_key: key,
      p_note: "Uhamisho kutoka Stoo Kuu kwenda tawi",
    });
    setBusyId(null);
    if (error || !data) { setNotice("Uhamisho haujakamilika: " + (error?.message ?? "Jaribu tena.")); return; }
    setTransferDrafts(current => ({ ...current, [product.id]: emptyDraft() }));
    setNotice("Uhamisho umethibitishwa. Stock ya tawi imeongezwa mara moja tu.");
    await load(); onChanged();
  }

  if (!canManageStock) return null;

  return <View style={[s.panel, { backgroundColor: palette.bg, borderColor: palette.border }]}>
    <View style={s.header}>
      <View style={{ flex: 1 }}>
        <Text style={[s.eyebrow, { color: palette.gold }]}>GUNX · CENTRAL WAREHOUSE</Text>
        <Text style={[s.title, { color: palette.text }]}>Stoo Kuu</Text>
        <Text style={[s.muted, { color: palette.muted }]}>Bidhaa hupokelewa hapa kwanza. POS ya tawi haitumii stock hii mpaka uhamisho uthibitishwe.</Text>
      </View>
      <Pressable onPress={() => void load()} style={[s.refresh, { borderColor: palette.border }]}><Text style={{ color: palette.text, fontWeight: "800" }}>Refresh</Text></Pressable>
    </View>
    <View style={[s.summary, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <Text style={[s.summaryLabel, { color: palette.muted }]}>BIDHAA ZENYE STOCK STOO KUU</Text>
      <Text style={[s.summaryValue, { color: palette.text }]}>{Object.values(balances).filter(value => value.quantity > 0).length}</Text>
    </View>
    <View style={s.warehouseTabs} accessibilityRole="tablist">
      <Pressable accessibilityRole="tab" accessibilityState={{selected:warehouseTab==="receive"}} onPress={()=>setWarehouseTab("receive")} style={[s.warehouseTab,warehouseTab==="receive"&&s.warehouseTabActive]}><Text style={[s.warehouseTabText,warehouseTab==="receive"&&s.warehouseTabTextActive]}>Pokea Stock</Text></Pressable>
      <Pressable accessibilityRole="tab" accessibilityState={{selected:warehouseTab==="transfer"}} onPress={()=>setWarehouseTab("transfer")} style={[s.warehouseTab,warehouseTab==="transfer"&&s.warehouseTabActive]}><Text style={[s.warehouseTabText,warehouseTab==="transfer"&&s.warehouseTabTextActive]}>Hamisha Stock</Text></Pressable>
    </View>
    <Text style={[s.section, { color: palette.text }]}>Chagua duka la kupokea</Text>
    <View style={s.branchRow}>
      {branches.map(branch => <Pressable key={branch.id} disabled={hasPendingTransfer} onPress={() => { setDestinationBranchId(branch.id); setTransferDrafts({}); }} style={[s.chip, { borderColor: destinationBranchId === branch.id ? palette.green : palette.border, backgroundColor: destinationBranchId === branch.id ? (darkMode ? "#173D36" : "#DCFCE7") : palette.card }]}><Text style={{ color: destinationBranchId === branch.id ? (darkMode ? "#86EFAC" : "#166534") : palette.text, fontSize: 11, fontWeight: "800" }}>{branch.name}</Text></Pressable>)}
    </View>
    {warehouseTab === "receive" && <Text style={[s.section, { color: palette.text }]}>Pokea bidhaa kwenye Stoo Kuu</Text>}
    {loading && <ActivityIndicator color={palette.green} />}
    {activeProducts.map(product => {
      const balance = balances[product.id]?.quantity ?? 0;
      const receiveDraft = getDraft(receiveDrafts, product.id);
      const transferDraft = getDraft(transferDrafts, product.id);
      const options = getOptions(product.id);
      const receiveUnit = getSelected(receiveDraft, product.id);
      const transferUnit = getSelected(transferDraft, product.id);
      const isLow = balance <= (balances[product.id]?.reorderLevel ?? product.reorderLevel) && (balances[product.id]?.reorderLevel ?? product.reorderLevel) > 0;
      return <View key={product.id} style={[s.product, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={s.productTop}>
          {product.imageUrl ? <Image source={{ uri: product.imageUrl }} style={[s.imageWrap, { borderColor: palette.border }]} resizeMode="cover" /> : <View style={[s.imageWrap, { borderColor: palette.border }]}><Text style={{ color: palette.gold, fontSize: 21, fontWeight: "900" }}>{product.name.slice(0, 1).toUpperCase()}</Text></View>}
          <View style={{ flex: 1 }}>
            <Text style={[s.productName, { color: palette.text }]}>{product.name}</Text>
            <Text style={[s.muted, { color: palette.muted }]}>{product.sku || "Hakuna SKU"} · Kipimo cha msingi: {product.unit}</Text>
            <Text style={[s.muted, { color: palette.muted }]}>Jumla ya stock inayoonekana: {branches.some(branch => branchLoadErrors[branch.id]) ? "Haijapatikana" : balance + branches.reduce((sum, branch) => sum + (branchBalances[branch.id]?.[product.id] ?? 0), 0)} {branches.some(branch => branchLoadErrors[branch.id]) ? "" : product.unit} · Stoo Kuu + matawi yaliyo chini ya ruhusa</Text>
          </View>
          <View style={[s.balanceBadge, { backgroundColor: balance <= 0 ? "#7F1D1D" : isLow ? "#78350F" : "#14532D" }]}>
            <Text style={s.balanceValue}>{balance.toLocaleString("en-US")} {product.unit}</Text>
            <Text style={s.balanceLabel}>{balance <= 0 ? "IMEISHA" : isLow ? "STOCK NDOGO" : "STOCK IPO"}</Text>
          </View>
        </View>
        {branches.map(branch => <Text key={branch.id} style={[s.muted, { color: palette.muted }]}>• {branch.name}: {branchLoadErrors[branch.id] ? "Haijapatikana" : (branchBalances[branch.id]?.[product.id] ?? 0) + " " + product.unit}</Text>)}
        {warehouseTab === "receive" && (
          <>
        <Text style={[s.section, { color: palette.text }]}>Pokea mzigo</Text>
        <View style={s.fieldRow}>
          <TextInput value={receiveDraft.quantity} editable={!receiveDraft.key} onChangeText={value => updateDraft(setReceiveDrafts, product.id, { quantity: value })} keyboardType="decimal-pad" placeholder="Idadi" placeholderTextColor={palette.muted} style={[s.input, { color: palette.text, borderColor: palette.border, backgroundColor: palette.input }]} />
          <TextInput value={receiveDraft.unitCost} editable={!receiveDraft.key} onChangeText={value => updateDraft(setReceiveDrafts, product.id, { unitCost: value })} keyboardType="decimal-pad" placeholder="Gharama ya kipimo (TZS)" placeholderTextColor={palette.muted} style={[s.input, { color: palette.text, borderColor: palette.border, backgroundColor: palette.input }]} />
        </View>
        <View style={s.branchRow}>
          <Pressable disabled={Boolean(receiveDraft.key)} onPress={() => updateDraft(setReceiveDrafts, product.id, { unitOptionId: "" })} style={[s.chip, { borderColor: !receiveDraft.unitOptionId ? palette.green : palette.border }]}><Text style={{ color: palette.text, fontSize: 10 }}>Kipimo: {product.unit}</Text></Pressable>
          {options.map(option => <Pressable key={option.id} disabled={Boolean(receiveDraft.key)} onPress={() => updateDraft(setReceiveDrafts, product.id, { unitOptionId: option.id })} style={[s.chip, { borderColor: receiveDraft.unitOptionId === option.id ? palette.green : palette.border }]}><Text style={{ color: palette.text, fontSize: 10 }}>{option.unitName} × {option.conversionFactor}</Text></Pressable>)}
        </View>
        <Text style={[s.muted, { color: palette.muted }]}>Bei ya kununua ni kwa kipimo ulichochagua. {receiveUnit ? "Jumla ya base units: " + (Number(receiveDraft.quantity || 0) * receiveUnit.conversionFactor).toLocaleString("en-US") : "Stock itahifadhiwa kwa kipimo cha msingi."}</Text>
        <Pressable disabled={busyId === product.id + ":receive"} onPress={() => void receive(product)} style={[s.action, { backgroundColor: palette.green }, busyId === product.id + ":receive" && { opacity: 0.55 }]}><Text style={s.actionText}>{busyId === product.id + ":receive" ? "Inapokea..." : "Pokea Stoo Kuu"}</Text></Pressable>
          </>
        )}
        {warehouseTab === "transfer" && (
          <>
        <Text style={[s.section, { color: palette.text }]}>Hamisha kwenda tawi</Text>
        <View style={s.fieldRow}>
          <TextInput value={transferDraft.quantity} editable={!transferDraft.key} onChangeText={value => updateDraft(setTransferDrafts, product.id, { quantity: value })} keyboardType="decimal-pad" placeholder="Idadi" placeholderTextColor={palette.muted} style={[s.input, { color: palette.text, borderColor: palette.border, backgroundColor: palette.input }]} />
          <Text style={[s.muted, { color: palette.muted, flex: 1, alignSelf: "center" }]}>{transferUnit ? "Itapunguza " + (Number(transferDraft.quantity || 0) * transferUnit.conversionFactor).toLocaleString("en-US") + " " + product.unit : "Kwa kipimo cha msingi"}</Text>
        </View>
        <View style={s.branchRow}>
          <Pressable disabled={Boolean(transferDraft.key)} onPress={() => updateDraft(setTransferDrafts, product.id, { unitOptionId: "" })} style={[s.chip, { borderColor: !transferDraft.unitOptionId ? palette.green : palette.border }]}><Text style={{ color: palette.text, fontSize: 10 }}>{product.unit}</Text></Pressable>
          {options.map(option => <Pressable key={option.id} disabled={Boolean(transferDraft.key)} onPress={() => updateDraft(setTransferDrafts, product.id, { unitOptionId: option.id })} style={[s.chip, { borderColor: transferDraft.unitOptionId === option.id ? palette.green : palette.border }]}><Text style={{ color: palette.text, fontSize: 10 }}>{option.unitName} × {option.conversionFactor}</Text></Pressable>)}
        </View>
        <Pressable disabled={busyId === product.id + ":transfer" || !destinationBranchId} onPress={() => void transfer(product)} style={[s.action, { backgroundColor: "#A87519" }, busyId === product.id + ":transfer" && { opacity: 0.55 }]}><Text style={s.actionText}>{busyId === product.id + ":transfer" ? "Inahamisha..." : "Thibitisha uhamisho"}</Text></Pressable>
          </>
        )}
      </View>;
    })}
    {!loading && !activeProducts.length && <Text style={[s.muted, { color: palette.muted }]}>Hakuna bidhaa bado. Ongeza bidhaa kwenye katalogi kwanza.</Text>}
    {!!notice && <Text style={[s.notice, { color: palette.text }]}>{notice}</Text>}
  </View>;
}

const s = StyleSheet.create({
  panel: { marginTop: 14, padding: 15, borderRadius: 18, borderWidth: 1 },
  warehouseTabs: { flexDirection: "row", gap: 7, padding: 5, marginTop: 12, borderRadius: 13, borderWidth: 1, borderColor: "#35546B", backgroundColor: "#0A2A66" },
  warehouseTab: { flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 9, paddingHorizontal: 6 },
  warehouseTabActive: { backgroundColor: "#F5B800", borderWidth: 1, borderColor: "#E0A700" },
  warehouseTabText: { color: "#D6E1EA", fontSize: 12, fontWeight: "900" },
  warehouseTabTextActive: { color: "#17233A" },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  eyebrow: { fontSize: 9, fontWeight: "900", letterSpacing: 1.4 },
  title: { fontSize: 22, fontWeight: "900", marginTop: 3 },
  muted: { fontSize: 11, lineHeight: 17, marginTop: 4 },
  refresh: { paddingHorizontal: 11, paddingVertical: 9, borderWidth: 1, borderRadius: 10 },
  summary: { marginTop: 13, padding: 12, borderWidth: 1, borderRadius: 12, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  summaryLabel: { fontSize: 10, fontWeight: "900", letterSpacing: 0.6 },
  summaryValue: { fontSize: 20, fontWeight: "900" },
  section: { fontSize: 12, fontWeight: "900", marginTop: 13, marginBottom: 7 },
  branchRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 7 },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 10, paddingVertical: 8 },
  product: { marginTop: 11, padding: 12, borderRadius: 14, borderWidth: 1 },
  productTop: { flexDirection: "row", alignItems: "center", gap: 9 },
  imageWrap: { width: 44, height: 44, borderWidth: 1, borderRadius: 10, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  productName: { fontSize: 13, fontWeight: "900" },
  balanceBadge: { paddingHorizontal: 8, paddingVertical: 7, borderRadius: 9, alignItems: "flex-end" },
  balanceValue: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  balanceLabel: { color: "#FFFFFF", fontSize: 8, fontWeight: "900", marginTop: 2 },
  fieldRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 10, fontSize: 12 },
  action: { marginTop: 9, borderRadius: 10, padding: 12, alignItems: "center" },
  actionText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  notice: { marginTop: 11, fontSize: 11, fontWeight: "800", lineHeight: 17 },
});