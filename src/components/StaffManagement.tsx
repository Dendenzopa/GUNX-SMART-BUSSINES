import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { useShopContext } from "./AuthGate";
import { supabase } from "../lib/supabase";

type Role = "manager" | "cashier" | "stockkeeper";
type Member = { user_id: string; role: string };
const permissionOptions = [
  { id: "products.read", label: "Kuona bidhaa", labelEn: "View products", detail: "Kuona katalogi na bei za kuuza", detailEn: "View catalogue and selling prices" },
  { id: "products.manage", label: "Kusimamia bidhaa", labelEn: "Manage products", detail: "Kuongeza, kuhariri na kuficha bidhaa", detailEn: "Add, edit, and hide products" },
  { id: "pos.use", label: "POS / Mauzo", labelEn: "POS / Sales", detail: "Kufanya mauzo na checkout", detailEn: "Process sales and checkout" },
  { id: "sales.view", label: "Historia ya mauzo", labelEn: "Sales history", detail: "Kuona risiti na rekodi za mauzo", detailEn: "View receipts and sales records" },
  { id: "payments.view", label: "Malipo", labelEn: "Payments", detail: "Kuona rekodi za malipo", detailEn: "View payment records" },
  { id: "customers.read", label: "Wateja", labelEn: "Customers", detail: "Kuona na kusimamia taarifa za wateja", detailEn: "View and manage customer information" },
  { id: "debts.manage", label: "Madeni", labelEn: "Debts", detail: "Kuona madeni na kurekodi marejesho", detailEn: "View debts and record repayments" },
  { id: "stock.manage", label: "Stock", labelEn: "Stock", detail: "Kupokea stock na kuona movement", detailEn: "Receive stock and view stock movements" },
  { id: "expenses.manage", label: "Gharama", labelEn: "Expenses", detail: "Kuona na kurekodi gharama", detailEn: "View and record expenses" },
  { id: "refunds.manage", label: "Refunds", labelEn: "Refunds", detail: "Kurejesha bidhaa na fedha", detailEn: "Return products and money" },
  { id: "reports.view", label: "Ripoti", labelEn: "Reports", detail: "Kuona ripoti za biashara", detailEn: "View business reports" },
  { id: "reports.profit", label: "Faida na gharama za bidhaa", labelEn: "Profit and product costs", detail: "Kuona gharama ya bidhaa na makadirio ya faida", detailEn: "View product costs and estimated profit" },
  { id: "costs.view", label: "Bei za kununua", labelEn: "Purchase prices", detail: "Kuona cost price ya bidhaa", detailEn: "View product cost prices" },
  { id: "sync.manage", label: "Offline sync", labelEn: "Offline sync", detail: "Kusimamia mauzo yanayosubiri kusawazishwa", detailEn: "Manage sales waiting to sync" },
];
const roles: { id: Role; label: string; labelEn: string; detail: string; detailEn: string }[] = [
  { id: "manager", label: "Meneja", labelEn: "Manager", detail: "Usimamizi wa shughuli za duka", detailEn: "Manage business operations" },
  { id: "cashier", label: "Cashier", labelEn: "Cashier", detail: "Mauzo na malipo", detailEn: "Sales and payments" },
  { id: "stockkeeper", label: "Stock", labelEn: "Stockkeeper", detail: "Kupokea na kufuatilia stock ya bidhaa zilizopo", detailEn: "Receive and track current product stock" },
];

