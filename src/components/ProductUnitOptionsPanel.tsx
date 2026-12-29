import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import LocalizedPressable from "./LocalizedPressable";
import LocalizedTextInput from "./LocalizedTextInput";
import LocalizedText from "./LocalizedText";
import { formatTZS } from "../domain/money";
import { supabase } from "../lib/supabase";
import { saveProductUnitOption, type ProductUnitOption } from "../services/productUnits";

const Pressable = LocalizedPressable;
const TextInput = LocalizedTextInput;
const Text = LocalizedText;
const PRODUCT_UNIT_COLORS: Record<string, string> = {
  piece: "#333333", pc: "#333333", kipande: "#333333",
  crate: "#D94141", kreti: "#D94141",
  dozen: "#2878D0", dazeni: "#2878D0", doz: "#2878D0",
  pack: "#239653", pakiti: "#239653", pkt: "#239653",
  box: "#E58B21", sanduku: "#E58B21",
  carton: "#8755C5", katoni: "#8755C5", ctn: "#8755C5",
  pair: "#9A704D", jozi: "#9A704D",
  bale: "#168C8C", bala: "#168C8C",
  sack: "#C52A9D", gunia: "#C52A9D",
  bundle: "#344F91", fungu: "#344F91",
};
const productUnitColor = (name: string) => PRODUCT_UNIT_COLORS[name.trim().toLowerCase()] ?? "#344F91";

type Props = {
  shopId: string | null;
  product: { id: string; name: string; unit: string };
  canManage: boolean;
  darkMode: boolean;
  language: "sw" | "en";
  onChanged: () => void;
};

