import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable as NativePressable, ScrollView, Share, StyleSheet, TextInput as NativeTextInput, View } from "react-native";
import LocalizedPressable from "./LocalizedPressable";
const Pressable = LocalizedPressable;
import LocalizedTextInput from "./LocalizedTextInput";
const TextInput = LocalizedTextInput;
import LocalizedText from "./LocalizedText";
const Text = LocalizedText;
import { useShopContext } from "./AuthGate";
import { supabase } from "../lib/supabase";
import { useInterfaceLanguage } from "../services/interfaceLanguage";
import { translateText } from "./LocalizedText";

type Role = "manager" | "cashier" | "stockkeeper";
type Member = { user_id: string; role: string };
type Branch = { id: string; name: string; code: string; is_primary: boolean };
const permissionOptions = [
  { id: "products.read", label: "Kuona bidhaa", detail: "Kuona katalogi na bei za kuuza" },
  { id: "products.manage", label: "Kusimamia bidhaa", detail: "Kuongeza, kuhariri na kuficha bidhaa" },
  { id: "pos.use", label: "POS / Mauzo", detail: "Kufanya mauzo na checkout" },
  { id: "sales.view", label: "Historia ya mauzo", detail: "Kuona risiti na rekodi za mauzo" },
  { id: "payments.view", label: "Malipo", detail: "Kuona rekodi za malipo" },
  { id: "customers.read", label: "Kuona wateja", detail: "Kuona taarifa za wateja" },
  { id: "customers.manage", label: "Kusimamia wateja", detail: "Kuongeza na kuhariri taarifa za wateja" },
  { id: "debts.manage", label: "Madeni", detail: "Kuona madeni na kurekodi marejesho" },
  { id: "stock.manage", label: "Stock", detail: "Kupokea stock na kuona movement" },
  { id: "expenses.manage", label: "Gharama", detail: "Kuona na kurekodi gharama" },
  { id: "refunds.manage", label: "Refunds", detail: "Kurejesha bidhaa na fedha" },
  { id: "reports.view", label: "Ripoti", detail: "Kuona ripoti za biashara" },
  { id: "reports.profit", label: "Faida na gharama za bidhaa", detail: "Kuona gharama ya bidhaa na makadirio ya faida" },
  { id: "costs.view", label: "Bei za kununua", detail: "Kuona cost price ya bidhaa" },
  { id: "sync.manage", label: "Mauzo Yanayosubiri", detail: "Kusimamia mauzo yanayosubiri kuunganishwa" },
];
const pharmacyPermissionOptions = [
  { id: "pharmacy.catalogue.manage", label: "Pharmacy catalogue", detail: "Kusimamia generic/brand, strength, dosage form na units" },
  { id: "pharmacy.batch.receive", label: "Kupokea batches", detail: "Kurekodi batch/lot, expiry na opening stock" },
  { id: "pharmacy.stock.adjust", label: "Kurekebisha batch stock", detail: "Kurekodi damaged, missing au stock correction kwa audit" },
  { id: "pharmacy.expiry.view", label: "Expiry alerts", detail: "Kuona batches zilizo-expire na zinazokaribia ku-expire" },
  { id: "pharmacy.dispense", label: "Pharmacy dispensing", detail: "Kuuza dawa kwa FEFO kupitia checkout salama" },
];
const roles: { id: Role; label: string; detail: string }[] = [
  { id: "manager", label: "Meneja", detail: "Usimamizi wa shughuli za duka" },
  { id: "cashier", label: "Cashier", detail: "Mauzo na malipo" },
  { id: "stockkeeper", label: "Stock", detail: "Kupokea na kufuatilia stock ya bidhaa zilizopo" },
];