export default function StaffManagement({ language = "sw", darkMode = true }: { language?: "sw" | "en"; darkMode?: boolean }) {
  const tr = (sw: string, en: string) => language === "sw" ? sw : en;
  const { shopId } = useShopContext();
  const tr = (sw: string, en: string) => language === "sw" ? sw : en;
  const [members, setMembers] = useState<Member[]>([]);
  const [phone, setPhone] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [role, setRole] = useState<Role>("cashier");
  const [owner, setOwner] = useState(false);
  const [permissionTarget, setPermissionTarget] = useState<Member | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(tr(tr("Inapakia wanachama wa duka...", "Loading business members..."), "Loading business members..."));

  const load = useCallback(async () => {
    if (!supabase || !shopId) { setLoading(false); setNotice(tr(tr("Duka halijaunganishwa.", "Business is not connected."), "Business is not connected.")); return; }
    setLoading(true);
    const { data: auth } = await supabase.auth.getUser();
    const currentId = auth.user?.id;
    const { data, error } = await supabase.from("shop_members").select("user_id,role").eq("shop_id", shopId).order("role");
    if (error) { setNotice(tr(tr("Imeshindikana kupakia wafanyakazi: ", "Could not load staff: "), "Could not load staff: ") + error.message); setLoading(false); return; }
    const rows = (data ?? []) as Member[];
    setMembers(rows);
    setOwner(Boolean(rows.find(row => row.user_id === currentId && row.role === "owner")));
    setNotice(rows.length + tr(tr(" wanachama kwenye duka hili.", " members in this business."), " members in this business."));
    setLoading(false);
  }, [shopId, language]);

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
      await Share.share({ message: tr(tr("Jiunge na biashara yangu kwenye GUNX SMART BUSINESS kupitia link hii: ", "Join my business on GUNX SMART BUSINESS using this link: "), "Join my business on GUNX SMART BUSINESS using this link: ") + link });
    } catch {
      setNotice(tr(tr("Link ya mwaliko imetengenezwa. Nakili link iliyoonyeshwa hapa chini na umtumie mfanyakazi.", "Invitation link created. Copy the link below and send it to the employee."), "Invitation link created. Copy the link below and send it to the employee."));
    }
  }

  async function addMember() {
    const target = normalizeTanzaniaPhone(phone);
    if (!target) { setNotice(tr(tr("Weka namba sahihi ya Tanzania, mfano 07XXXXXXXX au +2557XXXXXXXX.", "Enter a valid Tanzania phone number, e.g. 07XXXXXXXX or +2557XXXXXXXX."), "Enter a valid Tanzania phone number, e.g. 07XXXXXXXX or +2557XXXXXXXX.")); return; }
    if (!supabase || !shopId || !owner) return;
    setBusy(true);
    const { data: token, error } = await supabase.rpc("create_shop_invitation", {
      p_shop_id: shopId, p_phone_e164: target, p_role: role
    });
    setBusy(false);
    if (error || !token) { setNotice(tr("Mwaliko haukutengenezwa: ", "Invitation could not be created: ") + (error?.message ?? tr("Jaribu tena.", "Try again."))); return; }
    const link = Platform.OS === "web" && typeof window !== "undefined"
      ? window.location.origin + "/?invite=" + encodeURIComponent(String(token))
      : "gunxsmartbusiness://auth/callback?invite=" + encodeURIComponent(String(token));
    setPhone("");
    setInviteLink(link);
    setNotice(tr("Mwaliko wa ", "Invitation for ") + target + tr(" umetengenezwa. Mfanyakazi lazima athibitishe namba hii kwa SMS.", " has been created. The employee must verify this number by SMS."));
    await shareInvitation(link);
  }

  async function changeRole(member: Member, nextRole: Role) {
    if (!supabase || !shopId || !owner || member.role === "owner") return;
    setBusy(true);
    const { error } = await supabase.rpc("update_shop_member_role", { p_shop_id: shopId, p_user_id: member.user_id, p_role: nextRole });
    setBusy(false);
    setNotice(error ? tr("Jukumu halijabadilishwa: ", "Role was not changed: ") + error.message : tr("Jukumu limebadilishwa.", "Role updated."));
    await load();
  }

  async function openPermissions(member: Member) {
    if (!supabase || !shopId || !owner || member.role !== "manager") return;
    setBusy(true);
    const { data, error } = await supabase.rpc("get_shop_member_permissions", { p_shop_id: shopId, p_user_id: member.user_id });
    setBusy(false);
    if (error) { setNotice(tr("Ruhusa hazijapakiwa: ", "Permissions could not be loaded: ") + error.message); return; }
    setPermissionTarget(member);
    setPermissions(Array.isArray(data) ? data : []);
    setNotice(tr(tr("Badilisha ruhusa za meneja kisha uhifadhi. Ruhusa ambazo hazijachaguliwa zitafungwa.", "Choose the manager permissions and save. Unselected permissions will be disabled."), "Change the manager's permissions and save. Unselected permissions will be disabled."));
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
    if (error) { setNotice(tr("Ruhusa hazijahifadhiwa: ", "Permissions were not saved: ") + error.message); return; }
    setPermissions([...next]);
    setNotice(tr(tr("Ruhusa za meneja zimehifadhiwa na kuanza kutumika.", "Manager permissions have been saved and are now active."), "Manager permissions saved and are now active."));
    setPermissionTarget(null);
    await load();
  }

  async function remove(member: Member) {
    if (!supabase || !shopId || !owner || member.role === "owner") return;
    setBusy(true);
    const { error } = await supabase.rpc("remove_shop_member", { p_shop_id: shopId, p_user_id: member.user_id });
    setBusy(false);
    setNotice(error ? tr("Mfanyakazi hajaondolewa: ", "Staff member could not be removed: ") + error.message : tr("Mfanyakazi ameondolewa kwenye duka.", "Staff member removed from the business."));
    await load();
  }

  return <ScrollView style={{ backgroundColor: darkMode ? "#081522" : "#F8FAFC" }} contentContainerStyle={s.wrap}>
    <Text style={[s.title, !darkMode && { color: "#142D42" }]}>{tr("Wafanyakazi wa Duka", "Staff Management")}</Text>
    <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Alika wafanyakazi kwa namba ya simu. Kila mfanyakazi atakuwa na akaunti yake binafsi na ataingia kwa simu na password.", "Invite employees by phone number. Each employee has their own account and signs in using their phone number and password.")}</Text>
    {loading && <ActivityIndicator color="#43C99A" />}
    {!owner && !loading && <Text style={[s.notice, !darkMode && { color: "#075E46", backgroundColor: "#E8F7F0" }]}>{tr("Akaunti hii haina ruhusa ya mmiliki. Unaweza kuona orodha tu; maamuzi ya ruhusa yanathibitishwa na database.", "This account does not have owner permissions. You can only view the list; permission changes are enforced by the database.")}</Text>}
    {owner && <View style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{tr("Ongeza mfanyakazi", "Add Employee")}</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Ingiza namba ya simu ya mfanyakazi. Link ya mwaliko itatengenezwa ili umshirikishe.", "Enter the employee’s phone number. An invitation link will be generated for you to share.")}</Text>
      <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="07XXXXXXXX au +2557XXXXXXXX" placeholderTextColor="#8194A5" style={[s.input, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]}/>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{tr("Chagua nafasi", "Choose a Role")}</Text>
      {roles.map(item => <Pressable key={item.id} onPress={() => setRole(item.id)} style={[s.role, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1" }, role === item.id && (darkMode ? s.selected : { backgroundColor: "#E8F7F0", borderColor: "#159A70" })]}>
        <Text style={[s.roleTitle, !darkMode && { color: "#142D42" }]}>{(language === "sw" ? item.label : item.labelEn)} {role === item.id ? "✓" : ""}</Text><Text style={[s.copy, !darkMode && { color: "#526477" }]}>{language === "sw" ? item.detail : item.detailEn}</Text>
      </Pressable>)}
      <Pressable disabled={busy} onPress={addMember} style={s.button}><Text style={s.buttonText}>{busy ? tr("Inachakata...", "Processing...") : tr("＋ Ongeza mfanyakazi", "＋ Add Staff Member")}</Text></Pressable>
      {!!inviteLink && <View style={[s.inviteBox, !darkMode && { backgroundColor: "#F0FDF7", borderColor: "#A7DCC7" }]}>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Link ya mwaliko (inaisha baada ya siku 7):", "Invitation link (expires in 7 days):")}</Text>
        <Text selectable style={[s.inviteLink, !darkMode && { color: "#087A5A" }]}>{inviteLink}</Text>
        <Pressable disabled={busy} onPress={() => void shareInvitation(inviteLink)} style={s.small}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>{tr("Shiriki tena link", "Share Link Again")}</Text></Pressable>
      </View>}
    </View>}
    <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{tr("Orodha ya wanachama", "Member List")} ({members.length})</Text>
    {members.map(member => <View key={member.user_id} style={[s.member, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.roleTitle, !darkMode && { color: "#142D42" }]}>{member.role === "owner" ? tr(tr("Mmiliki", "Owner"), "Owner") : (language === "sw" ? roles.find(r => r.id === member.role)?.label : roles.find(r => r.id === member.role)?.labelEn) ?? member.role}</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Utambulisho: ••••", "ID: ••••")}{member.user_id.slice(-6)}</Text>
      {owner && member.role !== "owner" && <View style={s.actions}>
        {roles.filter(r => r.id !== member.role).map(r => <Pressable key={r.id} disabled={busy} onPress={() => changeRole(member, r.id)} style={s.small}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>{language === "sw" ? r.label : r.labelEn}</Text></Pressable>)}
        {member.role === "manager" && <Pressable disabled={busy} onPress={() => void openPermissions(member)} style={s.small}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>{tr("Ruhusa", "Permissions")}</Text></Pressable>}
        <Pressable disabled={busy} onPress={() => remove(member)} style={[s.small, s.remove]}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>{tr("Ondoa", "Remove")}</Text></Pressable>
      </View>}
    </View>)}
    {owner && permissionTarget && <View style={[s.panel, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{tr("Ruhusa za Meneja", "Manager Permissions")}</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>Meneja ••••{permissionTarget.user_id.slice(-6)}. Chagua kazi anazoweza kufanya. Bila ruhusa, taarifa na vitendo vinabaki vimefungwa.</Text>
      {permissionOptions.map(item => <Pressable key={item.id} disabled={busy} onPress={() => togglePermission(item.id)} style={[s.role, permissions.includes(item.id) && s.selected]}>
        <Text style={[s.roleTitle, !darkMode && { color: "#142D42" }]}>{permissions.includes(item.id) ? "✓ " : "○ "}{language === "sw" ? item.label : item.labelEn}</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{language === "sw" ? item.detail : item.detailEn}</Text>
      </Pressable>)}
      <Pressable disabled={busy} onPress={() => void savePermissions()} style={s.button}><Text style={s.buttonText}>{busy ? tr("Inahifadhi...", "Saving...") : tr("Hifadhi ruhusa", "Save Permissions")}</Text></Pressable>
      <Pressable disabled={busy} onPress={() => setPermissionTarget(null)} style={[s.refresh, !darkMode && { backgroundColor: "#E7EEF4" }]}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>{tr("Ghairi", "Cancel")}</Text></Pressable>
    </View>}
    <Pressable onPress={() => void load()} style={[s.refresh, !darkMode && { backgroundColor: "#E7EEF4" }]}><Text style={[s.smallText, !darkMode && { color: "#FFFFFF" }]}>{tr("↻ Sasisha orodha", "↻ Refresh List")}</Text></Pressable>
    <Text style={[s.notice, !darkMode && { color: "#075E46", backgroundColor: "#E8F7F0" }]}>{notice}</Text>
    <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Usalama: kuongeza, kubadilisha nafasi na kuondoa wanachama hufanywa na RPC za database zinazokagua jukumu la mmiliki. Wafanyakazi hujiunga kwa namba ya simu iliyothibitishwa kwa SMS.", "Security: adding, changing roles, and removing members use database RPCs that verify owner privileges. Employees join using a phone number verified by SMS.")}</Text>
  </ScrollView>;
}

const s = StyleSheet.create({
  wrap:{padding:16,paddingBottom:40,maxWidth:900,width:"100%",alignSelf:"center"},
  title:{color:"#F4F7FA",fontSize:24,fontWeight:"900"},
  heading:{color:"#FFF",fontSize:16,fontWeight:"800",marginTop:12,marginBottom:8},
  copy:{color:"#91A4B5",fontSize:12,lineHeight:18,marginTop:4},
  panel:{backgroundColor:"#102438",borderColor:"#1D3A50",borderWidth:1,borderRadius:14,padding:14,marginTop:14},
  input:{backgroundColor:"#0B1B2A",borderWidth:1,borderColor:"#2B4B61",borderRadius:9,color:"#F4F7FA",padding:12,marginTop:8,fontSize:12},
  role:{padding:11,borderWidth:1,borderColor:"#2B4B61",borderRadius:10,marginTop:7,backgroundColor:"#0B1B2A"},
  selected:{borderColor:"#43C99A",backgroundColor:"#12372F"},
  roleTitle:{color:"#F4F7FA",fontWeight:"800",fontSize:13},
  button:{backgroundColor:"#16785C",padding:13,borderRadius:10,alignItems:"center",marginTop:12},
  buttonText:{color:"#F5FFFA",fontWeight:"900"},
  member:{backgroundColor:"#102438",borderWidth:1,borderColor:"#1D3A50",padding:13,borderRadius:12,marginTop:8},
  actions:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:10},
  small:{backgroundColor:"#173D36",paddingHorizontal:10,paddingVertical:8,borderRadius:8},
  remove:{backgroundColor:"#59332F"},
  inviteBox:{backgroundColor:"#0B1B2A",borderColor:"#286451",borderWidth:1,borderRadius:10,padding:10,marginTop:12},
  inviteLink:{color:"#75E0B8",fontSize:11,lineHeight:18,marginTop:6},
  smallText:{color:"#F4F7FA",fontSize:11,fontWeight:"800"},
  refresh:{alignSelf:"flex-start",padding:10,backgroundColor:"#173247",borderRadius:8,marginTop:12},
  notice:{color:"#75E0B8",backgroundColor:"#102D2C",padding:12,borderRadius:10,fontSize:12,lineHeight:18,marginTop:14}
});
