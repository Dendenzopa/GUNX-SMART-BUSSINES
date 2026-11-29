import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { supabase } from "../lib/supabase";
import { formatTZS } from "../domain/money";
import type { Product } from "../domain/types";

type Props = { shopId: string | null; onProductsChanged: () => void; darkMode?: boolean; language?: "sw" | "en" };

export default function ProductManagement({ shopId, onProductsChanged, darkMode = true, language = "sw" }: Props) {
  const tr = (sw: string, en: string) => language === "sw" ? sw : en;
  const [items, setItems] = useState<Product[]>([]);
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [unit, setUnit] = useState("piece");
  const [cost, setCost] = useState("");
  const [price, setPrice] = useState("");
  const [reorder, setReorder] = useState("0");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [canViewCost, setCanViewCost] = useState(false);

  async function load() {
    if (!supabase || !shopId) return;
    setBusy(true);
    const [{ data, error }, ownerResult, permissionResult, costPermissionResult, profitPermissionResult] = await Promise.all([
      supabase.rpc("get_shop_products", { p_shop_id: shopId }),
      supabase.rpc("has_shop_role", { p_shop_id: shopId, p_roles: ["owner"] }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "products.manage" }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "costs.view" }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "reports.profit" }),
    ]);
    const isOwner = !ownerResult.error && ownerResult.data === true;
    setCanManage(isOwner || (!permissionResult.error && permissionResult.data === true));
    setCanViewCost(isOwner || (!costPermissionResult.error && costPermissionResult.data === true) || (!profitPermissionResult.error && profitPermissionResult.data === true));
    setBusy(false);
    if (error) { setMessage(tr("Bidhaa hazijapakiwa: ", "Products could not be loaded: ") + error.message); return; }
    setItems((data ?? []).map((p: any) => ({
      id: p.id, name: p.name, sku: p.sku ?? "", unit: p.unit,
      costPrice: Number(p.cost_price ?? 0), sellingPrice: Number(p.selling_price),
      stockQuantity: Number(p.stock_quantity), reorderLevel: Number(p.reorder_level), active: p.active
    })));
  }

  useEffect(() => { void load(); }, [shopId]);

  function reset() {
    setName(""); setSku(""); setUnit("piece"); setCost(""); setPrice(""); setReorder("0"); setEditing(null);
  }

  function startEdit(p: Product) {
    setEditing(p.id); setName(p.name); setSku(p.sku); setUnit(p.unit);
    setCost(String(p.costPrice)); setPrice(String(p.sellingPrice)); setReorder(String(p.reorderLevel));
    setMessage(tr("Unahariri ", "Editing ") + p.name + tr(". Stock hubadilishwa kupitia Pokea stock.", ". Stock is adjusted through Receive Stock."));
  }

  async function save() {
    if (!supabase || !shopId) { setMessage(tr("Ingia kwenye akaunti ya duka kwanza.", "Sign in to the business account first.")); return; }
    const costValue = Number(cost), priceValue = Number(price), reorderValue = Number(reorder);
    if (name.trim().length < 2 || (canViewCost && (!Number.isFinite(costValue) || costValue < 0)) ||
        !Number.isFinite(priceValue) || priceValue < 0 ||
        !Number.isFinite(reorderValue) || reorderValue < 0 || !unit.trim()) {
      setMessage(tr("Jaza jina, unit, gharama, bei ya kuuza na kiwango cha tahadhari kwa usahihi.", "Enter a valid name, unit, cost, selling price, and reorder level.")); return;
    }
    setBusy(true); setMessage("");
    const payload: Record<string, unknown> = { name: name.trim(), sku: sku.trim() || null, unit: unit.trim(),
      selling_price: priceValue, reorder_level: reorderValue };
    if (canViewCost) payload.cost_price = costValue;
    const result = editing
      ? await supabase.from("products").update(payload).eq("id", editing).eq("shop_id", shopId)
      : await supabase.from("products").insert({ ...payload, shop_id: shopId, stock_quantity: 0 });
    setBusy(false);
    if (result.error) { setMessage(tr("Bidhaa haijahifadhiwa: ", "Product was not saved: ") + result.error.message); return; }
    setMessage(editing ? tr("Taarifa za bidhaa zimesasishwa.", "Product details updated.") : tr("Bidhaa mpya imeongezwa. Stock inaanza sifuri.", "New product added. Stock starts at zero."));
    reset(); await load(); onProductsChanged();
  }

  async function archive(p: Product) {
    if (!supabase || !shopId) return;
    setBusy(true);
    const { error } = await supabase.from("products").update({ active: false }).eq("id", p.id).eq("shop_id", shopId);
    setBusy(false);
    if (error) { setMessage(tr("Bidhaa haijaondolewa: ", "Product could not be archived: ") + error.message); return; }
    setMessage(p.name + tr(" imefichwa kwenye mauzo. Historia yake imehifadhiwa.", " was hidden from sales. Its history has been retained."));
    await load(); onProductsChanged();
  }

  async function restore(p: Product) {
    if (!supabase || !shopId) return;
    setBusy(true);
    const { error } = await supabase.from("products").update({ active: true }).eq("id", p.id).eq("shop_id", shopId);
    setBusy(false);
    if (error) { setMessage(tr("Bidhaa haijarejeshwa: ", "Product could not be restored: ") + error.message); return; }
    setMessage(p.name + tr(" imerejeshwa kwenye bidhaa zinazouzwa.", " was restored to active products."));
    await load(); onProductsChanged();
  }

  return <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: darkMode ? "#081522" : "#F8FAFC" }}>
    <Text style={[s.title, !darkMode && { color: "#142D42" }]}>{tr("Usimamizi wa bidhaa", "Product Management")}</Text>
    <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Ongeza bidhaa, hariri bei na taarifa, au ifiche bidhaa isiyouzwa. Stock inaongezwa kupitia sehemu ya Pokea stock.", "Add products, edit prices and details, or hide products that are no longer sold. Stock is added through Receive Stock.")}</Text>
    {canManage ? <View style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{editing ? tr("Hariri bidhaa", "Edit Product") : tr("Ongeza bidhaa mpya", "Add New Product")}</Text>
      <TextInput value={name} onChangeText={setName} placeholder={tr("Jina la bidhaa", "Product name")} placeholderTextColor="#8194A5" style={[s.input, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]}/>
      <TextInput value={sku} onChangeText={setSku} placeholder={tr("SKU / Barcode (hiari)", "SKU / Barcode (optional)")} placeholderTextColor="#8194A5" style={[s.input, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]}/>
      <TextInput value={unit} onChangeText={setUnit} placeholder={tr("Kipimo (mf. kipande, kg, lita)", "Unit (e.g. piece, kg, litre)")} placeholderTextColor="#8194A5" style={[s.input, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]}/>
      {canViewCost && <TextInput value={cost} onChangeText={setCost} placeholder={tr("Bei ya kununua (TZS)", "Purchase price (TZS)")} keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={[s.input, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]}/>}
      <TextInput value={price} onChangeText={setPrice} placeholder={tr("Bei ya kuuza (TZS)", "Selling price (TZS)")} keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={[s.input, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]}/>
      <TextInput value={reorder} onChangeText={setReorder} placeholder={tr("Tahadhari ya stock", "Stock alert level")} keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={[s.input, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]}/>
      <Pressable disabled={busy} onPress={save} style={s.button}><Text style={s.buttonText}>{busy ? tr("Inahifadhi...", "Saving...") : editing ? tr("Hifadhi mabadiliko", "Save Changes") : tr("Ongeza bidhaa", "Add Product")}</Text></Pressable>
      {editing && <Pressable onPress={reset} style={s.secondary}><Text style={s.buttonText}>{tr("Ghairi uhariri", "Cancel Editing")}</Text></Pressable>}
      {!!message && <Text style={s.message}>{message}</Text>}
    </View> : <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Kubadilisha katalogi, kuficha au kurejesha bidhaa kunaruhusiwa kwa Owner na Manager pekee. Stockkeeper anaweza kupokea stock kupitia sehemu ya Pokea stock.", "Only the Owner and Manager can edit the catalogue, hide, or restore products. Stockkeepers can receive stock through Receive Stock.")}</Text>}
    {!!message && !canManage && <Text style={s.message}>{message}</Text>}
    <View style={s.row}><Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{tr("Bidhaa zilizopo", "Existing Products")} ({items.filter(p => p.active).length})</Text><Pressable onPress={load}><Text style={[s.refresh, !darkMode && { color: "#087A5A" }]}>{tr("Refresh", "Refresh")}</Text></Pressable></View>
    {busy && <ActivityIndicator color="#43C99A"/>}
    {items.map(p => <View key={p.id} style={[s.item, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <View style={{flex:1}}>
        <Text style={[s.name, !darkMode && { color: "#142D42" }]}>{p.name} {!p.active ? tr("(Imefichwa)", "(Hidden)") : ""}</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{p.sku || tr("Hakuna SKU", "No SKU")} · {p.unit} · Stock {p.stockQuantity}</Text>
        <Text style={[s.price, !darkMode && { color: "#8A6512" }]}>{canViewCost ? `${tr("Gharama", "Cost")} ${formatTZS(p.costPrice)} · ` : ""}{tr("Bei", "Price")} {formatTZS(p.sellingPrice)}</Text>
      </View>
      {canManage && <View style={s.actions}>
        {p.active ? <>
          <Pressable onPress={() => startEdit(p)} style={s.small}><Text style={s.buttonText}>{tr("Hariri", "Edit")}</Text></Pressable>
          <Pressable onPress={() => archive(p)} style={s.small}><Text style={s.buttonText}>{tr("Ficha", "Hide")}</Text></Pressable>
        </> : <Pressable onPress={() => restore(p)} style={s.small}><Text style={s.buttonText}>{tr("Rejesha", "Restore")}</Text></Pressable>}
      </View>}
    </View>)}
    {!busy && items.length === 0 && <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Bado hakuna bidhaa. Ongeza bidhaa ya kwanza hapo juu.", "No products yet. Add your first product above.")}</Text>}
  </ScrollView>;
}

const s = StyleSheet.create({
  title:{color:"#F4F7FA",fontSize:23,fontWeight:"900"},copy:{color:"#91A4B5",fontSize:12,lineHeight:18,marginTop:6},
  panel:{backgroundColor:"#102438",borderColor:"#1D3A50",borderWidth:1,borderRadius:14,padding:14,marginTop:14},
  heading:{color:"#FFF",fontSize:16,fontWeight:"800"},input:{backgroundColor:"#0B1B2A",borderColor:"#2B4B61",borderWidth:1,borderRadius:9,color:"#F4F7FA",padding:12,marginTop:9,fontSize:13},
  button:{backgroundColor:"#16785C",padding:13,borderRadius:10,alignItems:"center",marginTop:12},secondary:{backgroundColor:"#173247",padding:12,borderRadius:10,alignItems:"center",marginTop:8},
  buttonText:{color:"#F5FFFA",fontWeight:"800",fontSize:12},message:{color:"#75E0B8",fontSize:12,marginTop:10,lineHeight:18},
  row:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginTop:18},refresh:{color:"#75E0B8",fontWeight:"800"},
  item:{backgroundColor:"#102438",borderColor:"#1D3A50",borderWidth:1,borderRadius:12,padding:12,marginTop:9,flexDirection:"row",alignItems:"center",gap:8},
  name:{color:"#F4F7FA",fontWeight:"800",fontSize:14},price:{color:"#D7B56D",fontSize:11,marginTop:5},actions:{gap:6},
  small:{backgroundColor:"#173D36",paddingHorizontal:11,paddingVertical:9,borderRadius:8}
});