export default function StaffManagement({ darkMode = true }: { darkMode?: boolean }) {
  const { shopId } = useShopContext();
  const { language } = useInterfaceLanguage();
  const [members, setMembers] = useState<Member[]>([]);
  const [phone, setPhone] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [role, setRole] = useState<Role>("cashier");
  const [owner, setOwner] = useState(false);
  const [permissionTarget, setPermissionTarget] = useState<Member | null>(null);
  const [pharmacyPermissionTarget, setPharmacyPermissionTarget] = useState<Member | null>(null);
  const [branchTarget, setBranchTarget] = useState<Member | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [pharmacyPermissions, setPharmacyPermissions] = useState<string[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Inapakia wanachama wa duka...");

  const load = useCallback(async () => {
    if (!supabase || !shopId) { setLoading(false); setNotice("Duka halijaunganishwa."); return; }
    setLoading(true);
    const { data: auth } = await supabase.auth.getUser();
    const currentId = auth.user?.id;
    const { data, error } = await supabase.from("shop_members").select("user_id,role").eq("shop_id", shopId).order("role");
    if (error) { setNotice("Imeshindikana kupakia wafanyakazi. Tafadhali jaribu tena."); setLoading(false); return; }
    const rows = (data ?? []) as Member[];
    setMembers(rows);
    const isOwner = Boolean(rows.find(row => row.user_id === currentId && row.role === "owner"));
    setOwner(isOwner);
    const branchResult = await supabase.from("branches").select("id,name,code,is_primary").eq("shop_id",shopId).eq("active",true).order("is_primary",{ascending:false});
    if(!branchResult.error)setBranches((branchResult.data??[]) as Branch[]);
    setNotice(rows.length + " wanachama kwenye duka hili.");
    setLoading(false);
  }, [shopId]);

  useEffect(() => { void load(); }, [load]);

  function normalizeTanzaniaPhone(value: string) {
    const digits = value.replace(/\D/g, "");
    if (digits.startsWith("255") && digits.length === 12) return "+" + digits;
    if (digits.startsWith("0") && digits.length === 10) return "+255" + digits.slice(1);
    if (/^[67]\d{8}$/.test(digits)) return "+255" + digits;
    return null;
  }

  async function shareInvitation(link: string) {
    try {
      await Share.share({ message: translateText("Jiunge na biashara yangu kwenye GUNX SMART BUSINESS kupitia link hii: ", language) + link });
    } catch {
      setNotice("Link ya mwaliko imetengenezwa. Nakili link iliyoonyeshwa hapa chini na umtumie mfanyakazi.");
    }
  }

  async function addMember() {
    const target = normalizeTanzaniaPhone(phone);
    if (!target) { setNotice("Weka namba sahihi ya Tanzania, mfano 07XXXXXXXX au +2557XXXXXXXX."); return; }
    if (!supabase || !shopId || !owner) return;
    setBusy(true);
    const { data: token, error } = await supabase.rpc("create_shop_invitation", {
      p_shop_id: shopId, p_phone_e164: target, p_role: role
    });
    setBusy(false);
    if (error || !token) { setNotice("Mwaliko haukutengenezwa: " + (error?.message ?? "Jaribu tena.")); return; }
    // Share the canonical HTTPS invitation URL on every platform.
    // It opens the current production web app and keeps the invite token in the URL.
    const baseUrl = typeof window !== "undefined" ? window.location.origin : "https://gunx-smart-bussines-dendenzopa.vercel.app";
    const link = baseUrl + "/?invite=" + encodeURIComponent(String(token));
    setPhone("");
    setInviteLink(link);
    setNotice("Mwaliko umetengenezwa. Mfanyakazi atapokea maelekezo ya kujiunga.");
    await shareInvitation(link);
  }

  async function changeRole(member: Member, nextRole: Role) {
    if (!supabase || !shopId || !owner || member.role === "owner") return;
    setBusy(true);
    const { error } = await supabase.rpc("update_shop_member_role", { p_shop_id: shopId, p_user_id: member.user_id, p_role: nextRole });
    setBusy(false);
    setNotice(error ? "Jukumu halijabadilishwa. Tafadhali jaribu tena." : "Jukumu limebadilishwa.");
    await load();
  }

  async function openPermissions(member: Member) {
    if (!supabase || !shopId || !owner || member.role !== "manager") return;
    setBusy(true);
    const { data, error } = await supabase.rpc("get_shop_member_permissions", { p_shop_id: shopId, p_user_id: member.user_id });
    setBusy(false);
    if (error) { setNotice("Ruhusa hazijapakiwa. Tafadhali jaribu tena."); return; }
    setPermissionTarget(member);
    setPermissions(Array.isArray(data) ? data : []);
    setNotice("Badilisha ruhusa za meneja kisha uhifadhi. Ruhusa ambazo hazijachaguliwa zitafungwa.");
  }

  async function openBranchAssignments(member: Member) {
    if (!supabase || !shopId || !owner || member.role === "owner") return;
    setBusy(true);
    const { data, error } = await supabase.rpc("get_member_branch_assignments", { p_shop_id: shopId, p_user_id: member.user_id });
    setBusy(false);
    if (error) { setNotice("Matawi ya mfanyakazi hayajapakiwa. Tafadhali jaribu tena."); return; }
    setBranchTarget(member);
    setSelectedBranchIds(Array.isArray(data) ? data : []);
    setNotice("Chagua matawi ambayo mfanyakazi huyu anaruhusiwa kuyatumia.");
  }

  function toggleBranchAssignment(branchId: string) {
    setSelectedBranchIds(current => current.includes(branchId)
      ? current.filter(id => id !== branchId)
      : [...current, branchId]);
  }

  async function saveBranchAssignments() {
    if (!supabase || !shopId || !owner || !branchTarget) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_member_branch_assignments", {
      p_shop_id: shopId, p_user_id: branchTarget.user_id, p_branch_ids: selectedBranchIds
    });
    setBusy(false);
    if (error) { setNotice("Matawi hayajahifadhiwa. Tafadhali jaribu tena."); return; }
    setNotice("Matawi ya mfanyakazi yamehifadhiwa.");
    setBranchTarget(null);
    await load();
  }

  async function openPharmacyPermissions(member: Member) {
    if (!supabase || !shopId || !owner || member.role === "owner") return;
    setBusy(true);
    const { data, error } = await supabase.rpc("get_pharmacy_member_permissions", { p_shop_id: shopId, p_user_id: member.user_id });
    setBusy(false);
    if (error) { setNotice("Ruhusa za Pharmacy hazijapakiwa. Tafadhali jaribu tena."); return; }
    setPharmacyPermissionTarget(member);
    setPharmacyPermissions(Array.isArray(data) ? data : []);
    setNotice("Chagua ruhusa za Pharmacy kwa mfanyakazi huyu.");
  }

  function togglePharmacyPermission(permission: string) {
    setPharmacyPermissions(current => current.includes(permission)
      ? current.filter(item => item !== permission)
      : [...current, permission]);
  }

  async function savePharmacyPermissions() {
    if (!supabase || !shopId || !owner || !pharmacyPermissionTarget) return;
    setBusy(true);
    const { error } = await supabase.rpc("set_pharmacy_member_permissions", {
      p_shop_id: shopId, p_user_id: pharmacyPermissionTarget.user_id, p_permissions: pharmacyPermissions
    });
    setBusy(false);
    if (error) { setNotice("Ruhusa za Pharmacy hazijahifadhiwa. Tafadhali jaribu tena."); return; }
    setNotice("Pharmacy permissions zimehifadhiwa.");
    setPharmacyPermissionTarget(null);
    await load();
  }

  function togglePermission(permission: string) {
    setPermissions(current => current.includes(permission)
      ? current.filter(item => item !== permission)
      : [...current, permission]);
  }

  async function savePermissions() {
    if (!supabase || !shopId || !owner || !permissionTarget) return;
    const next = new Set(permissions);
    if (next.has("pos.use") || next.has("stock.manage") || next.has("products.manage")) next.add("products.read");
    setBusy(true);
    const { error } = await supabase.rpc("set_manager_permissions", {
      p_shop_id: shopId, p_user_id: permissionTarget.user_id, p_permissions: [...next]
    });
    setBusy(false);
    if (error) { setNotice("Ruhusa hazijahifadhiwa. Tafadhali jaribu tena."); return; }
    setPermissions([...next]);
    setNotice("Ruhusa za meneja zimehifadhiwa na kuanza kutumika.");
    setPermissionTarget(null);
    await load();
  }

  async function remove(member: Member) {
    if (!supabase || !shopId || !owner || member.role === "owner") return;
    setBusy(true);
    const { error } = await supabase.rpc("remove_shop_member", { p_shop_id: shopId, p_user_id: member.user_id });
    setBusy(false);
    setNotice(error ? "Mfanyakazi hajaondolewa. Tafadhali jaribu tena." : "Mfanyakazi ameondolewa kwenye duka.");
    await load();
  }

  return <ScrollView style={{ backgroundColor: darkMode ? "#081522" : "#F8FAFC" }} contentContainerStyle={s.wrap}>
    <Text style={[s.title, !darkMode && { color: "#142D42" }]}>Wafanyakazi wa Duka</Text>
    <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Alika wafanyakazi kwa namba ya simu. Kila mfanyakazi atakuwa na akaunti yake binafsi na ataingia kwa simu na password.</Text>
    {loading && <ActivityIndicator color="#43C99A" />}
    {!owner && !loading && <Text style={[s.notice, !darkMode && { color: "#075E46", backgroundColor: "#E8F7F0" }]}>Akaunti hii haina ruhusa ya mmiliki. Unaweza kuona orodha ya wafanyakazi tu.</Text>}
    {owner && <View style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Ongeza mfanyakazi</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Ingiza namba ya simu ya mfanyakazi. Link ya mwaliko itatengenezwa ili umshirikishe.</Text>
      <View style={s.fieldGroup}>
        <Text style={[s.fieldLabel, !darkMode && { color: "#475569" }]}>Namba ya simu</Text>
        <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="07XXXXXXXX au +2557XXXXXXXX" placeholderTextColor={darkMode ? "#9FB0C0" : "#64748B"} style={[s.input, !darkMode && s.inputLight]}/>
        <Text style={[s.fieldHint, !darkMode && { color: "#64748B" }]}>Mfanyakazi atathibitisha namba hii kwa SMS.</Text>
      </View>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Chagua nafasi</Text>
      <View style={s.rolesGrid}>
        {roles.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: role === item.id }} onPress={() => setRole(item.id)} style={[s.roleCard, !darkMode && s.roleCardLight, role === item.id && (darkMode ? s.roleCardSelected : s.roleCardSelectedLight)]}>
          <View style={[s.roleIcon, !darkMode && s.roleIconLight, role === item.id && s.roleIconSelected]}><Text style={[s.roleIconText, !darkMode && { color: "#166534" }]}>{item.id === "manager" ? "♙" : item.id === "cashier" ? "▣" : "▤"}</Text></View>
          <Text style={[s.roleTitle, !darkMode && { color: "#142D42" }]}>{item.label}</Text>
          <Text style={[s.roleDetail, !darkMode && { color: "#64748B" }]}>{item.detail}</Text>
          <View style={[s.roleStatus, role === item.id ? s.roleStatusActive : (!darkMode && s.roleStatusLight)]}><Text style={[s.roleStatusText, role !== item.id && !darkMode && { color: "#64748B" }]}>{role === item.id ? "✓ Imechaguliwa" : "Chagua nafasi"}</Text></View>
        </Pressable>)}
      </View>
      <Pressable disabled={busy} onPress={addMember} style={s.button}><Text style={s.buttonText}>{busy ? "Inachakata..." : "＋ Ongeza mfanyakazi"}</Text></Pressable>
      {!!inviteLink && <View style={[s.inviteBox, !darkMode && { backgroundColor: "#F0FDF7", borderColor: "#A7DCC7" }]}>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Link ya mwaliko (inaisha baada ya siku 7):</Text>
        <Text selectable style={[s.inviteLink, !darkMode && { color: "#087A5A" }]}>{inviteLink}</Text>
        <Pressable disabled={busy} onPress={() => void shareInvitation(inviteLink)} style={s.small}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>Shiriki tena link</Text></Pressable>
      </View>}
    </View>}
    <View style={s.memberListHeader}>
      <View style={{ flex: 1 }}>
        <Text style={[s.heading, !darkMode && { color: "#142D42" }, { marginTop: 0, marginBottom: 2 }]}>Orodha ya wanachama</Text>
        <Text style={[s.listSubtitle, !darkMode && { color: "#64748B" }]}>Wanachama na nafasi zao kwenye duka</Text>
      </View>
      <Pressable onPress={() => void load()} disabled={loading || busy} style={[s.refreshButton, !darkMode && s.refreshButtonLight]}><Text style={[s.refreshButtonText, !darkMode && { color: "#166534" }]}>↻ Sasisha orodha</Text></Pressable>
    </View>
    <View style={[s.memberCountBar, !darkMode && s.memberCountBarLight]}><Text style={[s.memberCountText, !darkMode && { color: "#475569" }]}>Jumla ya wanachama</Text><Text style={[s.memberCountValue, !darkMode && { color: "#142D42" }]}>{members.length}</Text></View>
    {members.map(member => <View key={member.user_id} style={[s.member, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <View style={s.memberIdentityRow}>
        <View style={{ flex: 1 }}>
          <Text style={[s.roleTitle, !darkMode && { color: "#142D42" }]}>{member.role === "owner" ? "Mmiliki" : roles.find(r => r.id === member.role)?.label ?? member.role}</Text>
          <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Utambulisho: ••••{member.user_id.slice(-6)}</Text>
        </View>
        <View style={[s.memberRoleBadge, member.role === "owner" ? s.ownerBadge : s.staffBadge, !darkMode && (member.role === "owner" ? s.ownerBadgeLight : s.staffBadgeLight)]}><Text style={[s.memberRoleBadgeText, !darkMode && { color: member.role === "owner" ? "#92400E" : "#166534" }]}>{member.role === "owner" ? "MMILIKI" : "MFANYAKAZI"}</Text></View>
      </View>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Utambulisho: ••••{member.user_id.slice(-6)}</Text>
      {owner && member.role !== "owner" && <View style={s.actions}>
        {roles.filter(r => r.id !== member.role).map(r => <Pressable key={r.id} disabled={busy} onPress={() => changeRole(member, r.id)} style={s.small}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>{r.label}</Text></Pressable>)}
        {member.role === "manager" && <Pressable disabled={busy} onPress={() => void openPermissions(member)} style={s.small}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>Ruhusa</Text></Pressable>}
        {owner && member.role !== "owner" && <Pressable disabled={busy} onPress={() => void openPharmacyPermissions(member)} style={s.small}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>Pharmacy</Text></Pressable>}
        {owner && member.role !== "owner" && <Pressable disabled={busy} onPress={() => void openBranchAssignments(member)} style={s.small}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>Matawi</Text></Pressable>}
        <Pressable disabled={busy} onPress={() => remove(member)} style={[s.small, s.remove]}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>Ondoa</Text></Pressable>
      </View>}
    </View>)}
    {owner && branchTarget && <View style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Matawi ya Mfanyakazi</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Mfanyakazi ••••{branchTarget.user_id.slice(-6)}. Bila tawi lililochaguliwa, mfanyakazi hataweza kutumia POS au stock ya tawi lolote.</Text>
      {branches.map(branch => <Pressable key={branch.id} disabled={busy} onPress={() => toggleBranchAssignment(branch.id)} style={[s.role, selectedBranchIds.includes(branch.id) && s.selected]}>
        <Text style={[s.roleTitle, !darkMode && { color: "#142D42" }]}>{selectedBranchIds.includes(branch.id) ? "✓ " : "○ "}{branch.name} {branch.is_primary ? "(Primary)" : ""}</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{branch.code}</Text>
      </Pressable>)}
      <Pressable disabled={busy} onPress={() => void saveBranchAssignments()} style={s.button}><Text style={s.buttonText}>{busy ? "Inahifadhi..." : "Hifadhi matawi"}</Text></Pressable>
      <Pressable disabled={busy} onPress={() => setBranchTarget(null)} style={[s.refresh, !darkMode && { backgroundColor: "#E7EEF4" }]}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>Ghairi</Text></Pressable>
    </View>}
    {owner && pharmacyPermissionTarget && <View style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Pharmacy Permissions</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Mfanyakazi ••••{pharmacyPermissionTarget.user_id.slice(-6)}. Ruhusa hizi zinatumika kwenye hali ya Pharmacy na tawi alilopangiwa.</Text>
      {pharmacyPermissionOptions.map(item => <Pressable key={item.id} disabled={busy} onPress={() => togglePharmacyPermission(item.id)} style={[s.role, pharmacyPermissions.includes(item.id) && s.selected]}>
        <Text style={[s.roleTitle, !darkMode && { color: "#142D42" }]}>{pharmacyPermissions.includes(item.id) ? "✓ " : "○ "}{item.label}</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{item.detail}</Text>
      </Pressable>)}
      <Pressable disabled={busy} onPress={() => void savePharmacyPermissions()} style={s.button}><Text style={s.buttonText}>{busy ? "Inahifadhi..." : "Hifadhi Pharmacy permissions"}</Text></Pressable>
      <Pressable disabled={busy} onPress={() => setPharmacyPermissionTarget(null)} style={[s.refresh, !darkMode && { backgroundColor: "#E7EEF4" }]}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>Ghairi</Text></Pressable>
    </View>}
    {owner && permissionTarget && <View style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>Ruhusa za Meneja</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Meneja ••••{permissionTarget.user_id.slice(-6)}. Chagua kazi anazoweza kufanya. Bila ruhusa, taarifa na vitendo vinabaki vimefungwa.</Text>
      {permissionOptions.map(item => <Pressable key={item.id} disabled={busy} onPress={() => togglePermission(item.id)} style={[s.role, permissions.includes(item.id) && s.selected]}>
        <Text style={[s.roleTitle, !darkMode && { color: "#142D42" }]}>{permissions.includes(item.id) ? "✓ " : "○ "}{item.label}</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{item.detail}</Text>
      </Pressable>)}
      <Pressable disabled={busy} onPress={() => void savePermissions()} style={s.button}><Text style={s.buttonText}>{busy ? "Inahifadhi..." : "Hifadhi ruhusa"}</Text></Pressable>
      <Pressable disabled={busy} onPress={() => setPermissionTarget(null)} style={[s.refresh, !darkMode && { backgroundColor: "#E7EEF4" }]}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>Ghairi</Text></Pressable>
    </View>}
    <Text style={[s.notice, !darkMode && { color: "#075E46", backgroundColor: "#E8F7F0" }]}>{notice}</Text>
  </ScrollView>;
}

const s = StyleSheet.create({
  wrap:{padding:18,paddingBottom:44,maxWidth:980,width:"100%",alignSelf:"center"},
  title:{color:"#F4F7FA",fontSize:26,fontWeight:"900",letterSpacing:-0.4},
  heading:{color:"#FFF",fontSize:16,fontWeight:"800",marginTop:12,marginBottom:8},
  copy:{color:"#91A4B5",fontSize:12,lineHeight:18,marginTop:4},
  panel:{backgroundColor:"#102438",borderColor:"#29475D",borderWidth:1,borderRadius:18,padding:16,marginTop:16},
  fieldGroup:{marginTop:14,gap:6},
  fieldLabel:{color:"#DCE8F5",fontSize:11,fontWeight:"900",letterSpacing:0.25},
  fieldHint:{color:"#AFC0CF",fontSize:10,lineHeight:15},
  input:{backgroundColor:"#0B1B2A",borderWidth:1,borderColor:"#35546B",borderRadius:11,color:"#F4F7FA",paddingHorizontal:14,paddingVertical:13,marginTop:0,fontSize:13},
  inputLight:{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"},
  rolesGrid:{flexDirection:"row",flexWrap:"wrap",gap:9,marginTop:4},
  roleCard:{width:"31%",minWidth:145,flexGrow:1,minHeight:158,padding:12,borderWidth:1,borderColor:"#35546B",borderRadius:14,backgroundColor:"#0B1B2A"},
  roleCardLight:{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1"},
  roleCardSelected:{borderColor:"#43C99A",backgroundColor:"#12372F"},
  roleCardSelectedLight:{borderColor:"#159A70",backgroundColor:"#E8F7F0"},
  roleIcon:{width:34,height:34,borderRadius:10,alignItems:"center",justifyContent:"center",backgroundColor:"#1A3448",marginBottom:10},
  roleIconLight:{backgroundColor:"#E8F7F0"},
  roleIconSelected:{backgroundColor:"#1B5747"},
  roleIconText:{color:"#8CE0BE",fontSize:18,fontWeight:"900"},
  roleDetail:{color:"#AFC0CF",fontSize:10,lineHeight:15,marginTop:5,minHeight:30},
  roleStatus:{alignSelf:"flex-start",paddingHorizontal:8,paddingVertical:5,borderRadius:7,marginTop:10,backgroundColor:"#20364A"},
  roleStatusActive:{backgroundColor:"#16785C"},
  roleStatusLight:{backgroundColor:"#F1F5F9"},
  roleStatusText:{color:"#FFFFFF",fontSize:9,fontWeight:"900"},
  role:{padding:13,borderWidth:1,borderColor:"#29475D",borderRadius:13,marginTop:8,backgroundColor:"#0B1B2A"},
  selected:{borderColor:"#43C99A",backgroundColor:"#12372F"},
  roleTitle:{color:"#F4F7FA",fontWeight:"800",fontSize:13},
  button:{backgroundColor:"#16785C",padding:15,borderRadius:13,alignItems:"center",marginTop:13,borderWidth:1,borderColor:"#43C99A"},
  buttonText:{color:"#F5FFFA",fontWeight:"900"},
  memberListHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,marginTop:20,marginBottom:8},
  listSubtitle:{color:"#AFC0CF",fontSize:10,lineHeight:15},
  refreshButton:{paddingHorizontal:11,paddingVertical:10,borderRadius:9,backgroundColor:"#173D36",borderWidth:1,borderColor:"#286451"},
  refreshButtonLight:{backgroundColor:"#E8F7F0",borderColor:"#B7E4CE"},
  refreshButtonText:{color:"#A7F3D0",fontSize:10,fontWeight:"900"},
  memberCountBar:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:13,paddingVertical:10,borderRadius:10,backgroundColor:"#102438",borderWidth:1,borderColor:"#29475D",marginBottom:3},
  memberCountBarLight:{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"},
  memberCountText:{color:"#B8C7D5",fontSize:11,fontWeight:"700"},
  memberCountValue:{color:"#F4F7FA",fontSize:14,fontWeight:"900"},
  member:{backgroundColor:"#102438",borderWidth:1,borderColor:"#29475D",padding:15,borderRadius:16,marginTop:9},
  memberIdentityRow:{flexDirection:"row",alignItems:"center",gap:10},
  memberRoleBadge:{paddingHorizontal:9,paddingVertical:6,borderRadius:8,borderWidth:1},
  ownerBadge:{backgroundColor:"#49391E",borderColor:"#8B6B2E"},
  ownerBadgeLight:{backgroundColor:"#FEF3C7",borderColor:"#F0D59A"},
  staffBadge:{backgroundColor:"#173D36",borderColor:"#286451"},
  staffBadgeLight:{backgroundColor:"#E8F7F0",borderColor:"#B7E4CE"},
  memberRoleBadgeText:{color:"#FDE68A",fontSize:9,fontWeight:"900",letterSpacing:0.5},
  actions:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:10},
  small:{backgroundColor:"#173D36",paddingHorizontal:10,paddingVertical:8,borderRadius:8},
  remove:{backgroundColor:"#59332F"},
  inviteBox:{backgroundColor:"#0B1B2A",borderColor:"#286451",borderWidth:1,borderRadius:14,padding:13,marginTop:14},
  inviteLink:{color:"#75E0B8",fontSize:11,lineHeight:18,marginTop:6},
  smallText:{color:"#F4F7FA",fontSize:11,fontWeight:"800"},
  refresh:{alignSelf:"flex-start",padding:12,backgroundColor:"#173247",borderRadius:11,marginTop:13},
  notice:{color:"#75E0B8",backgroundColor:"#102D2C",padding:12,borderRadius:10,fontSize:12,lineHeight:18,marginTop:14}
});
