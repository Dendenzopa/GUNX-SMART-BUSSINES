import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useShopContext } from "./AuthGate";
import { supabase } from "../lib/supabase";

type Subscription = {
  plan_code: "free" | "pro";
  status: "free" | "active" | "pending" | "expired" | "cancelled";
  price_tzs: number;
  product_limit: number | null;
  monthly_sales_limit: number | null;
  debtor_limit: number | null;
  expires_at: string | null;
  is_pro_active: boolean;
};



export default function SubscriptionManagement({ language = "sw", darkMode = true }: { language?: "sw" | "en"; darkMode?: boolean }) {
  const tr = (sw: string, en: string) => language === "sw" ? sw : en;
  const { shopId } = useShopContext();
  const statusText: Record<Subscription["status"], string> = {
    free: tr("Unatumia mpango wa BURE", "You are on the FREE plan"),
    active: tr("GUNX PRO iko hai", "GUNX PRO is active"),
    pending: tr("Malipo yanasubiri uhakiki", "Payment verification pending"),
    expired: tr("Muda wa PRO umeisha — umerudi Free", "PRO has expired — you are back on Free"),
    cancelled: tr("Usajili wa PRO umesitishwa", "PRO subscription has been cancelled"),
  };
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(tr("Inakagua mpango wa duka...", "Checking business plan..."));
  const [provider, setProvider] = useState<"halopesa" | "mpesa">("halopesa");
  const [reference, setReference] = useState("");
  const [payerPhone, setPayerPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !shopId) {
      setSubscription(null);
      setNotice(tr("Unganisha Supabase na uchague duka ili kuona usajili halisi.", "Connect Supabase and select a business to view its subscription."));
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.rpc("get_shop_subscription", { p_shop_id: shopId });
    if (error) {
      setNotice(tr("Imeshindikana kusoma usajili: ", "Could not load subscription: ") + error.message + tr(". Hakikisha migration 0011 imetumika.", ". Make sure migration 0011 has been applied."));
      setSubscription(null);
    } else {
      setSubscription(data as Subscription);
      setNotice(tr("Hali ya usajili imesasishwa kutoka database.", "Subscription status updated from the database."));
    }
    setLoading(false);
  }, [shopId, language]);

  useEffect(() => { void load(); }, [load]);

  const submitPayment = async () => {
    if (!supabase || !shopId) { setPaymentNotice(tr("Unganisha Supabase na uchague duka kwanza.", "Connect Supabase and select a business first.")); return; }
    if (reference.trim().length < 4) { setPaymentNotice(tr("Weka transaction reference yenye angalau herufi/namba 4.", "Enter a transaction reference with at least 4 letters or numbers.")); return; }
    setSubmitting(true);
    setPaymentNotice("");
    const { data, error } = await supabase.rpc("submit_pro_payment", {
      p_shop_id: shopId, p_provider: provider,
      p_transaction_reference: reference.trim(), p_payer_phone: payerPhone.trim() || null,
    });
    if (error) setPaymentNotice(tr("Ombi halikutumwa: ", "Request was not submitted: ") + error.message + tr(". Hakikisha migration 0013 imetumika.", ". Make sure migration 0013 has been applied."));
    else { setPaymentNotice(tr("Ombi limepokelewa. Namba ya ombi: ", "Request received. Request number: ") + String(data) + tr(". PRO itawashwa baada ya msimamizi kuthibitisha muamala.", ". PRO will be activated after an administrator verifies the transaction.")); setReference(""); await load(); }
    setSubmitting(false);
  };

  const expiry = subscription?.expires_at
    ? new Date(subscription.expires_at).toLocaleDateString(language === "sw" ? "sw-TZ" : "en-TZ", { day: "numeric", month: "long", year: "numeric" })
    : null;

  return <View style={[s.wrap, !darkMode && { backgroundColor: "#F8FAFC" }]}>
    <Text style={[s.title, !darkMode && { color: "#142D42" }]}>{tr("Mipango ya GUNX", "GUNX Plans")}</Text>
    <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Chagua mpango unaolingana na ukubwa wa biashara yako. Bei zote ni TZS.", "Choose a plan that fits your business size. All prices are in TZS.")}</Text>
    {loading && <ActivityIndicator color="#43C99A" />}
    {subscription && <>
      <View style={[s.current, !darkMode && { backgroundColor: "#E8F7F0", borderColor: "#A7DCC7" }]}>
        <Text style={s.eyebrow}>{tr("MPANGO WA SASA", "CURRENT PLAN")}</Text>
        <Text style={[s.plan, !darkMode && { color: "#142D42" }]}>{subscription.plan_code.toUpperCase()}</Text>
        <Text style={[s.status, !darkMode && { color: "#087A5A" }]}>{statusText[subscription.status]}</Text>
        {expiry && <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Tarehe ya mwisho ya usajili: ", "Subscription expires: ")}{expiry}</Text>}
      </View>
      <View style={[s.card, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
        <Text style={[s.plan, !darkMode && { color: "#142D42" }]}>FREE</Text>
        <Text style={[s.price, !darkMode && { color: "#8A6512" }]}>TZS 0</Text>
        <Text style={[s.item, !darkMode && { color: "#334155" }]}>{tr("• Bidhaa hadi ", "• Up to ")}{subscription.plan_code === "free" ? subscription.product_limit ?? 50 : 50}</Text>
        <Text style={[s.item, !darkMode && { color: "#334155" }]}>{tr("• Mauzo 100 kwa mwezi", "• 100 sales per month")}</Text>
        <Text style={[s.item, !darkMode && { color: "#334155" }]}>{tr("• Wateja wa deni hadi 10", "• Up to 10 debt customers")}</Text>
        <Text style={[s.item, !darkMode && { color: "#334155" }]}>{tr("• Ripoti za msingi", "• Basic reports")}</Text>
      </View>
      <View style={[s.cardPro, !darkMode && { backgroundColor: "#F0FDF7", borderColor: "#159A70" }]}>
        <Text style={s.eyebrow}>{tr("BIASHARA INAYOKUA", "GROWING BUSINESS")}</Text>
        <Text style={[s.plan, !darkMode && { color: "#142D42" }]}>GUNX PRO</Text>
        <Text style={[s.price, !darkMode && { color: "#8A6512" }]}>TZS 5,000<Text style={[s.per, !darkMode && { color: "#526477" }]}>{tr(" / mwezi", " / month")}</Text></Text>
        <Text style={[s.item, !darkMode && { color: "#334155" }]}>{tr("• Bidhaa na mauzo bila kikomo", "• Unlimited products and sales")}</Text>
        <Text style={[s.item, !darkMode && { color: "#334155" }]}>{tr("• Madeni na historia ya stock bila kikomo", "• Unlimited debts and stock history")}</Text>
        <Text style={[s.item, !darkMode && { color: "#334155" }]}>{tr("• Ripoti na uchambuzi wa kina", "• Advanced reports and analytics")}</Text>
        <Text style={[s.item, !darkMode && { color: "#334155" }]}>{tr("• Backup ya cloud na majukumu ya wafanyakazi", "• Cloud backup and staff roles")}</Text>
        <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{tr("Muda wa Pro huisha kiotomatiki; akaunti hurudi Free na data za biashara hazifutwi.", "PRO expires automatically; the account returns to Free and business data is not deleted.")}</Text>
      </View>
    </>}
    <View style={[s.payment, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#DCE5EC" }]}>
      <Text style={[s.heading, !darkMode && { color: "#142D42" }]}>{tr("Jinsi ya kuomba GUNX PRO", "How to request GUNX PRO")}</Text>
      <Text style={[s.item, !darkMode && { color: "#334155" }]}>HaloPesa: 0621665181</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>REORNADA BINARY RHESPICIOUS</Text>
      <Text style={[s.item, !darkMode && { color: "#334155" }]}>M-Pesa: 0797665181</Text>
      <Text style={[s.copy, !darkMode && { color: "#526477" }]}>ELIAS PAUL MARWA</Text>
      <Text style={[s.warning, !darkMode && { color: "#8A6512" }]}>{tr("Hizi ni namba za malipo ya mkono tu. Mfumo bado hauthibitishi miamala ya simu moja kwa moja. Usajili wa Pro utaanzishwa na msimamizi baada ya kuthibitisha malipo; kutuma pesa hakubadilishi mpango moja kwa moja.", "These are manual payment numbers only. The system does not yet verify mobile transactions automatically. An administrator activates PRO after verifying payment; sending money does not automatically change the plan.")}</Text>
      <Text style={[s.formLabel, !darkMode && { color: "#334155" }]}>{tr("Mtandao uliotumia", "Payment network")}</Text>
      <View style={s.providerRow}>
        <Pressable onPress={() => setProvider("halopesa")} style={[s.providerButton, !darkMode && { borderColor: "#CBD5E1" }, provider === "halopesa" && s.providerSelected]}><Text style={[s.providerText, !darkMode && { color: "#142D42" }]}>HaloPesa</Text></Pressable>
        <Pressable onPress={() => setProvider("mpesa")} style={[s.providerButton, !darkMode && { borderColor: "#CBD5E1" }, provider === "mpesa" && s.providerSelected]}><Text style={[s.providerText, !darkMode && { color: "#142D42" }]}>M-Pesa</Text></Pressable>
      </View>
      <Text style={[s.formLabel, !darkMode && { color: "#334155" }]}>{tr("Transaction ID / kumbukumbu ya muamala *", "Transaction ID / payment reference *")}</Text>
      <TextInput value={reference} onChangeText={setReference} autoCapitalize="characters" placeholder={tr("Mfano: ABC123XYZ", "Example: ABC123XYZ")} placeholderTextColor="#71869A" style={[s.field, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]} />
      <Text style={[s.formLabel, !darkMode && { color: "#334155" }]}>{tr("Namba ya simu iliyotuma (hiari)", "Payer phone number (optional)")}</Text>
      <TextInput value={payerPhone} onChangeText={setPayerPhone} keyboardType="phone-pad" placeholder={tr("07XXXXXXXX", "07XXXXXXXX")} placeholderTextColor="#71869A" style={[s.field, !darkMode && { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1", color: "#142D42" }]} />
      <Pressable disabled={submitting} onPress={() => void submitPayment()} style={[s.submitButton, submitting && { opacity: 0.6 }]}><Text style={[s.refreshText, !darkMode && { color: "#142D42" }]}>{submitting ? tr("Inatuma ombi...", "Submitting request...") : tr("Wasilisha kumbukumbu ya malipo", "Submit Payment Reference")}</Text></Pressable>
      {!!paymentNotice && <Text style={[s.paymentNotice, !darkMode && { color: "#8A6512" }]}>{paymentNotice}</Text>}
    </View>
    <Pressable onPress={() => void load()} style={[s.refresh, !darkMode && { backgroundColor: "#E7EEF4" }]}><Text style={[s.refreshText, !darkMode && { color: "#142D42" }]}>{tr("↻ Sasisha hali ya usajili", "↻ Refresh Subscription Status")}</Text></Pressable>
    <Text style={[s.copy, !darkMode && { color: "#526477" }]}>{notice}</Text>
  </View>;
}

const s = StyleSheet.create({
  wrap:{padding:16,paddingBottom:36,maxWidth:900,width:"100%",alignSelf:"center"},
  title:{color:"#F4F7FA",fontSize:24,fontWeight:"900"},
  eyebrow:{color:"#43C99A",fontSize:10,fontWeight:"900",letterSpacing:1.2},
  copy:{color:"#91A4B5",fontSize:12,lineHeight:18,marginTop:7},
  current:{backgroundColor:"#102D2C",borderColor:"#286451",borderWidth:1,borderRadius:14,padding:15,marginTop:15},
  plan:{color:"#FFF",fontSize:22,fontWeight:"900",marginTop:7},
  status:{color:"#75E0B8",fontSize:13,fontWeight:"800",marginTop:5},
  card:{backgroundColor:"#102438",borderColor:"#1D3A50",borderWidth:1,borderRadius:14,padding:15,marginTop:12},
  cardPro:{backgroundColor:"#132F31",borderColor:"#43A987",borderWidth:1,borderRadius:14,padding:15,marginTop:12},
  price:{color:"#F2D99F",fontSize:24,fontWeight:"900",marginVertical:7},
  per:{color:"#91A4B5",fontSize:12,fontWeight:"600"},
  item:{color:"#E6EEF4",fontSize:12,lineHeight:22,marginTop:4},
  payment:{backgroundColor:"#102438",borderColor:"#1D3A50",borderWidth:1,borderRadius:14,padding:15,marginTop:14},
  heading:{color:"#FFF",fontSize:16,fontWeight:"900",marginBottom:7},
  formLabel:{color:"#D8E3EC",fontSize:11,fontWeight:"800",marginTop:12,marginBottom:6},
  providerRow:{flexDirection:"row",gap:8},
  providerButton:{borderColor:"#31536A",borderWidth:1,borderRadius:9,paddingVertical:9,paddingHorizontal:14},
  providerSelected:{backgroundColor:"#1B5948",borderColor:"#43C99A"},
  providerText:{color:"#F4F7FA",fontWeight:"800",fontSize:12},
  field:{backgroundColor:"#0B1C2B",borderColor:"#31536A",borderWidth:1,borderRadius:9,padding:11,color:"#FFF",fontSize:13},
  submitButton:{alignSelf:"flex-start",backgroundColor:"#176247",padding:12,borderRadius:9,marginTop:14},
  paymentNotice:{color:"#F2D99F",fontSize:11,lineHeight:17,marginTop:10},
  warning:{color:"#F2D99F",fontSize:11,lineHeight:17,marginTop:12},
  refresh:{alignSelf:"flex-start",backgroundColor:"#173D36",padding:11,borderRadius:9,marginTop:14},
  refreshText:{color:"#F4F7FA",fontWeight:"800",fontSize:12}
});
