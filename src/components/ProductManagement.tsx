import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable as NativePressable, ScrollView, StyleSheet, TextInput as NativeTextInput, View, type DimensionValue } from "react-native";
import LocalizedPressable from "./LocalizedPressable";
const Pressable = LocalizedPressable;
import LocalizedTextInput from "./LocalizedTextInput";
const TextInput = LocalizedTextInput;
import LocalizedText from "./LocalizedText";
const Text = LocalizedText;
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { supabase } from "../lib/supabase";
import { formatTZS } from "../domain/money";
import type { Product } from "../domain/types";
import ProductUnitOptionsPanel from "./ProductUnitOptionsPanel";
import { saveProductUnitOption } from "../services/productUnits";

type Props = { shopId: string | null; branchId: string | null; onProductsChanged: () => void; darkMode?: boolean; language?: "sw" | "en"; canReceiveMainStock?: boolean; canManageOverride?: boolean };
type SelectedImage = { uri: string; mimeType?: string | null };
type DashboardMetric = { metric_date: string; sales_total: number | null; gross_profit: number | null; stock_in_quantity: number; stock_out_quantity: number };
function makeMainStockKey() { return "main-receipt-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12); }

export default function ProductManagement({ shopId, branchId, onProductsChanged, darkMode = true, language = "sw", canReceiveMainStock = true, canManageOverride }: Props) {
  const scrollRef = useRef<ScrollView | null>(null);
  const [formTop, setFormTop] = useState(0);
  const [items, setItems] = useState<Product[]>([]);
  const [stockHistory, setStockHistory] = useState<Array<{ id: string; productName: string; quantityChange: number; movementType: string; createdAt: string; reason: string | null }>>([]);
  const [dashboardMetrics, setDashboardMetrics] = useState<DashboardMetric[]>([]);
  const [dashboardLoaded, setDashboardLoaded] = useState(false);
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [unit, setUnit] = useState("piece");
  const [packEnabled, setPackEnabled] = useState(false);
  const [packUnit, setPackUnit] = useState("Kreti");
  const [unitsPerPack, setUnitsPerPack] = useState("10");
  const [packSellPrice, setPackSellPrice] = useState("");
  const [packBuyPrice, setPackBuyPrice] = useState("");
  const [incomingStock, setIncomingStock] = useState("0");
  const [pendingReceiptKey, setPendingReceiptKey] = useState<string | null>(null);
  const [cost, setCost] = useState("");
  const [price, setPrice] = useState("");
  const [reorder, setReorder] = useState("0");
  const [editing, setEditing] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<SelectedImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [canViewCost, setCanViewCost] = useState(false);
  const [stockTab, setStockTab] = useState<"summary" | "products" | "add">("summary");

  async function load() {
    if (!supabase || !shopId || !branchId) { setItems([]); setStockHistory([]); setDashboardMetrics([]); setDashboardLoaded(false); return; }
    // Never leave the previous branch's sales/profit visible while a new
    // branch is loading or if its dashboard query fails.
    setDashboardMetrics([]);
    setDashboardLoaded(false);
    setBusy(true);
    const [{ data, error }, branchStockResult, movementResult, dashboardResult, ownerResult, permissionResult, costPermissionResult, profitPermissionResult] = await Promise.all([
      supabase.rpc("get_shop_products", { p_shop_id: shopId }),
      supabase.rpc("get_branch_stock", { p_shop_id: shopId, p_branch_id: branchId }),
      supabase.from("branch_stock_movements").select("id,product_id,movement_type,quantity_change,created_at,adjustment_id").eq("shop_id", shopId).eq("branch_id", branchId).order("created_at", { ascending: false }).limit(30),
      supabase.rpc("get_branch_stock_dashboard_7d", { p_shop_id: shopId, p_branch_id: branchId }),
      supabase.rpc("has_shop_role", { p_shop_id: shopId, p_roles: ["owner"] }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "products.manage" }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "costs.view" }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "reports.profit" }),
    ]);
    const isOwner = !ownerResult.error && ownerResult.data === true;
    setCanManage(canManageOverride ?? (isOwner || (!permissionResult.error && permissionResult.data === true)));
    setCanViewCost(isOwner || (!costPermissionResult.error && costPermissionResult.data === true) || (!profitPermissionResult.error && profitPermissionResult.data === true));
    setBusy(false);
    if (error || branchStockResult.error || movementResult.error || dashboardResult.error) {
      setDashboardMetrics([]);
      setDashboardLoaded(false);
      setMessage("Bidhaa, stock, historia au takwimu za tawi hazijapakiwa. Tafadhali jaribu tena.");
      return;
    }
    const branchStock = new Map((branchStockResult.data ?? []).map((row: any) => [row.product_id, row]));
    setItems((data ?? []).map((p: any) => {
      const stock: any = branchStock.get(p.id);
      return {
        id: p.id, name: p.name, sku: p.sku ?? "", unit: p.unit,
        imageUrl: p.image_url ?? null,
        costPrice: Number(p.cost_price ?? 0), sellingPrice: Number(p.selling_price),
        stockQuantity: Number(stock?.quantity ?? 0), reorderLevel: Number(stock?.reorder_level ?? 0), active: p.active
      };
    }));
    setDashboardMetrics((dashboardResult.data ?? []).map((row: any) => ({
      metric_date: String(row.metric_date),
      sales_total: row.sales_total == null ? null : Number(row.sales_total),
      gross_profit: row.gross_profit == null ? null : Number(row.gross_profit),
      stock_in_quantity: Number(row.stock_in_quantity ?? 0),
      stock_out_quantity: Number(row.stock_out_quantity ?? 0),
    })));
    setDashboardLoaded(true);
    const productNames = new Map<string, string>((data ?? []).map((p: any) => [String(p.id), String(p.name)] as [string, string]));
    const adjustmentIds = [...new Set((movementResult.data ?? []).map((row: any) => row.adjustment_id).filter(Boolean))];
    const adjustmentResult = adjustmentIds.length
      ? await supabase.from("branch_stock_adjustments").select("id,reason").eq("shop_id", shopId).in("id", adjustmentIds)
      : { data: [], error: null };
    if (adjustmentResult.error) { setMessage("Historia ya marekebisho haijapakiwa. Tafadhali jaribu tena."); return; }
    const reasons = new Map<string, string>((adjustmentResult.data ?? []).map((row: any) => [String(row.id), String(row.reason)] as [string, string]));
    setStockHistory((movementResult.data ?? []).map((row: any) => ({
      id: row.id,
      productName: productNames.get(String(row.product_id)) ?? "Bidhaa",
      quantityChange: Number(row.quantity_change),
      movementType: row.movement_type,
      createdAt: row.created_at,
      reason: row.adjustment_id ? (reasons.get(String(row.adjustment_id)) ?? null) : null,
    })));
  }

  useEffect(() => { void load(); }, [shopId, branchId]);

  function reset() {
    setName(""); setSku(""); setUnit("piece"); setCost(""); setPrice(""); setReorder("0");
    setPackEnabled(false); setPackUnit("Kreti"); setUnitsPerPack("10"); setPackSellPrice(""); setPackBuyPrice(""); setIncomingStock("0"); setPendingReceiptKey(null);
    setEditing(null); setImageUrl(null); setSelectedImage(null);
  }

  function startEdit(p: Product) {
    setEditing(p.id); setName(p.name); setSku(p.sku); setUnit(p.unit);
    setPackEnabled(false); setPackUnit("Kreti"); setUnitsPerPack("10"); setPackSellPrice(""); setPackBuyPrice(""); setIncomingStock("0"); setPendingReceiptKey(null);
    setCost(String(p.costPrice)); setPrice(String(p.sellingPrice)); setReorder(String(p.reorderLevel));
    setImageUrl(p.imageUrl ?? null); setSelectedImage(null);
    setMessage("Unahariri " + p.name + ". Stock hubadilishwa kupitia Pokea stock.");
  }

  async function chooseImage(source: "camera" | "gallery") {
    try {
      const permission = source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setMessage(source === "camera" ? "Ruhusu kamera kwenye mipangilio ya simu ili kupiga picha ya bidhaa." : "Ruhusu Gallery ili kuchagua picha ya bidhaa.");
        return;
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.78,
      };
      const result = source === "camera"
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      setSelectedImage({ uri: asset.uri, mimeType: asset.mimeType });
      setMessage("Picha imechaguliwa. Ihakiki kisha hifadhi bidhaa.");
    } catch (error) {
      setMessage("Imeshindikana kufungua " + (source === "camera" ? "kamera" : "Gallery") + ". Tafadhali jaribu tena.");
    }
  }

  async function uploadProductImage(productId: string) {
    if (!supabase || !shopId || !selectedImage) return;
    const { data: userResult, error: userError } = await supabase.auth.getUser();
    if (userError || !userResult.user) throw new Error("Akaunti haijathibitishwa. Ingia tena kisha ujaribu kupakia picha.");
    // React Native must upload raw file bytes; Blob/fetch(uri).blob() is unreliable
    // on native platforms and can result in a failed or malformed Storage upload.
    const localFile = new File(selectedImage.uri);
    if (!localFile.exists) throw new Error("Picha haipatikani kwenye simu. Chagua picha tena.");
    const mimeType = selectedImage.mimeType || localFile.type || "image/jpeg";
    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      throw new Error("Tumia picha ya JPG, PNG au WEBP.");
    }
    const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
    const fileBytes = await localFile.bytes();
    if (!fileBytes.byteLength) throw new Error("Picha haina data inayoweza kusomwa.");
    if (fileBytes.byteLength > 5 * 1024 * 1024) throw new Error("Picha imezidi 5 MB. Punguza ukubwa wake kisha ujaribu tena.");
    const path = shopId + "/" + userResult.user.id + "/products/" + productId + "." + extension;
    const { error: uploadError } = await supabase.storage.from("business-assets").upload(path, fileBytes, {
      contentType: mimeType,
      cacheControl: "3600",
      upsert: true,
    });
    if (uploadError) throw uploadError;
    const publicUrl = supabase.storage.from("business-assets").getPublicUrl(path).data.publicUrl + "?v=" + Date.now();
    const { error: updateError } = await supabase.from("products")
      .update({ image_url: publicUrl }).eq("id", productId).eq("shop_id", shopId);
    if (updateError) throw updateError;
    setImageUrl(publicUrl);
  }

  async function save() {
    if (!supabase || !shopId) { setMessage("Ingia kwenye akaunti ya duka kwanza."); return; }
    const packFactor = Number(unitsPerPack.replace(/,/g, ""));
    const packSellValue = Number(packSellPrice.replace(/,/g, ""));
    const packBuyValue = packBuyPrice.trim() ? Number(packBuyPrice.replace(/,/g, "")) : 0;
    const enteredCostValue = cost.trim() ? Number(cost.replace(/,/g, "")) : 0;
    const costValue = packEnabled && packBuyPrice.trim() && Number.isFinite(packFactor) && packFactor > 0
      ? packBuyValue / packFactor : enteredCostValue;
    const priceValue = Number(price.replace(/,/g, ""));
    const reorderValue = Number(reorder.replace(/,/g, ""));
    const incomingValue = canReceiveMainStock ? Number(incomingStock.replace(/,/g, "")) : 0;
    if (name.trim().length < 2 || (canViewCost && (!Number.isFinite(costValue) || costValue < 0)) ||
        !Number.isFinite(priceValue) || priceValue < 0 ||
        !Number.isFinite(reorderValue) || reorderValue < 0 || !unit.trim() ||
        !Number.isFinite(incomingValue) || incomingValue < 0) {
      setMessage("Jaza jina, kipimo, bei na kiasi cha kuingiza Stoo Kuu kwa usahihi."); return;
    }
    if (packEnabled && (!packUnit.trim() || packUnit.trim().toLowerCase() === unit.trim().toLowerCase() ||
        !Number.isInteger(packFactor) || packFactor < 2 || !Number.isFinite(packSellValue) || packSellValue <= 0)) {
      setMessage("Kipimo cha jumla kinahitaji jina tofauti, idadi kamili ya vipande na bei ya kuuza kwa pakiti."); return;
    }
    if (incomingValue > 0 && (canViewCost || canReceiveMainStock) && !cost.trim() && (!packEnabled || !packBuyPrice.trim())) {
      setMessage("Weka gharama ya kununua ya kipimo unachopokea. Andika 0 ikiwa bidhaa ni ya bure."); return;
    }
    if (packEnabled && incomingValue > 0 && (!Number.isInteger(incomingValue) || !Number.isFinite(packBuyValue) || packBuyValue < 0)) {
      setMessage("Idadi ya makreti/boksi iwe namba kamili na gharama yake iwe sahihi."); return;
    }
    setBusy(true); setMessage("");
    const payload: Record<string, unknown> = { name: name.trim(), sku: sku.trim() || null, unit: unit.trim(),
      selling_price: priceValue, reorder_level: reorderValue };
    if (canViewCost) payload.cost_price = costValue;
    const result = editing
      ? await supabase.from("products").update(payload).eq("id", editing).eq("shop_id", shopId)
      : await supabase.from("products").insert({ ...payload, shop_id: shopId, stock_quantity: 0 }).select("id").single();
    if (result.error) {
      setBusy(false); setMessage("Bidhaa haijahifadhiwa. Tafadhali hakiki taarifa zako ujaribu tena."); return;
    }
    const productId = editing ?? (result.data as { id?: string } | null)?.id;
    if (!productId) {
      setBusy(false); setMessage("Bidhaa imehifadhiwa lakini kitambulisho chake hakikupatikana. Refresh kisha ujaribu tena."); return;
    }
    if (!editing) setEditing(productId);
    if (selectedImage) {
      try {
        await uploadProductImage(productId);
      } catch (error) {
        setBusy(false);
        const reason = error instanceof Error ? error.message : String(error);
        setMessage("Taarifa za bidhaa zimehifadhiwa, lakini picha haikupakiwa: " + reason.slice(0, 180));
        await load(); onProductsChanged(); return;
      }
    }
    let packOptionId: string | null = null;
    if (packEnabled) {
      try {
        packOptionId = await saveProductUnitOption({
          shopId, productId, unitName: packUnit.trim(), conversionFactor: packFactor,
          sellingPrice: packSellValue, active: true,
        });
      } catch (error) {
        setBusy(false);
        const reason = error instanceof Error ? error.message : String(error);
        setMessage("Bidhaa imehifadhiwa, lakini kipimo cha jumla hakijahifadhiwa: " + reason.slice(0, 160));
        await load(); onProductsChanged(); return;
      }
    }
    if (incomingValue > 0) {
      const key = pendingReceiptKey ?? makeMainStockKey();
      setPendingReceiptKey(key);
      const receiveUnitCost = packEnabled ? packBuyValue : costValue;
      const { data: receiptId, error: receiptError } = await supabase.rpc("receive_main_stock_in_unit", {
        p_shop_id: shopId,
        p_items: [{ product_id: productId, quantity: incomingValue, unit_option_id: packEnabled ? packOptionId : null, unit_cost: receiveUnitCost }],
        p_idempotency_key: key,
        p_note: "Upokeaji wa mwanzo kupitia fomu ya kuongeza bidhaa",
      });
      if (receiptError || !receiptId) {
        setBusy(false);
        setMessage("Bidhaa imehifadhiwa, lakini mzigo haujapokelewa Stoo Kuu. Rekebisha hitilafu kisha bonyeza Hifadhi tena; usitengeneze bidhaa mpya.");
        await load(); onProductsChanged(); return;
      }
      setPendingReceiptKey(null);
    }
    setBusy(false);
    setMessage(editing ? "Bidhaa imesasishwa." : "Bidhaa mpya imeongezwa.");
    reset(); await load(); onProductsChanged();
  }

  async function archive(p: Product) {
    if (!supabase || !shopId) return;
    setBusy(true);
    const { error } = await supabase.from("products").update({ active: false }).eq("id", p.id).eq("shop_id", shopId);
    setBusy(false);
    if (error) { setMessage("Bidhaa haijaondolewa. Tafadhali jaribu tena."); return; }
    setMessage(p.name + " imefichwa kwenye mauzo. Historia yake imehifadhiwa.");
    await load(); onProductsChanged();
  }

  async function restore(p: Product) {
    if (!supabase || !shopId) return;
    setBusy(true);
    const { error } = await supabase.from("products").update({ active: true }).eq("id", p.id).eq("shop_id", shopId);
    setBusy(false);
    if (error) { setMessage("Bidhaa haijarejeshwa. Tafadhali jaribu tena."); return; }
    setMessage(p.name + " imerejeshwa kwenye bidhaa zinazouzwa.");
    await load(); onProductsChanged();
  }

  const activeItems = items.filter(item => item.active);
  const lowStockItems = activeItems.filter(item => item.reorderLevel > 0 && item.stockQuantity <= item.reorderLevel);
  const stockCapital = activeItems.reduce((sum, item) => sum + item.costPrice * item.stockQuantity, 0);
  const expectedSales = activeItems.reduce((sum, item) => sum + item.sellingPrice * item.stockQuantity, 0);
  const expectedProfit = expectedSales - stockCapital;
  const stockValueVisible = canViewCost;
  const previewPackageCount = Math.max(0, Number(incomingStock.replace(/,/g, "")) || 0);
  const previewPackFactor = Math.max(0, Number(unitsPerPack.replace(/,/g, "")) || 0);
  const previewPieces = previewPackageCount * (packEnabled ? previewPackFactor : 1);
  const previewBuyTotal = previewPackageCount * (packEnabled && packBuyPrice.trim() ? (Number(packBuyPrice.replace(/,/g, "")) || 0) : (Number(cost.replace(/,/g, "")) || 0));
  const previewWholesaleTotal = previewPackageCount * (packEnabled ? (Number(packSellPrice.replace(/,/g, "")) || 0) : (Number(price.replace(/,/g, "")) || 0));
  const previewRetailTotal = previewPieces * (Number(price.replace(/,/g, "")) || 0);

  return <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" style={{ backgroundColor: darkMode ? "#081522" : "#F8FAFC" }} contentContainerStyle={s.content}>
    <View style={s.intro}>
      <View style={s.introCopy}>
        <Text style={[s.eyebrow, !darkMode && { color: "#087A5A" }]}>GUNX SMART BUSINESS · STOCK</Text>
        <Text style={[s.title, !darkMode && { color: "#142D42" }]}>Stock Dashboard</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Dhibiti bidhaa, vipimo, bei na salio la stoo sehemu moja.</Text>
      </View>
      <View style={s.headerActions}><Pressable disabled={busy||!canManage} onPress={()=>setStockTab("add")} style={[s.addTopButton,(busy||!canManage)&&{opacity:0.5}]}><Text style={s.addTopButtonText}>＋ Ongeza</Text></Pressable><View style={s.countBadge}><Text style={s.countValue}>{items.filter(p => p.active).length}</Text><Text style={s.countLabel}>ACTIVE</Text></View><Pressable disabled={busy||Boolean(pendingReceiptKey)} onPress={reset} style={[s.resetButton,(busy||Boolean(pendingReceiptKey))&&{opacity:0.5}]}><Text style={s.resetText}>Reset</Text></Pressable></View>
    </View>
    <View style={s.stockTabs} accessibilityRole="tablist">
      {([{id:"summary",label:"Muhtasari"},{id:"products",label:"Bidhaa"},{id:"add",label:"Ongeza"}] as const).map(tab=><Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{selected:stockTab===tab.id}} onPress={()=>setStockTab(tab.id)} style={[s.stockTab,stockTab===tab.id&&s.stockTabActive]}><Text style={[s.stockTabText,stockTab===tab.id&&s.stockTabTextActive]}>{tab.label}</Text></Pressable>)}
    </View>
    {stockTab === "summary" && (
      <>
    <View style={s.stockMetrics}>
      <View style={[s.stockMetric, !darkMode && s.stockMetricLight]}>
        <Text style={s.stockMetricLabel}>MTAJI WA STOCK</Text>
        <Text style={s.stockMetricValue}>{stockValueVisible ? formatTZS(stockCapital) : "—"}</Text>
      </View>
      <View style={[s.stockMetric, !darkMode && s.stockMetricLight]}>
        <Text style={s.stockMetricLabel}>MAUZO YANAYOTARAJIWA</Text>
        <Text style={s.stockMetricValue}>{formatTZS(expectedSales)}</Text>
      </View>
      <View style={[s.stockMetric, !darkMode && s.stockMetricLight]}>
        <Text style={s.stockMetricLabel}>FAIDA INAYOTARAJIWA</Text>
        <Text style={[s.stockMetricValue, { color: "#75E0B8" }]}>{stockValueVisible ? formatTZS(expectedProfit) : "—"}</Text>
      </View>
      <View style={[s.stockMetric, !darkMode && s.stockMetricLight]}>
        <Text style={s.stockMetricLabel}>STOCK NDOGO</Text>
        <Text style={[s.stockMetricValue, { color: lowStockItems.length ? "#F2C879" : "#75E0B8" }]}>{lowStockItems.length} bidhaa</Text>
      </View>
    </View>
    <View style={s.stockSection}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Mauzo na faida · siku 7</Text>
      {!dashboardLoaded ? <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Takwimu za mauzo na faida hazijapakiwa.</Text> : dashboardMetrics.length === 0 ? <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Hakuna takwimu za kuonyesha.</Text> : dashboardMetrics.every(row => row.sales_total === null) ? <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Huna ruhusa ya kuona takwimu za mauzo na faida.</Text> : dashboardMetrics.some(row => row.sales_total !== null) ? dashboardMetrics.map(row => {
        const maxSales = Math.max(1, ...dashboardMetrics.map(point => Number(point.sales_total ?? 0)));
        const day = new Date(row.metric_date + "T12:00:00").toLocaleDateString(language === "sw" ? "sw-TZ" : "en-TZ", { weekday: "short" });
        return <View key={"sales-" + row.metric_date} style={s.chartMetricRow}>
          <Text style={[s.chartDay, !darkMode && { color: "#526477" }]}>{day}</Text>
          <View style={s.chartMetricBody}>
            <View style={s.chartLegendRow}><Text style={[s.chartLegend, !darkMode && { color: "#526477" }]}>Mauzo</Text><Text style={[s.chartValue, !darkMode && { color: "#142D42" }]}>{row.sales_total === null ? "—" : formatTZS(row.sales_total)}</Text></View>
            <View style={s.chartTrack}><View style={[s.chartFill, { width: (Math.max(0, Math.min(100, Number(row.sales_total ?? 0) / maxSales * 100)) + "%") as DimensionValue, backgroundColor: "#43C99A" }]} /></View>
            {row.gross_profit !== null && <><View style={s.chartLegendRow}><Text style={[s.chartLegend, !darkMode && { color: "#526477" }]}>Faida</Text><Text style={[s.chartValue, !darkMode && { color: "#142D42" }]}>{formatTZS(row.gross_profit)}</Text></View><View style={s.chartTrack}><View style={[s.chartFill, { width: (Math.max(0, Math.min(100, row.gross_profit / maxSales * 100)) + "%") as DimensionValue, backgroundColor: "#D7B56D" }]} /></View></>}
          </View>
        </View>;
      }) : <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Hakuna mauzo ya kuonyesha katika siku 7 zilizopita.</Text>}
    </View>
    <View style={s.stockSection}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Stock iliyoingia na kutoka · siku 7</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Vipimo vya bidhaa, si thamani ya fedha.</Text>
      {dashboardMetrics.some(row => row.stock_in_quantity > 0 || row.stock_out_quantity > 0) ? dashboardMetrics.map(row => {
        const maxMovement = Math.max(1, ...dashboardMetrics.map(point => Math.max(point.stock_in_quantity, point.stock_out_quantity)));
        const day = new Date(row.metric_date + "T12:00:00").toLocaleDateString(language === "sw" ? "sw-TZ" : "en-TZ", { weekday: "short" });
        return <View key={"movement-" + row.metric_date} style={s.chartMetricRow}>
          <Text style={[s.chartDay, !darkMode && { color: "#526477" }]}>{day}</Text>
          <View style={s.chartMetricBody}>
            <View style={s.chartLegendRow}><Text style={[s.chartLegend, !darkMode && { color: "#526477" }]}>Imeingia</Text><Text style={[s.chartValue, !darkMode && { color: "#142D42" }]}>{row.stock_in_quantity}</Text></View>
            <View style={s.chartTrack}><View style={[s.chartFill, { width: (Math.max(0, Math.min(100, row.stock_in_quantity / maxMovement * 100)) + "%") as DimensionValue, backgroundColor: "#43C99A" }]} /></View>
            <View style={s.chartLegendRow}><Text style={[s.chartLegend, !darkMode && { color: "#526477" }]}>Imetoka</Text><Text style={[s.chartValue, !darkMode && { color: "#142D42" }]}>{row.stock_out_quantity}</Text></View>
            <View style={s.chartTrack}><View style={[s.chartFill, { width: (Math.max(0, Math.min(100, row.stock_out_quantity / maxMovement * 100)) + "%") as DimensionValue, backgroundColor: "#F2C879" }]} /></View>
          </View>
        </View>;
      }) : <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Hakuna mwendo wa stock katika siku 7 zilizopita.</Text>}
    </View>
    <View style={s.stockSection}>
      <View style={s.row}>
        <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Agiza upya</Text>
        <Text style={[s.copy, { marginTop: 0 }]}>Hadi mara 3 ya kiwango cha chini</Text>
      </View>
      {lowStockItems.length ? lowStockItems.map(item => {
        const target = Math.max(item.reorderLevel * 3, item.reorderLevel);
        const suggested = Math.max(0, Math.ceil(target - item.stockQuantity));
        return <View key={"reorder-" + item.id} style={[s.reorderItem, !darkMode && s.reorderItemLight]}>
          <View style={{ flex: 1 }}>
            <Text style={[s.name, !darkMode && { color: "#142D42" }]}>{item.name}</Text>
            <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Baki {item.stockQuantity} {item.unit} · Kiwango cha chini {item.reorderLevel}</Text>
          </View>
          <Text style={s.reorderBadge}>Agiza {suggested}</Text>
        </View>;
      }) : <View style={[s.reorderEmpty, !darkMode && { backgroundColor: "#F0FDF4", borderColor: "#BBF7D0" }]}>
        <Text style={[s.copy, !darkMode && { color: "#166534" }]}>Hakuna bidhaa za kuagiza upya kwa sasa.</Text>
      </View>}
    </View>
    <View style={s.stockSection}>
      <View style={s.row}>
        <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Historia ya stock</Text>
        <Text style={[s.copy, { marginTop: 0 }]}>Mabadiliko 30 ya mwisho</Text>
      </View>
      {stockHistory.length ? stockHistory.map(entry => {
        const label = entry.movementType === "receive_in" || entry.movementType === "pharmacy_receive_in" || entry.movementType === "pharmacy_opening_in" ? "Stock imeingia"
          : entry.movementType === "sale_out" || entry.movementType === "pharmacy_dispense_out" ? "Imeuzwa"
          : entry.movementType === "transfer_in" ? "Uhamisho umeingia"
          : entry.movementType === "transfer_out" ? "Uhamisho umetoka"
          : entry.movementType === "adjustment_in" || entry.movementType === "pharmacy_adjust_in" ? "Marekebisho (+)"
          : entry.movementType === "adjustment_out" || entry.movementType === "pharmacy_adjust_out" ? "Marekebisho (-)"
          : entry.movementType;
        return <View key={entry.id} style={[s.historyItem, !darkMode && s.reorderItemLight]}>
          <View style={{ flex: 1 }}>
            <Text style={[s.name, !darkMode && { color: "#142D42" }]}>{entry.productName}</Text>
            <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{label} · {new Date(entry.createdAt).toLocaleString()}</Text>
            {!!entry.reason && <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Sababu: {entry.reason}</Text>}
          </View>
          <Text style={[s.historyQuantity, { color: entry.quantityChange >= 0 ? "#75E0B8" : "#F2C879" }]}>{entry.quantityChange > 0 ? "+" : ""}{entry.quantityChange}</Text>
        </View>;
      }) : <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Hakuna historia ya stock kwenye tawi hili bado.</Text>}
    </View>
      </>
    )}
    {stockTab === "add" && (
      <>
    {canManage ? <View onLayout={event=>setFormTop(event.nativeEvent.layout.y)} style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <View style={s.sectionTop}>
        <View style={s.sectionMarker} />
        <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{editing ? "Hariri bidhaa" : "Ongeza bidhaa mpya"}</Text>
      </View>
      <View style={[s.photoEditor, darkMode && s.photoEditorDark]}>
        <View style={[s.photoPreview, darkMode && s.photoPreviewDark]}>
          {selectedImage?.uri || imageUrl
            ? <Image source={{ uri: selectedImage?.uri ?? imageUrl! }} style={s.photoImage} resizeMode="cover" />
            : <View style={s.photoEmpty}><Text style={[s.photoGlyph, !darkMode && { color: "#64748B" }]}>▧</Text><Text style={[s.photoEmptyText, !darkMode && { color: "#64748B" }]}>NO PHOTO</Text></View>}
        </View>
        <View style={s.photoActions}>
          <View style={s.photoActionRow}>
            <Pressable disabled={busy} onPress={() => void chooseImage("camera")} style={[s.photoButton, busy && { opacity: 0.6 }]}>
              <Text style={s.photoButtonIcon}>◎</Text><Text style={s.photoButtonText}>Piga picha</Text>
            </Pressable>
            <Pressable disabled={busy} onPress={() => void chooseImage("gallery")} style={[s.photoButtonSecondary, darkMode && s.photoButtonSecondaryDark, busy && { opacity: 0.6 }]}>
              <Text style={[s.photoButtonIcon, !darkMode && { color: "#166534" }]}>▧</Text><Text style={[s.photoButtonText, !darkMode && { color: "#166534" }]}>Chagua Gallery</Text>
            </Pressable>
          </View>
          <Text style={[s.photoHint, darkMode && { color: "#CBD5E1" }]}>JPG, PNG au WEBP · hadi 5 MB</Text>
        </View>
      </View>
      <View style={s.formSectionHeader}><View style={[s.formSectionNumber,{backgroundColor:"#D7B56D"}]}><Text style={s.formSectionNumberText}>01</Text></View><Text style={[s.label,!darkMode&&{color:"#526477"}]}>TAARIFA ZA BIDHAA</Text></View>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Jina la bidhaa</Text><TextInput value={name} onChangeText={setName} placeholder="Jina la bidhaa" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>SKU / Barcode (hiari)</Text><TextInput value={sku} onChangeText={setSku} placeholder="SKU / Barcode (hiari)" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      <View style={s.formSectionHeader}><View style={[s.formSectionNumber,{backgroundColor:"#2878D0"}]}><Text style={s.formSectionNumberText}>02</Text></View><Text style={[s.label,!darkMode&&{color:"#526477"}]}>VIPIMO VYA BIDHAA</Text></View>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel,darkMode&&s.fieldLabelDark]}>Chagua kipimo cha bidhaa</Text><View style={s.unitPresetGrid}>{[{name:"Piece",color:"#333333"},{name:"Crate",color:"#D94141"},{name:"Dozen",color:"#2878D0"},{name:"Pack",color:"#239653"},{name:"Box",color:"#E58B21"},{name:"Carton",color:"#8755C5"},{name:"Pair",color:"#9A704D"},{name:"Bale",color:"#168C8C"},{name:"Sack",color:"#C52A9D"},{name:"Bundle",color:"#344F91"}].map(option=><Pressable key={option.name} disabled={Boolean(pendingReceiptKey)} onPress={()=>{setUnit("piece");if(option.name==="Piece"){setPackEnabled(false);}else{setPackUnit(option.name);setPackEnabled(true);}}} style={[s.unitPresetButton,{borderColor:(packEnabled?packUnit===option.name:option.name==="Piece")?option.color:"#456178",backgroundColor:(packEnabled?packUnit===option.name:option.name==="Piece")?option.color+"33":"#173247"}]}><View style={[s.unitColorDot,{backgroundColor:option.color}]}/><Text style={[s.unitPresetText,{color:(packEnabled?packUnit===option.name:option.name==="Piece")?"#FFFFFF":"#DCE8F5"}]}>{option.name}{option.name==="Piece"?" (Pc)":option.name==="Dozen"?" (Doz)":option.name==="Pack"?" (Pkt)":option.name==="Carton"?" (Ctn)":""}</Text></Pressable>)}</View><Text style={[s.photoHint,darkMode&&{color:"#CBD5E1"}]}>Piece ndiyo kipimo cha msingi cha hesabu. Vipimo vingine hubadilishwa kwenda Piece.</Text></View>
      {packEnabled && <View style={{marginTop:2}}><View style={s.fieldGroup}><Text style={[s.fieldLabel,darkMode&&s.fieldLabelDark]}>Idadi ya Piece ndani ya {packUnit} moja</Text><TextInput value={unitsPerPack} onChangeText={setUnitsPerPack} editable={!pendingReceiptKey} placeholder="Mfano: 12" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#9FB0C0":"#64748B"} style={[s.input,!darkMode&&s.inputLight]}/></View><Text style={[s.copy,!darkMode&&{color:"#526477"}]}>{packUnit} 1 = {Number.isFinite(Number(unitsPerPack))?Number(unitsPerPack):"—"} Piece</Text></View>}
      <View style={s.formSectionHeader}><View style={[s.formSectionNumber,{backgroundColor:"#E58B21"}]}><Text style={s.formSectionNumberText}>03</Text></View><Text style={[s.label,!darkMode&&{color:"#526477"}]}>BEI ZA BIDHAA</Text></View>
      {!packEnabled && (canViewCost || (canReceiveMainStock && !editing)) && <View style={s.fieldGroup}><Text style={[s.fieldLabel,darkMode&&s.fieldLabelDark]}>Bei ya kununua kwa Piece moja (TZS)</Text><TextInput value={cost} onChangeText={setCost} editable={!pendingReceiptKey} placeholder="Gharama kwa kipande" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#9FB0C0":"#64748B"} style={[s.input,!darkMode&&s.inputLight]}/></View>}
      {packEnabled && canReceiveMainStock && (canViewCost || !editing) && <View style={s.fieldGroup}><Text style={[s.fieldLabel,darkMode&&s.fieldLabelDark]}>Bei ya kununua kwa {packUnit} moja (TZS)</Text><TextInput value={packBuyPrice} onChangeText={setPackBuyPrice} editable={!pendingReceiptKey} placeholder="Mfano: 14000" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#9FB0C0":"#64748B"} style={[s.input,!darkMode&&s.inputLight]}/></View>}
      {packEnabled && <View style={s.fieldGroup}><Text style={[s.fieldLabel,darkMode&&s.fieldLabelDark]}>Bei ya kuuza jumla kwa {packUnit} moja (TZS)</Text><TextInput value={packSellPrice} onChangeText={setPackSellPrice} editable={!pendingReceiptKey} placeholder="Mfano: 16000" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#9FB0C0":"#64748B"} style={[s.input,!darkMode&&s.inputLight]}/></View>}
      <View style={s.fieldGroup}><Text style={[s.fieldLabel,darkMode&&s.fieldLabelDark]}>Bei ya kuuza reja reja kwa Piece moja (TZS)</Text><TextInput value={price} onChangeText={setPrice} placeholder="Bei kwa chupa / kg / kipande" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#9FB0C0":"#64748B"} style={[s.input,!darkMode&&s.inputLight]}/></View>
<View style={s.formSectionHeader}><View style={[s.formSectionNumber,{backgroundColor:"#8755C5"}]}><Text style={s.formSectionNumberText}>04</Text></View><Text style={[s.label,!darkMode&&{color:"#526477"}]}>JUMLA YA GHARAMA</Text></View>
      {canReceiveMainStock ? (
        <>
          <View style={s.fieldGroup}><Text style={[s.fieldLabel,darkMode&&s.fieldLabelDark]}>{packEnabled?"Idadi ya pakiti za kuingiza Stoo Kuu":"Idadi ya kipimo cha msingi cha kuingiza Stoo Kuu"}</Text><TextInput value={incomingStock} onChangeText={setIncomingStock} editable={!pendingReceiptKey} placeholder="0" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#9FB0C0":"#64748B"} style={[s.input,!darkMode&&s.inputLight]}/></View>
          <View style={[s.initialStockNote,darkMode&&s.initialStockNoteDark]}><Text style={[s.initialStockLabel,darkMode&&{color:"#DCE8F5"}]}>Muhtasari wa upokeaji</Text><Text style={[s.initialStockValue,darkMode&&{color:"#86EFAC"}]}>{Number.isFinite(Number(incomingStock))?Number(incomingStock)*(packEnabled?(Number(unitsPerPack)||0):1):"—"} {unit}</Text><Text style={[s.initialStockHint,darkMode&&{color:"#B8C7D5"}]}>Kiasi hiki kitaingia Stoo Kuu pekee. Matawi yatapokea baada ya uhamisho.</Text></View>
        </>
      ) : (
        <View style={[s.initialStockNote,darkMode&&s.initialStockNoteDark]}><Text style={[s.initialStockHint,darkMode&&{color:"#B8C7D5"}]}>Bidhaa itahifadhiwa bila stock. Mtumiaji mwenye ruhusa ya stock.manage atapokea mzigo Stoo Kuu.</Text></View>
      )}
      <View style={s.fieldGroup}><Text style={[s.fieldLabel,darkMode&&s.fieldLabelDark]}>Tahadhari ya stock ya tawi</Text><TextInput value={reorder} onChangeText={setReorder} placeholder="Tahadhari ya stock" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#9FB0C0":"#64748B"} style={[s.input,!darkMode&&s.inputLight]}/></View>
      <View style={[s.autoSummary,darkMode&&s.autoSummaryDark]}><Text style={[s.autoSummaryTitle,darkMode&&{color:"#FFFFFF"}]}>MUHTASARI WA KIOTOMATIKI</Text><View style={s.autoSummaryRow}><Text style={[s.autoSummaryLabel,darkMode&&{color:"#A9E8CE"}]}>Jumla ya Piece</Text><Text style={[s.autoSummaryValue,darkMode&&{color:"#FFFFFF"}]}>{previewPieces.toLocaleString()} Pc</Text></View><View style={s.autoSummaryRow}><Text style={[s.autoSummaryLabel,darkMode&&{color:"#A9E8CE"}]}>Gharama ya kununua Stock</Text><Text style={[s.autoSummaryValue,darkMode&&{color:"#FFFFFF"}]}>{formatTZS(previewBuyTotal)}</Text></View><View style={s.autoSummaryRow}><Text style={[s.autoSummaryLabel,darkMode&&{color:"#A9E8CE"}]}>Thamani ya kuuza jumla</Text><Text style={[s.autoSummaryValue,darkMode&&{color:"#FFFFFF"}]}>{formatTZS(previewWholesaleTotal)}</Text></View><View style={s.autoSummaryRow}><Text style={[s.autoSummaryLabel,darkMode&&{color:"#A9E8CE"}]}>Thamani ya kuuza Piece</Text><Text style={[s.autoSummaryValue,darkMode&&{color:"#FFFFFF"}]}>{formatTZS(previewRetailTotal)}</Text></View></View>
      <Pressable disabled={busy} onPress={save} style={[s.button, busy && { opacity: 0.6 }]}><Text style={s.buttonText}>{busy ? "Inahifadhi..." : editing ? "Hifadhi mabadiliko" : "＋  Ongeza bidhaa"}</Text></Pressable>
      {editing && <Pressable disabled={busy} onPress={reset} style={s.secondary}><Text style={s.secondaryText}>Ghairi uhariri</Text></Pressable>}
      {!!message && <Text style={[s.message, !darkMode && s.messageLight]}>{message}</Text>}
    </View> : <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Kubadilisha katalogi, picha, kuficha au kurejesha bidhaa kunaruhusiwa kwa Owner na Manager mwenye ruhusa ya products.manage.</Text>}
    {!!message && !canManage && <Text style={[s.message, !darkMode && s.messageLight]}>{message}</Text>}
      </>
    )}
    {stockTab === "products" && (
      <>
    <View style={s.row}><Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Katalogi ya bidhaa ({items.filter(p => p.active).length})</Text><Pressable onPress={load}><Text style={[s.refresh, !darkMode && { color: "#087A5A" }]}>Refresh</Text></Pressable></View>
    {busy && <ActivityIndicator color="#43C99A"/>}
    {items.map(p => <View key={p.id} style={{ marginTop: 9 }}>
      <View style={[s.item, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC", marginTop: 0 }]}>
        <View style={s.itemPhoto}>
          {p.imageUrl ? <Image source={{ uri: p.imageUrl }} style={s.itemPhotoImage} resizeMode="cover"/> : <Text style={s.itemPhotoPlaceholder}>▣</Text>}
        </View>
        <View style={s.itemDetails}>
          <Text style={[s.name, !darkMode && { color: "#142D42" }]}>{p.name} {!p.active ? "(Imefichwa)" : ""}</Text>
          <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{p.sku ? `SKU: ${p.sku} · ` : ""}{p.unit} · Stock {p.stockQuantity}</Text>
          <Text style={[s.price, !darkMode && { color: "#8A6512" }]}>{canViewCost ? `Gharama ${formatTZS(p.costPrice)} · ` : ""}Bei {formatTZS(p.sellingPrice)}</Text>
        </View>
        {canManage && <View style={s.actions}>
          {p.active ? <>
            <Pressable onPress={() => startEdit(p)} style={s.small}><Text style={s.buttonText}>Hariri</Text></Pressable>
            <Pressable onPress={() => archive(p)} style={s.small}><Text style={s.buttonText}>Ficha</Text></Pressable>
          </> : <Pressable onPress={() => restore(p)} style={s.small}><Text style={s.buttonText}>Rejesha</Text></Pressable>}
        </View>}
      </View>
      <ProductUnitOptionsPanel
        shopId={shopId}
        product={{ id: p.id, name: p.name, unit: p.unit }}
        canManage={canManage && p.active}
        darkMode={darkMode}
        language={language}
        onChanged={onProductsChanged}
      />
    </View>)}
    {!busy && items.length === 0 && <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Bado hakuna bidhaa. Ongeza bidhaa ya kwanza hapo juu.</Text>}
      </>
    )}
  </ScrollView>;
}

const s = StyleSheet.create({
  content: { paddingBottom: 28 },
  stockTabs: { flexDirection: "row", gap: 7, padding: 5, marginTop: 8, marginBottom: 9, borderRadius: 13, borderWidth: 1, borderColor: "#35546B", backgroundColor: "#0A2A66" },
  stockTab: { flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 9, paddingHorizontal: 5 },
  stockTabActive: { backgroundColor: "#F5B800", borderWidth: 1, borderColor: "#E0A700" },
  stockTabText: { color: "#D6E1EA", fontSize: 12, fontWeight: "900" },
  stockTabTextActive: { color: "#17233A" },
  stockMetrics: { flexDirection: "row", flexWrap: "wrap", gap: 9, marginBottom: 12 },
  stockMetric: { width: "48%", flexGrow: 1, minHeight: 90, backgroundColor: "#102438", borderColor: "#29475D", borderWidth: 1, borderRadius: 14, padding: 12, justifyContent: "space-between" },
  stockMetricLight: { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" },
  stockMetricLabel: { color: "#B8C7D5", fontSize: 9, fontWeight: "900", letterSpacing: 0.65 },
  stockMetricValue: { color: "#F4F7FA", fontSize: 17, fontWeight: "900", marginTop: 8 },
  stockSection: { backgroundColor: "#102438", borderColor: "#29475D", borderWidth: 1, borderRadius: 16, padding: 13, marginBottom: 12 },
  reorderItem: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#132B40", borderColor: "#35546B", borderWidth: 1, borderRadius: 11, padding: 11, marginTop: 8 },
  reorderItemLight: { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" },
  reorderBadge: { color: "#F2C879", backgroundColor: "#3A2F12", overflow: "hidden", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 6, fontSize: 10, fontWeight: "900" },
  reorderEmpty: { backgroundColor: "#173D36", borderColor: "#28634F", borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 8 },