import React, { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable as NativePressable, ScrollView, StyleSheet, TextInput as NativeTextInput, View } from "react-native";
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

type Props = { shopId: string | null; onProductsChanged: () => void; darkMode?: boolean };
type SelectedImage = { uri: string; mimeType?: string | null };

export default function ProductManagement({ shopId, onProductsChanged, darkMode = true }: Props) {
  const [items, setItems] = useState<Product[]>([]);
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [unit, setUnit] = useState("piece");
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
  const [bulkUnit, setBulkUnit] = useState("");
  const [bulkFactor, setBulkFactor] = useState("");
  const [bulkCost, setBulkCost] = useState("");
  const [bulkPrice, setBulkPrice] = useState("");
  const [unitRows, setUnitRows] = useState<Record<string, any[]>>({});

  async function load() {
    if (!supabase || !shopId) return;
    setBusy(true);
    const [{ data, error }, ownerResult, permissionResult, costPermissionResult, profitPermissionResult, unitsResult] = await Promise.all([
      supabase.rpc("get_shop_products", { p_shop_id: shopId }),
      supabase.rpc("has_shop_role", { p_shop_id: shopId, p_roles: ["owner"] }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "products.manage" }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "costs.view" }),
      supabase.rpc("has_shop_permission", { p_shop_id: shopId, p_permission: "reports.profit" }),
      supabase.from("product_units").select("id,product_id,unit_name,conversion_factor,purchase_price,selling_price,is_base,active").eq("shop_id", shopId).eq("active", true),
    ]);
    const isOwner = !ownerResult.error && ownerResult.data === true;
    setCanManage(isOwner || (!permissionResult.error && permissionResult.data === true));
    setCanViewCost(isOwner || (!costPermissionResult.error && costPermissionResult.data === true) || (!profitPermissionResult.error && profitPermissionResult.data === true));
    setBusy(false);
    if (error) { setMessage("Bidhaa hazijapakiwa. Tafadhali jaribu tena."); return; }
    if (!unitsResult.error) {
      const grouped: Record<string, any[]> = {};
      for (const row of unitsResult.data ?? []) (grouped[row.product_id] ??= []).push(row);
      setUnitRows(grouped);
    }
    setItems((data ?? []).map((p: any) => ({
      id: p.id, name: p.name, sku: p.sku ?? "", unit: p.unit,
      imageUrl: p.image_url ?? null,
      costPrice: Number(p.cost_price ?? 0), sellingPrice: Number(p.selling_price),
      stockQuantity: Number(p.stock_quantity), reorderLevel: Number(p.reorder_level), active: p.active
    })));
  }

  useEffect(() => { void load(); }, [shopId]);

  function reset() {
    setName(""); setSku(""); setUnit("piece"); setCost(""); setPrice(""); setReorder("0");
    setBulkUnit(""); setBulkFactor(""); setBulkCost(""); setBulkPrice("");
    setEditing(null); setImageUrl(null); setSelectedImage(null);
  }

  function startEdit(p: Product) {
    setEditing(p.id); setName(p.name); setSku(p.sku); setUnit(p.unit);
    setCost(String(p.costPrice)); setPrice(String(p.sellingPrice)); setReorder(String(p.reorderLevel));
    const extraUnit = (unitRows[p.id] ?? []).find((row: any) => !row.is_base);
    setBulkUnit(extraUnit?.unit_name ?? ""); setBulkFactor(extraUnit ? String(extraUnit.conversion_factor) : "");
    setBulkCost(extraUnit ? String(extraUnit.purchase_price) : ""); setBulkPrice(extraUnit ? String(extraUnit.selling_price) : "");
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
    const priceValue = Number(price), reorderValue = Number(reorder);
    const hasBulk = !!bulkUnit.trim() || !!bulkFactor.trim() || !!bulkCost.trim() || !!bulkPrice.trim();
    const factorValue = Number(bulkFactor), bulkCostValue = Number(bulkCost), bulkPriceValue = Number(bulkPrice);
    const baseCostValue = hasBulk && Number.isFinite(factorValue) && factorValue > 0 && Number.isFinite(bulkCostValue) ? bulkCostValue / factorValue : Number(cost);
    if (name.trim().length < 2 || (canViewCost && (!Number.isFinite(baseCostValue) || baseCostValue < 0)) || !Number.isFinite(priceValue) || priceValue < 0 ||
        !Number.isFinite(reorderValue) || reorderValue < 0 || !unit.trim() ||
        (hasBulk && (!bulkUnit.trim() || bulkUnit.trim().toLowerCase() === unit.trim().toLowerCase() || !Number.isFinite(factorValue) || factorValue <= 1 ||
          (canViewCost && (!Number.isFinite(bulkCostValue) || bulkCostValue < 0)) || !Number.isFinite(bulkPriceValue) || bulkPriceValue < 0))) {
      setMessage("Hakikisha kipimo cha msingi na cha boksi/kreti, idadi ya vipande, gharama na bei vimejazwa kwa usahihi."); return;
    }
    setBusy(true); setMessage("");
    const payload: Record<string, unknown> = { name: name.trim(), sku: sku.trim() || null, unit: unit.trim(),
      selling_price: priceValue, reorder_level: reorderValue };
    if (canViewCost) payload.cost_price = baseCostValue;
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
    const existingUnits = unitRows[productId] ?? [];
    const baseRow = existingUnits.find((row: any) => row.is_base);
    const basePayload: Record<string, unknown> = { unit_name: unit.trim(), conversion_factor: 1, selling_price: priceValue, is_base: true, active: true };
    if (canViewCost) basePayload.purchase_price = baseCostValue;
    const baseWrite = baseRow
      ? await supabase.from("product_units").update(basePayload).eq("id", baseRow.id).eq("shop_id", shopId)
      : await supabase.from("product_units").insert({ ...basePayload, shop_id: shopId, product_id: productId });
    if (baseWrite.error) { setBusy(false); setMessage("Bidhaa imehifadhiwa lakini kipimo cha msingi hakijahifadhiwa. Hakikisha migration ya vipimo imepitishwa."); return; }
    const extraRow = existingUnits.find((row: any) => !row.is_base);
    if (hasBulk) {
      const bulkPayload: Record<string, unknown> = { unit_name: bulkUnit.trim(), conversion_factor: factorValue, selling_price: bulkPriceValue, is_base: false, active: true };
      if (canViewCost) bulkPayload.purchase_price = bulkCostValue;
      const bulkWrite = extraRow
        ? await supabase.from("product_units").update(bulkPayload).eq("id", extraRow.id).eq("shop_id", shopId)
        : await supabase.from("product_units").insert({ ...bulkPayload, shop_id: shopId, product_id: productId });
      if (bulkWrite.error) { setBusy(false); setMessage("Bidhaa imehifadhiwa lakini bei ya kreti/boksi haijahifadhiwa. Hakiki kipimo kisha jaribu tena."); return; }
    } else if (extraRow) {
      const { error: deactivateError } = await supabase.from("product_units").update({ active: false }).eq("id", extraRow.id).eq("shop_id", shopId);
      if (deactivateError) { setBusy(false); setMessage("Kipimo cha zamani hakikuweza kuzimwa. Hakiki bidhaa kisha jaribu tena."); return; }
    }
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
    setBusy(false);
    setMessage(editing ? "Bidhaa na picha yake zimesasishwa." : "Bidhaa mpya imeongezwa. Stock inaanza sifuri.");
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

  return <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: darkMode ? "#081522" : "#F8FAFC" }} contentContainerStyle={s.content}>
    <View style={s.intro}>
      <View style={s.introCopy}>
        <Text style={[s.eyebrow, !darkMode && { color: "#087A5A" }]}>GUNX CATALOGUE</Text>
        <Text style={[s.title, !darkMode && { color: "#142D42" }]}>Usimamizi wa bidhaa</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Jenga katalogi safi yenye picha, bei na taarifa sahihi za kila bidhaa.</Text>
      </View>
      <View style={s.countBadge}><Text style={s.countValue}>{items.filter(p => p.active).length}</Text><Text style={s.countLabel}>ACTIVE</Text></View>
    </View>
    {canManage ? <View style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <View style={s.sectionTop}>
        <View style={s.sectionMarker} />
        <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{editing ? "Hariri bidhaa" : "Ongeza bidhaa mpya"}</Text>
      </View>
      <Text style={[s.label, !darkMode && { color: "#526477" }]}>PICHA YA BIDHAA</Text>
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
      <Text style={[s.label, !darkMode && { color: "#526477" }]}>TAARIFA ZA BIDHAA</Text>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Jina la bidhaa</Text><TextInput value={name} onChangeText={setName} placeholder="Jina la bidhaa" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>SKU / Barcode (hiari)</Text><TextInput value={sku} onChangeText={setSku} placeholder="SKU / Barcode (hiari)" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Kipimo (mf. piece, kg, lita)</Text><TextInput value={unit} onChangeText={setUnit} placeholder="Unit (mf. piece, kg, lita)" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      <View style={[s.initialStockNote, darkMode && s.initialStockNoteDark]}><Text style={[s.initialStockLabel, darkMode && { color: "#DCE8F5" }]}>VIPIMO VYA ZIADA (HIARI)</Text><Text style={[s.initialStockHint, darkMode && { color: "#B8C7D5" }]}>Mfano: kreti ina chupa 24, au boksi lina vipande 12.</Text></View>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Jina la kipimo kikubwa (mf. kreti / boksi)</Text><TextInput value={bulkUnit} onChangeText={setBulkUnit} placeholder="Kreti / Boksi" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Vipande ndani ya kipimo kikubwa</Text><TextInput value={bulkFactor} onChangeText={setBulkFactor} placeholder="Mf. 24" keyboardType="decimal-pad" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      {canViewCost && <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Bei ya kununua kreti/boksi (TZS)</Text><TextInput value={bulkCost} onChangeText={setBulkCost} placeholder="Mf. 14000" keyboardType="decimal-pad" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>}
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Bei ya kuuza kreti/boksi (TZS)</Text><TextInput value={bulkPrice} onChangeText={setBulkPrice} placeholder="Mf. 16000" keyboardType="decimal-pad" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      {(!!bulkUnit.trim() || !!bulkFactor.trim() || !!bulkCost.trim() || !!bulkPrice.trim()) && Number(bulkFactor) > 0 && Number.isFinite(Number(bulkCost)) && <Text style={[s.initialStockHint, darkMode && { color: "#B8C7D5" }]}>Gharama kwa {unit || "kipande"}: {formatTZS(Number(bulkCost) / Number(bulkFactor))}</Text>}
      <View style={[s.initialStockNote, darkMode && s.initialStockNoteDark]}><Text style={[s.initialStockLabel, darkMode && { color: "#DCE8F5" }]}>Stock ya kuanzia</Text><Text style={[s.initialStockValue, darkMode && { color: "#86EFAC" }]}>0</Text><Text style={[s.initialStockHint, darkMode && { color: "#B8C7D5" }]}>Stock huongezwa kupitia Pokea stock.</Text></View>
      {canViewCost && <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Bei ya kununua (TZS)</Text><TextInput value={cost} onChangeText={setCost} placeholder="Gharama ya kipande kimoja (TZS)" keyboardType="decimal-pad" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>}
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Bei ya kuuza (TZS)</Text><TextInput value={price} onChangeText={setPrice} placeholder="Bei ya kipande kimoja (TZS)" keyboardType="decimal-pad" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      <View style={s.fieldGroup}><Text style={[s.fieldLabel, darkMode && s.fieldLabelDark]}>Tahadhari ya stock</Text><TextInput value={reorder} onChangeText={setReorder} placeholder="Tahadhari ya stock" keyboardType="decimal-pad" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/></View>
      <Pressable disabled={busy} onPress={save} style={[s.button, busy && { opacity: 0.6 }]}><Text style={s.buttonText}>{busy ? "Inahifadhi..." : editing ? "Hifadhi mabadiliko" : "＋  Ongeza bidhaa"}</Text></Pressable>
      {editing && <Pressable disabled={busy} onPress={reset} style={s.secondary}><Text style={s.secondaryText}>Ghairi uhariri</Text></Pressable>}
      {!!message && <Text style={[s.message, !darkMode && s.messageLight]}>{message}</Text>}
    </View> : <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Kubadilisha katalogi, picha, kuficha au kurejesha bidhaa kunaruhusiwa kwa Owner na Manager mwenye ruhusa ya products.manage.</Text>}
    {!!message && !canManage && <Text style={[s.message, !darkMode && s.messageLight]}>{message}</Text>}
    <View style={s.row}><Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Katalogi ya bidhaa ({items.filter(p => p.active).length})</Text><Pressable onPress={load}><Text style={[s.refresh, !darkMode && { color: "#087A5A" }]}>Refresh</Text></Pressable></View>
    {busy && <ActivityIndicator color="#43C99A"/>}
    {items.map(p => <View key={p.id} style={[s.item, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <View style={s.itemPhoto}>
        {p.imageUrl ? <Image source={{ uri: p.imageUrl }} style={s.itemPhotoImage} resizeMode="cover"/> : <Text style={s.itemPhotoPlaceholder}>▣</Text>}
      </View>
      <View style={s.itemDetails}>
        <Text style={[s.name, !darkMode && { color: "#142D42" }]}>{p.name} {!p.active ? "(Imefichwa)" : ""}</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{p.sku || "Hakuna SKU"} · {p.unit} · Stock {p.stockQuantity}</Text>
        <Text style={[s.price, !darkMode && { color: "#8A6512" }]}>{canViewCost ? `Gharama ${formatTZS(p.costPrice)} · ` : ""}Bei {formatTZS(p.sellingPrice)}</Text>
      </View>
      {canManage && <View style={s.actions}>
        {p.active ? <>
          <Pressable onPress={() => startEdit(p)} style={s.small}><Text style={s.buttonText}>Hariri</Text></Pressable>
          <Pressable onPress={() => archive(p)} style={s.small}><Text style={s.buttonText}>Ficha</Text></Pressable>
        </> : <Pressable onPress={() => restore(p)} style={s.small}><Text style={s.buttonText}>Rejesha</Text></Pressable>}
      </View>}
    </View>)}
    {!busy && items.length === 0 && <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Bado hakuna bidhaa. Ongeza bidhaa ya kwanza hapo juu.</Text>}
  </ScrollView>;
}

const s = StyleSheet.create({
  content: { paddingBottom: 28 },
  intro: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 },
  introCopy: { flex: 1 },
  eyebrow: { color: "#75E0B8", fontSize: 10, fontWeight: "900", letterSpacing: 1.8, marginBottom: 5 },
  title: { color: "#F4F7FA", fontSize: 25, fontWeight: "900", letterSpacing: -0.5 },
  copy: { color: "#B8C7D5", fontSize: 12, lineHeight: 19, marginTop: 5 },
  countBadge: { minWidth: 62, minHeight: 62, borderRadius: 17, backgroundColor: "#173D36", borderWidth: 1, borderColor: "#D7B56D", alignItems: "center", justifyContent: "center", padding: 7 },
  countValue: { color: "#F2D99F", fontSize: 22, fontWeight: "900" },
  countLabel: { color: "#75E0B8", fontSize: 8, fontWeight: "900", letterSpacing: 1 },
  panel: { backgroundColor: "#102438", borderColor: "#29475D", borderWidth: 1, borderRadius: 17, padding: 17, marginTop: 10 },
  sectionTop: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 14 },
  sectionMarker: { width: 4, height: 21, borderRadius: 4, backgroundColor: "#D7B56D" },
  heading: { color: "#FFF", fontSize: 16, fontWeight: "900" },
  label: { color: "#CBD5E1", fontSize: 10, fontWeight: "900", letterSpacing: 1.1, marginTop: 12, marginBottom: 8 },
  photoEditor: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: "#DCE5EC", marginBottom: 10 },
  photoEditorDark: { backgroundColor: "#13283B", borderColor: "#35546B" },
  photoPreview: { width: 92, height: 92, flexShrink: 0, borderRadius: 12, overflow: "hidden", backgroundColor: "#EEF2F7", borderWidth: 1, borderColor: "#D6DEE8" },
  photoPreviewDark: { backgroundColor: "#1D354A", borderColor: "#456178" },
  photoImage: { width: "100%", height: "100%" },
  photoEmpty: { flex: 1, alignItems: "center", justifyContent: "center" },
  photoGlyph: { color: "#64748B", fontSize: 30, fontWeight: "900" },
  photoEmptyText: { color: "#64748B", fontSize: 8, fontWeight: "900", letterSpacing: 1.1, marginTop: 3 },
  photoActions: { flex: 1, minWidth: 0, gap: 8 },
  photoActionRow: { flexDirection: "row", alignItems: "stretch", gap: 8 },
  photoButton: { flex: 1, minWidth: 0, minHeight: 42, backgroundColor: "#16785C", borderRadius: 9, paddingHorizontal: 7, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  photoButtonSecondary: { flex: 1, minWidth: 0, minHeight: 42, backgroundColor: "#EAF7F1", borderWidth: 1, borderColor: "#B7E4CE", borderRadius: 9, paddingHorizontal: 7, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  photoButtonSecondaryDark: { backgroundColor: "#1B3D3A", borderColor: "#397B65" },
  photoButtonIcon: { color: "#F2D99F", fontSize: 14, fontWeight: "900" },
  photoButtonText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900", flexShrink: 1 },
  photoHint: { color: "#64748B", fontSize: 9, lineHeight: 13, fontWeight: "600" },
  fieldGroup: { marginTop: 10, gap: 5 },
  initialStockNote: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 12, padding: 11, borderRadius: 10, backgroundColor: "#F0FDF4", borderWidth: 1, borderColor: "#BBF7D0" },
  initialStockNoteDark: { backgroundColor: "#173D36", borderColor: "#28634F" },
  initialStockLabel: { color: "#166534", fontSize: 11, fontWeight: "800" },
  initialStockValue: { color: "#166534", fontSize: 14, fontWeight: "900" },
  initialStockHint: { color: "#475569", fontSize: 10, fontWeight: "600" },
  fieldLabel: { color: "#475569", fontSize: 11, fontWeight: "800", letterSpacing: 0.1 },
  fieldLabelDark: { color: "#DCE8F5" },
  input: { backgroundColor: "#0B1B2A", borderColor: "#35546B", borderWidth: 1, borderRadius: 10, color: "#F4F7FA", paddingHorizontal: 13, paddingVertical: 12, marginTop: 0, fontSize: 13 },
  inputLight: { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" },
  button: { backgroundColor: "#16785C", padding: 15, borderRadius: 13, alignItems: "center", marginTop: 13, borderWidth: 1, borderColor: "#43C99A" },
  secondary: { backgroundColor: "#173247", padding: 12, borderRadius: 11, alignItems: "center", marginTop: 8 },
  buttonText: { color: "#F5FFFA", fontWeight: "900", fontSize: 11 },
  secondaryText: { color: "#F4F7FA", fontWeight: "800", fontSize: 11 },
  message: { color: "#86EFAC", fontSize: 11, fontWeight: "700", marginTop: 10, lineHeight: 18 },
  messageLight: { color: "#166534" },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 19, marginBottom: 3 },
  refresh: { color: "#86EFAC", fontWeight: "900", fontSize: 11 },
  item: { backgroundColor: "#102438", borderColor: "#29475D", borderWidth: 1, borderRadius: 15, padding: 11, marginTop: 9, flexDirection: "row", alignItems: "center", gap: 10 },
  itemPhoto: { width: 60, height: 60, borderRadius: 11, overflow: "hidden", backgroundColor: "#173247", borderWidth: 1, borderColor: "#29475D", alignItems: "center", justifyContent: "center" },
  itemPhotoImage: { width: "100%", height: "100%" },
  itemPhotoPlaceholder: { color: "#D7B56D", fontSize: 24 },
  itemDetails: { flex: 1, minWidth: 0 },
  name: { color: "#F4F7FA", fontWeight: "900", fontSize: 13 },
  price: { color: "#D7B56D", fontSize: 10, marginTop: 5, fontWeight: "800" },
  actions: { gap: 6 },
  small: { backgroundColor: "#173D36", paddingHorizontal: 11, paddingVertical: 9, borderRadius: 9, borderWidth: 1, borderColor: "#28634F" },
});