export default function ProductUnitOptionsPanel({ shopId, product, canManage, darkMode, language, onChanged }: Props) {
  const [options, setOptions] = useState<ProductUnitOption[]>([]);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [unitName, setUnitName] = useState("");
  const [factor, setFactor] = useState("");
  const [price, setPrice] = useState("");
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const sw = language === "sw";
  const t = (swText: string, enText: string) => sw ? swText : enText;
  const colors = darkMode
    ? { panel: "#0B1B2A", border: "#35546B", text: "#F4F7FA", muted: "#B8C7D5", input: "#081522" }
    : { panel: "#F8FAFC", border: "#DCE5EC", text: "#142D42", muted: "#526477", input: "#FFFFFF" };

  async function load() {
    if (!supabase || !shopId) { setOptions([]); return; }
    const { data, error } = await supabase
      .from("product_unit_options")
      .select("id,product_id,unit_name,conversion_factor,selling_price,active")
      .eq("shop_id", shopId)
      .eq("product_id", product.id)
      .order("created_at", { ascending: true });
    if (error) { setMessage(t("Vipimo vya ziada havikupakiwa.", "Additional units could not be loaded.")); return; }
    setOptions((data ?? []).map((row: any) => ({
      id: row.id,
      productId: row.product_id,
      unitName: row.unit_name,
      conversionFactor: Number(row.conversion_factor),
      sellingPrice: Number(row.selling_price),
      active: Boolean(row.active),
    })));
  }

  useEffect(() => { void load(); }, [shopId, product.id]);

  function resetForm() {
    setEditingId(null);
    setUnitName("");
    setFactor("");
    setPrice("");
    setActive(true);
  }

  function edit(option: ProductUnitOption) {
    setEditingId(option.id);
    setUnitName(option.unitName);
    setFactor(String(option.conversionFactor));
    setPrice(String(option.sellingPrice));
    setActive(option.active);
    setOpen(true);
    setMessage("");
  }

  async function save() {
    if (!shopId) return;
    const conversion = Number(factor);
    const sellingPrice = Number(price);
    if (!unitName.trim() || !Number.isFinite(conversion) || conversion < 1 ||
        !Number.isFinite(sellingPrice) || sellingPrice < 0) {
      setMessage(t("Jaza jina, idadi ya vipimo vya msingi na bei sahihi.", "Enter the unit name, base-unit conversion and a valid selling price."));
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await saveProductUnitOption({
        shopId,
        productId: product.id,
        unitName,
        conversionFactor: conversion,
        sellingPrice,
        unitOptionId: editingId,
        active,
      });
      await load();
      resetForm();
      setOpen(false);
      setMessage(t("Kipimo kimehifadhiwa.", "Selling unit saved."));
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("Kipimo hakikuhifadhiwa.", "Unit could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(option: ProductUnitOption) {
    if (!shopId) return;
    setBusy(true);
    setMessage("");
    try {
      await saveProductUnitOption({
        shopId,
        productId: product.id,
        unitName: option.unitName,
        conversionFactor: option.conversionFactor,
        sellingPrice: option.sellingPrice,
        unitOptionId: option.id,
        active: !option.active,
      });
      await load();
      setMessage(option.active ? t("Kipimo kimefichwa kwenye POS.", "Unit hidden from POS.") : t("Kipimo kimewezeshwa.", "Unit enabled."));
      onChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("Mabadiliko hayakuhifadhiwa.", "Change could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[s.wrap, { backgroundColor: colors.panel, borderColor: colors.border }]}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { color: colors.text }]}>{t("Vipimo vya ziada", "Additional selling units")}</Text>
          <Text style={[s.hint, { color: colors.muted }]}>{t("Stock huhifadhiwa kwa ", "Stock is stored in ")}{product.unit}{t("; kifungashio hubadilishwa kiotomatiki.", "; package quantities convert automatically.")}</Text>
        </View>
        {canManage && (
          <Pressable disabled={busy} onPress={() => { resetForm(); setOpen(value => !value); setMessage(""); }} style={s.add}>
            <Text style={s.addText}>{open ? t("Funga", "Close") : t("＋ Kipimo", "＋ Add unit")}</Text>
          </Pressable>
        )}
      </View>

      {options.map(option => (
        <View key={option.id} style={[s.optionRow,{borderLeftWidth:3,borderLeftColor:productUnitColor(option.unitName),paddingLeft:8}]}>
          <View style={{ flex: 1 }}>
            <Text style={[s.optionName, { color: productUnitColor(option.unitName) }]}>{option.unitName} {!option.active ? t("(Kimefichwa)", "(Hidden)") : ""}</Text>
            <Text style={[s.hint, { color: colors.muted }]}>1 {option.unitName} = {option.conversionFactor} {product.unit} · {formatTZS(option.sellingPrice)}</Text>
          </View>
          {canManage && (
            <View style={s.actions}>
              <Pressable disabled={busy} onPress={() => edit(option)} style={s.action}><Text style={s.actionText}>{t("Hariri", "Edit")}</Text></Pressable>
              <Pressable disabled={busy} onPress={() => void toggle(option)} style={[s.action, !option.active && s.enable]}><Text style={s.actionText}>{option.active ? t("Ficha", "Hide") : t("Washa", "Enable")}</Text></Pressable>
            </View>
          )}
        </View>
      ))}

      {open && canManage && (
        <View style={[s.form, { borderColor: colors.border }]}>
          <Text style={[s.label, { color: colors.muted }]}>{t("Jina la kifungashio", "Package unit name")}</Text>
          <TextInput value={unitName} onChangeText={setUnitName} placeholder={t("Mfano: kreti au boksi", "Example: crate or box")} placeholderTextColor={colors.muted} style={[s.input, { backgroundColor: colors.input, color: colors.text, borderColor: colors.border }]} />
          <Text style={[s.label, { color: colors.muted }]}>{t("Idadi ya vipimo vya msingi ndani ya kifungashio 1", "Base units in one package")}</Text>
          <TextInput value={factor} onChangeText={setFactor} keyboardType="decimal-pad" placeholder="24" placeholderTextColor={colors.muted} style={[s.input, { backgroundColor: colors.input, color: colors.text, borderColor: colors.border }]} />
          <Text style={[s.label, { color: colors.muted }]}>{t("Bei ya kuuza kifungashio (TZS)", "Package selling price (TZS)")}</Text>
          <TextInput value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="20000" placeholderTextColor={colors.muted} style={[s.input, { backgroundColor: colors.input, color: colors.text, borderColor: colors.border }]} />
          <Pressable disabled={busy} onPress={() => void save()} style={[s.save, busy && { opacity: 0.6 }]}>
            <Text style={s.saveText}>{busy ? t("Inahifadhi...", "Saving...") : t("Hifadhi kipimo", "Save unit")}</Text>
          </Pressable>
          <Pressable disabled={busy} onPress={() => { resetForm(); setOpen(false); }} style={s.cancel}><Text style={[s.cancelText, { color: colors.muted }]}>{t("Ghairi", "Cancel")}</Text></Pressable>
        </View>
      )}
      {!!message && <Text style={[s.message, { color: colors.muted }]}>{message}</Text>}
      {busy && <ActivityIndicator color="#43C99A" />}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 9, gap: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 11, fontWeight: "900" },
  hint: { fontSize: 10, lineHeight: 15, marginTop: 3 },
  add: { backgroundColor: "#173D36", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  addText: { color: "#F2D99F", fontSize: 10, fontWeight: "900" },
  optionRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: "#35546B" },
  optionName: { fontSize: 11, fontWeight: "900" },
  actions: { flexDirection: "row", gap: 5 },
  action: { backgroundColor: "#173247", borderRadius: 7, paddingHorizontal: 8, paddingVertical: 7 },
  enable: { backgroundColor: "#17634D" },
  actionText: { color: "#FFFFFF", fontSize: 9, fontWeight: "800" },
  form: { borderTopWidth: 1, paddingTop: 8, gap: 6 },
  label: { fontSize: 10, fontWeight: "800", marginTop: 5 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, fontSize: 12 },
  save: { backgroundColor: "#16785C", padding: 11, borderRadius: 9, alignItems: "center", marginTop: 7 },
  saveText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  cancel: { alignItems: "center", padding: 6 },
  cancelText: { fontSize: 10, fontWeight: "800" },
  message: { fontSize: 10, lineHeight: 15, marginTop: 3 },
});
