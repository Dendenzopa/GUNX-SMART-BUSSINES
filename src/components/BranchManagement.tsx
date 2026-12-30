import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { supabase } from "../lib/supabase";

type Branch = { id: string; name: string; is_primary?: boolean };
type Props = { shopId: string | null; branches: Branch[]; darkMode?: boolean; onChanged: () => void };

export default function BranchManagement({ shopId, branches, darkMode = true, onChanged }: Props) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const palette = useMemo(() => ({
    card: darkMode ? "#102438" : "#FFFFFF",
    input: darkMode ? "#061127" : "#FFFFFF",
    border: darkMode ? "#29466F" : "#DCE5EC",
    text: darkMode ? "#F4F7FA" : "#142D42",
    muted: darkMode ? "#B8C7D5" : "#526477",
  }), [darkMode]);

  async function createStore() {
    if (!supabase || !shopId || busy) return;
    const cleanName = name.trim();
    if (cleanName.length < 2) { setNotice("Weka jina la duka lenye angalau herufi mbili."); return; }
    setBusy(true); setNotice("");
    const base = cleanName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20) || "SHOP";
    const code = (base + "-" + Date.now().toString(36).toUpperCase()).slice(0, 32);
    const { error } = await supabase.from("branches").insert({
      shop_id: shopId,
      name: cleanName,
      code,
      address: address.trim() || null,
      is_primary: false,
      active: true,
    });
    setBusy(false);
    if (error) { setNotice("Duka halijasajiliwa: " + error.message); return; }
    setName(""); setAddress(""); setNotice("Duka limesajiliwa. Sasa linaweza kuchaguliwa kwenye POS na Stock.");
    onChanged();
  }

  async function setActive(branch: Branch, active: boolean) {
    if (!supabase || !shopId || busy || branch.is_primary) return;
    setBusy(true); setNotice("");
    const { error } = await supabase.from("branches").update({ active }).eq("shop_id", shopId).eq("id", branch.id);
    setBusy(false);
    if (error) { setNotice("Hali ya duka haikubadilishwa: " + error.message); return; }
    setNotice(active ? "Duka limewashwa." : "Duka limesimamishwa.");
    onChanged();
  }

  return <View style={[s.panel, { backgroundColor: palette.card, borderColor: palette.border }]}>
    <Text style={[s.eyebrow, { color: "#F5C542" }]}>BUSINESS LOCATIONS</Text>
    <Text style={[s.title, { color: palette.text }]}>Maduka na maeneo</Text>
    <View style={s.stats}>
      <View style={[s.stat, { borderColor: palette.border }]}><Text style={[s.statValue, { color: palette.text }]}>{branches.filter(b => b.is_primary).length}</Text><Text style={[s.statLabel, { color: palette.muted }]}>Makao makuu</Text></View>
      <View style={[s.stat, { borderColor: palette.border }]}><Text style={[s.statValue, { color: palette.text }]}>{branches.filter(b => !b.is_primary).length}</Text><Text style={[s.statLabel, { color: palette.muted }]}>Maduka mengine</Text></View>
      <View style={[s.stat, { borderColor: palette.border }]}><Text style={[s.statValue, { color: palette.text }]}>{branches.length}</Text><Text style={[s.statLabel, { color: palette.muted }]}>Maeneo yote</Text></View>
    </View>
    <Text style={[s.section, { color: palette.text }]}>＋ Sajili duka jipya</Text>
    <TextInput value={name} onChangeText={setName} placeholder="Jina la duka" placeholderTextColor={palette.muted} style={[s.input, { color: palette.text, backgroundColor: palette.input, borderColor: palette.border }]} />
    <TextInput value={address} onChangeText={setAddress} placeholder="Anwani / eneo (si lazima)" placeholderTextColor={palette.muted} style={[s.input, { color: palette.text, backgroundColor: palette.input, borderColor: palette.border }]} />
    <Pressable disabled={busy} onPress={() => void createStore()} style={[s.action, busy && { opacity: 0.55 }]}><Text style={s.actionText}>{busy ? "Inasajili..." : "Sajili duka"}</Text></Pressable>
    <Text style={[s.section, { color: palette.text }]}>Maeneo yaliyosajiliwa</Text>
    {branches.map(branch => <View key={branch.id} style={[s.branch, { borderColor: palette.border }]}>
      <View style={{ flex: 1 }}><Text style={[s.branchName, { color: palette.text }]}>{branch.name}{branch.is_primary ? " · Makao makuu" : ""}</Text><Text style={[s.statLabel, { color: palette.muted }]}>{branch.is_primary ? "Tawi kuu la akaunti" : "Duka / tawi"}</Text></View>
      {!branch.is_primary && <Pressable disabled={busy} onPress={() => void setActive(branch, true)} style={[s.small, { borderColor: "#0B9872" }]}><Text style={s.smallText}>Washa</Text></Pressable>}
    </View>)}
    {!!notice && <Text accessibilityLiveRegion="polite" style={[s.notice, { color: palette.text }]}>{notice}</Text>}
    <Text style={[s.hint, { color: palette.muted }]}>Stoo Kuu ni sehemu tofauti ya kupokea mzigo. Hamisha stock kutoka Stoo Kuu kwenda duka baada ya kusajili duka.</Text>
  </View>;
}

const s = StyleSheet.create({
  panel: { marginTop: 14, padding: 15, borderRadius: 18, borderWidth: 1 },
  eyebrow: { fontSize: 10, fontWeight: "900", letterSpacing: 1.3 },
  title: { fontSize: 20, fontWeight: "900", marginTop: 4 },
  stats: { flexDirection: "row", gap: 7, marginTop: 12 },
  stat: { flex: 1, minWidth: 0, padding: 9, borderWidth: 1, borderRadius: 10 },
  statValue: { fontSize: 20, fontWeight: "900" },
  statLabel: { fontSize: 11, fontWeight: "700", marginTop: 3 },
  section: { fontSize: 14, fontWeight: "900", marginTop: 14, marginBottom: 7 },
  input: { borderWidth: 1, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 11, marginTop: 7, fontSize: 14 },
  action: { marginTop: 9, backgroundColor: "#0B9872", padding: 12, borderRadius: 10, alignItems: "center" },
  actionText: { color: "#FFFFFF", fontWeight: "900", fontSize: 14 },
  branch: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, borderBottomWidth: 1 },
  branchName: { fontSize: 14, fontWeight: "900" },
  small: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  smallText: { color: "#0B9872", fontSize: 11, fontWeight: "900" },
  notice: { fontSize: 12, fontWeight: "800", marginTop: 10 },
  hint: { fontSize: 12, lineHeight: 17, marginTop: 10 },
});
