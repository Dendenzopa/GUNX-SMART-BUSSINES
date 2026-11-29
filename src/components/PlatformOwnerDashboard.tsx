import React, { useCallback, useEffect, useState } from "react";
import { GUNX_OFFICIAL_LOGO } from "../branding";
import { BackHandler } from "react-native";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { supabase } from "../lib/supabase";
import { useShopContext } from "./AuthGate";

type SubscriptionMetrics = {
  total_subscriptions:number;
  active_pro:number;
  pending_payments:number;
  verified_payments:number;
  rejected_payments:number;
  verified_revenue_tzs:number;
};

type Metrics = {
  total_installs: number;
  installs_7d: number;
  installs_30d: number;
  registrations: number;
  active_7d: number;
  active_30d: number;
  total_shops: number;
};

function StatCard({ icon, label, value, tone, onPress, darkMode }: { icon: string; label: string; value: string; tone: "blue" | "gold" | "green"; onPress: () => void; darkMode: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [[s.statCard, tone === "blue" ? s.statBlueCard : tone === "gold" ? s.statGoldCard : s.statGreenCard, darkMode&&{backgroundColor:"#102438",borderColor:"#2B4B61"}], pressed && s.pressed]}>
      <View style={[s.statIcon, tone === "blue" ? s.blueIcon : tone === "gold" ? s.goldIcon : s.greenIcon]}>
        <Text style={[s.statIconText, tone === "blue" ? s.blueText : tone === "gold" ? s.goldText : s.greenText]}>{icon}</Text>
      </View>
      <Text style={[s.statValue,darkMode&&{color:"#F4F7FA"}]}>{value}</Text>
      <Text style={[s.statLabel,darkMode&&{color:"#C1CED8"}]}>{label}</Text>
    </Pressable>
  );
}

function ManagementCard({ icon, title, description, onPress, darkMode }: { icon: string; title: string; description: string; onPress: () => void; darkMode: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.managementCard, darkMode&&{backgroundColor:"#102438",borderColor:"#2B4B61"}, pressed && s.pressed]}>
      <View style={s.managementIcon}><Text style={s.managementIconText}>{icon}</Text></View>
      <Text style={[s.managementTitle,darkMode&&{color:"#F4F7FA"}]}>{title}</Text>
      <Text style={[s.managementDescription,darkMode&&{color:"#C1CED8"}]}>{description}</Text>
    </Pressable>
  );
}


type BusinessRow = {
  shop_id: string;
  business_name: string;
  created_at: string;
  member_count: number;
  plan_code: string;
  subscription_status: string;
  expires_at: string | null;
  total_count: number;
};

function BusinessDirectory({ onBack, darkMode, language }: { onBack: () => void; darkMode: boolean; language: "sw" | "en" }) {
  const tr = (sw: string, en: string) => language === "sw" ? sw : en;
  const [rows, setRows] = useState<BusinessRow[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [total, setTotal] = useState(0);

  const loadBusinesses = useCallback(async (term = "") => {
    if (!supabase) {
      setError(tr("Supabase haijaunganishwa.", "Supabase is not connected."));
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const { data, error: rpcError } = await supabase.rpc("get_platform_businesses", {
      p_search: term.trim() || null,
      p_limit: 100,
      p_offset: 0
    });
    if (rpcError) {
      setRows([]);
      setTotal(0);
      setError(tr("Imeshindikana kupata biashara: ", "Could not load businesses: ") + rpcError.message);
    } else {
      const result = (data ?? []) as BusinessRow[];
      setRows(result);
      setTotal(result.length ? Number(result[0].total_count) : 0);
    }
    setLoading(false);
  }, [language]);

  useEffect(() => { void loadBusinesses(""); }, [loadBusinesses]);

  return (
    <View style={[s.directory,darkMode&&{backgroundColor:"#081522"}]}>
      <Pressable onPress={onBack} style={s.backButton}><Text style={s.backText}>{tr("‹  Rudi Platform Overview", "‹  Back to Platform Overview")}</Text></Pressable>
      <Text style={s.sectionEyebrow}>{tr("ORODHA YA JUKWAA", "PLATFORM DIRECTORY")}</Text>
      <Text style={s.sectionTitle}>{tr("Biashara Zote", "All Businesses")}</Text>
      <Text style={s.sectionCopy}>{tr("Orodha ya biashara zilizosajiliwa kwenye GUNX SMART BUSINESS. Taarifa hizi zinapatikana kwa akaunti ya Super Admin pekee.", "List of businesses registered on GUNX SMART BUSINESS. This information is available to Super Admin accounts only.")}</Text>
      <View style={s.searchRow}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={tr("Tafuta jina la biashara", "Search business name")}
          placeholderTextColor="#526A7E"
          autoCapitalize="none"
          style={s.searchInput}
          onSubmitEditing={() => void loadBusinesses(search)}
          returnKeyType="search"
        />
        <Pressable onPress={() => void loadBusinesses(search)} style={s.searchButton}><Text style={s.searchButtonText}>{tr("TAFUTA", "SEARCH")}</Text></Pressable>
      </View>
      <View style={s.directorySummary}>
        <Text style={s.directorySummaryLabel}>{tr("BIASHARA ZILIZOPATIKANA", "BUSINESSES FOUND")}</Text>
        <Text style={s.directorySummaryValue}>{total.toLocaleString("en-US")}</Text>
        <Text style={s.directorySummaryHint}>{tr("Inaonyesha hadi biashara 100 kwa ukurasa.", "Showing up to 100 businesses per page.")}</Text>
      </View>
      {loading && <View style={s.loading}><ActivityIndicator color="#42D6A0"/><Text style={s.loadingText}>{tr("Inapakia orodha ya biashara...", "Loading business directory...")}</Text></View>}
      {!!error && <View style={s.errorBox}><Text style={s.errorText}>{error}</Text></View>}
      {!loading && !error && rows.length === 0 && <View style={s.emptyBox}><Text style={s.emptyTitle}>{tr("Hakuna biashara iliyopatikana", "No businesses found")}</Text><Text style={s.managementDescription}>{tr("Biashara mpya zitaonekana hapa baada ya kusajiliwa.", "New businesses will appear here after registration.")}</Text></View>}
      {rows.map((business) => (
        <View key={business.shop_id} style={[s.businessCard,darkMode&&{backgroundColor:"#102438",borderColor:"#2B4B61"}]}>
          <View style={s.businessHeading}>
            <View style={s.businessIcon}><Text style={s.businessIconText}>▣</Text></View>
            <View style={s.businessIdentity}>
              <Text style={[s.businessName,darkMode&&{color:"#F4F7FA"}]}>{business.business_name}</Text>
            </View>
          </View>
          <View style={s.businessMeta}>
            <View style={s.metaItem}><Text style={s.metaLabel}>{tr("MPANGO", "PLAN")}</Text><Text style={s.metaValue}>{business.plan_code.toUpperCase()}</Text></View>
            <View style={s.metaItem}><Text style={s.metaLabel}>{tr("USAJILI", "SUBSCRIPTION")}</Text><Text style={s.metaValue}>{business.subscription_status.toUpperCase()}</Text></View>
            <View style={s.metaItem}><Text style={s.metaLabel}>{tr("WANACHAMA", "MEMBERS")}</Text><Text style={s.metaValue}>{Number(business.member_count).toLocaleString("en-US")}</Text></View>
          </View>
          <Text style={s.businessDate}>{tr("Imesajiliwa:", "Registered:")} {new Date(business.created_at).toLocaleDateString(language === "sw" ? "sw-TZ" : "en-GB")}</Text>
          <Text style={s.businessId}>ID: {business.shop_id}</Text>
        </View>
      ))}
      <Pressable onPress={() => void loadBusinesses(search)} style={s.refresh}><Text style={s.refreshText}>{tr("↻  Sasisha orodha ya biashara", "↻  Refresh business directory")}</Text></Pressable>
      <Text style={s.footerNote}>{tr("Kwa sasa ukurasa huu ni wa kutazama na kutafuta. Kusimamisha au kufuta biashara kutahitaji status workflow, audit log na uthibitisho wa ziada wa kiusalama.", "This page currently supports viewing and searching only. Suspending or deleting a business will require a status workflow, audit log, and additional security confirmation.")}</Text>
    </View>
  );
}


type ModulePageData = {
  icon: string;
  title: string;
  subtitle: string;
  status: string;
  sections: { heading: string; body: string; items: string[] }[];
};

const MODULE_PAGES: Record<string, ModulePageData> = {
  Users: {
    icon: "👥", title: "Usimamizi wa Watumiaji",
    subtitle: "Akaunti za jukwaa, idadi ya biashara zinazohusishwa na majukumu.",
    status: "Orodha inaonyesha User ID, idadi ya biashara, majukumu na tarehe ya usajili pekee. Email, simu na rekodi binafsi za biashara hazionyeshwi.",
    sections: [
      { heading: "Usimamizi wa akaunti", body: "Hapa ndipo Super Admin ataangalia watumiaji wa jukwaa kwa ujumla.", items: ["Tafuta kwa User ID pale inapohitajika", "Angalia idadi ya biashara zinazohusishwa na majukumu", "Angalia tarehe ya usajili bila kufungua data binafsi ya tenant"] },
      { heading: "Majukumu na ruhusa", body: "Majukumu ya biashara yanabaki ndani ya biashara husika; ruhusa za Super Admin ni za jukwaa zima.", items: ["Business Owner", "Manager", "Cashier", "Stockkeeper", "Platform Super Admin"] }
    ]
  },
  Subscriptions: {
    icon: "🛡️", title: "Vifurushi na Usajili",
    subtitle: "Dhibiti mipango ya Free na Pro, muda wa usajili na uthibitishaji wa malipo.",
    status: "Muhtasari unaonyesha biashara, provider, kiasi, status na tarehe ya ombi pekee. Kuthibitisha au kukataa malipo kutahitaji utaratibu salama wa uhakiki na audit trail.",
    sections: [
      { heading: "Mipango ya huduma", body: "Muhtasari wa vifurushi vinavyotumika kwenye GUNX SMART BUSINESS.", items: ["FREE — matumizi ya msingi kulingana na mipaka ya mpango", "PRO — huduma za ziada kwa usajili unaotumika", "Usajili ulioisha muda hurudi Free bila kufuta data ya biashara"] },
      { heading: "Uthibitishaji wa malipo", body: "Malipo ya Pro yanahitaji kuhakikiwa kabla ya kuwasha huduma.", items: ["M-Pesa, HaloPesa, Mixx, Airtel Money au Benki", "Kiasi kinachotarajiwa: TZS 5,000", "Hali za ombi: Pending, Verified au Rejected"] }
    ]
  },
  Settings: {
    icon: "⚙️", title: "Mipangilio ya Mfumo",
    subtitle: "Vigezo vya jukwaa zima na usanidi wa GUNX SMART BUSINESS.",
    status: "Mipangilio nyeti haibadilishwi kutoka ukurasa huu bado. Inahitaji jedwali la platform settings, uthibitishaji wa Super Admin na kumbukumbu ya kila badiliko.",
    sections: [
      { heading: "Mipangilio ya msingi", body: "Vigezo vilivyowekwa kwa mfumo kwa sasa.", items: ["Sarafu ya biashara: TZS", "Saa za mfumo: Africa/Dar_es_Salaam", "Lugha ya kiolesura: Kiswahili / English"] },
      { heading: "Udhibiti wa jukwaa", body: "Mabadiliko haya yatahitaji kuhifadhiwa kwa usalama na kufuatiliwa.", items: ["Mipaka ya mpango wa Free na Pro", "Matengenezo ya mfumo na matoleo", "Mipangilio ya arifa na mawasiliano"] }
    ]
  },
  Security: {
    icon: "🔐", title: "Mlinzi wa Usalama",
    subtitle: "Ufuatiliaji wa uingiaji, ruhusa, matukio na usalama wa tenant.",
    status: "RLS na jedwali la platform_admins vipo. Jedwali maalum la audit/security events halijaonekana kwenye schema ya sasa; kwa hiyo hakuna historia ya matukio itakayobuniwa.",
    sections: [
      { heading: "Ulinzi wa data", body: "Msingi wa usalama unaotumika kwenye mfumo.", items: ["Row Level Security imewashwa kwenye jedwali za biashara", "Biashara zinatenganishwa kwa shop_id", "Vitendo vya Super Admin vinapaswa kuthibitisha platform_admins"] },
      { heading: "Kumbukumbu za usalama", body: "Audit trail itaonyesha nani alifanya nini, lini na kwa akaunti gani.", items: ["Majaribio ya kuingia na kutoka", "Mabadiliko ya majukumu na usajili", "Vitendo vya uthibitishaji wa malipo", "Tahadhari za matumizi yasiyo ya kawaida"] }
    ]
  },
  Reports: {
    icon: "📄", title: "Ripoti za Jukwaa",
    subtitle: "Ukuaji wa biashara, watumiaji, usajili, matumizi na mapato.",
    status: "Takwimu za biashara na watumiaji zinapatikana kupitia get_platform_metrics. Ripoti za mapato halisi na matumizi ya jukwaa zitaonyesha data baada ya ledger ya mapato kuunganishwa.",
    sections: [
      { heading: "Ripoti zinazolengwa", body: "Ripoti za jumla za jukwaa kwa mmiliki wa GUNX.", items: ["Ukuaji wa biashara zilizosajiliwa", "Watumiaji wapya na watumiaji hai", "Idadi ya installations kwa siku 7 na siku 30", "Muhtasari wa usajili wa Free na Pro"] },
      { heading: "Ripoti za fedha", body: "Mapato yatahesabiwa kutokana na malipo yaliyothibitishwa pekee.", items: ["Mapato ya Pro yaliyothibitishwa", "Malipo yanayosubiri uhakiki", "Marejesho na marekebisho ya fedha", "Export ya PDF na CSV baada ya ledger kuunganishwa"] }
    ]
  },
  Revenue: {
    icon: "📈", title: "Mapato ya Jukwaa",
    subtitle: "Mapato ya usajili wa GUNX PRO na malipo yaliyothibitishwa.",
    status: "Mapato halisi bado hayajaunganishwa na ledger ya platform. Mfumo hautachukulia maombi ya malipo yanayosubiri kuwa mapato yaliyopokelewa.",
    sections: [
      { heading: "Vyanzo vya mapato", body: "Mapato ya jukwaa yatatokana na huduma za kulipia.", items: ["Usajili wa GUNX PRO", "Malipo yaliyothibitishwa tu", "Muhtasari wa provider na malipo yaliyothibitishwa; transaction reference kamili haionyeshwi"] },
      { heading: "Udhibiti wa fedha", body: "Kila uthibitisho au marekebisho lazima yawe na kumbukumbu.", items: ["Jumla ya mapato kwa siku, mwezi na mwaka", "Malipo yanayosubiri na yaliyokataliwa", "Historia ya uthibitishaji wa malipo"] }
    ]
  },
  Health: {
    icon: "🛡️", title: "Afya na Ufanisi wa Mfumo",
    subtitle: "Hali ya huduma, database, API na upatikanaji wa jukwaa.",
    status: "Asilimia ya uptime haiwezi kuonyeshwa bila health-check monitoring yenye vipimo vya muda. Namba ya kubuni haitaonyeshwa.",
    sections: [
      { heading: "Vipimo vya ufuatiliaji", body: "Vipimo vinavyohitajika ili kutoa hali sahihi ya mfumo.", items: ["API availability na response time", "Database connectivity na latency", "Makosa ya server na edge functions", "Uptime kwa saa 24, siku 7 na siku 30"] },
      { heading: "Matukio ya mfumo", body: "Matukio yatapangwa kwa kiwango cha athari.", items: ["Operational", "Warning", "Critical", "Resolved"] }
    ]
  },
  Account: {
    icon: "♙", title: "Akaunti ya Super Admin",
    subtitle: "Wasifu wa mmiliki na mamlaka ya usimamizi wa jukwaa.",
    status: "Akaunti hii inatambuliwa kupitia uthibitisho wa platform_admins. Mabadiliko ya wasifu na usalama wa session yataunganishwa kwenye hatua inayofuata.",
    sections: [
      { heading: "Mamlaka ya akaunti", body: "Super Admin ana uwezo wa kusimamia jukwaa zima, si tenant moja tu.", items: ["Muhtasari wa idadi ya biashara na hali za usajili", "Watumiaji na majukumu ya jukwaa bila data binafsi za tenant", "Usajili, mipango na malipo", "Ripoti na usalama wa mfumo"] },
      { heading: "Usalama wa akaunti", body: "Vitendo nyeti vitahitaji uthibitisho wa ziada.", items: ["Uthibitishaji wa akaunti", "Usimamizi wa session na vifaa", "Historia ya mabadiliko ya akaunti"] }
    ]
  },
  Notifications: {
    icon: "🔔", title: "Kituo cha Arifa",
    subtitle: "Arifa muhimu za biashara, usajili, malipo na afya ya mfumo.",
    status: "Huduma ya kuhifadhi na kusambaza arifa bado haijaunganishwa. Kituo hiki hakitaonyesha arifa za kubuni.",
    sections: [
      { heading: "Aina za arifa", body: "Arifa zitapangwa kwa umuhimu na chanzo.", items: ["Maombi mapya ya usajili wa Pro", "Biashara au watumiaji wapya", "Tahadhari za usalama", "Matatizo ya huduma au database"] },
      { heading: "Udhibiti wa arifa", body: "Super Admin ataweza kuchuja na kufuatilia arifa.", items: ["Zote", "Hazijasomwa", "Muhimu", "Zilizofungwa"] }
    ]
  }
};


const PLATFORM_EN: Record<string, string> = {
  "Usimamizi wa Watumiaji": "User Management",
  "Akaunti za jukwaa, idadi ya biashara zinazohusishwa na majukumu.": "Platform accounts, associated business counts, and roles.",
  "Orodha inaonyesha User ID, idadi ya biashara, majukumu na tarehe ya usajili pekee. Email, simu na rekodi binafsi za biashara hazionyeshwi.": "The list shows only User ID, associated business count, roles, and registration date. Email addresses, phone numbers, and private business records are not displayed.",
  "Usimamizi wa akaunti": "Account Management",
  "Hapa ndipo Super Admin ataangalia watumiaji wa jukwaa kwa ujumla.": "This is where the Super Admin can review platform users at an aggregate level.",
  "Tafuta kwa User ID pale inapohitajika": "Search by User ID when necessary",
  "Angalia idadi ya biashara zinazohusishwa na majukumu": "View associated business counts and roles",
  "Angalia tarehe ya usajili bila kufungua data binafsi ya tenant": "View registration dates without opening private tenant data",
  "Majukumu na ruhusa": "Roles and Permissions",
  "Majukumu ya biashara yanabaki ndani ya biashara husika; ruhusa za Super Admin ni za jukwaa zima.": "Business roles remain within each business; Super Admin permissions apply to the platform as a whole.",
  "Vifurushi na Usajili": "Plans and Subscriptions",
  "Dhibiti mipango ya Free na Pro, muda wa usajili na uthibitishaji wa malipo.": "Manage Free and Pro plans, subscription periods, and payment verification.",
  "Muhtasari unaonyesha biashara, provider, kiasi, status na tarehe ya ombi pekee. Kuthibitisha au kukataa malipo kutahitaji utaratibu salama wa uhakiki na audit trail.": "The overview shows only the business, provider, amount, status, and request date. Verifying or rejecting payments requires a secure review process and an audit trail.",
  "Mipango ya huduma": "Service Plans",
  "Muhtasari wa vifurushi vinavyotumika kwenye GUNX SMART BUSINESS.": "Overview of plans available in GUNX SMART BUSINESS.",
  "FREE — matumizi ya msingi kulingana na mipaka ya mpango": "FREE — essential features within plan limits",
  "PRO — huduma za ziada kwa usajili unaotumika": "PRO — additional features with an active subscription",
  "Usajili ulioisha muda hurudi Free bila kufuta data ya biashara": "Expired subscriptions revert to Free without deleting business data",
  "Uthibitishaji wa malipo": "Payment Verification",
  "Malipo ya Pro yanahitaji kuhakikiwa kabla ya kuwasha huduma.": "Pro payments must be verified before the service is activated.",
  "Kiasi kinachotarajiwa: TZS 5,000": "Expected amount: TZS 5,000",
  "Hali za ombi: Pending, Verified au Rejected": "Request statuses: Pending, Verified, or Rejected",
  "Mipangilio ya Mfumo": "System Settings",
  "Vigezo vya jukwaa zima na usanidi wa GUNX SMART BUSINESS.": "Platform-wide settings and GUNX SMART BUSINESS configuration.",
  "Mipangilio nyeti haibadilishwi kutoka ukurasa huu bado. Inahitaji jedwali la platform settings, uthibitishaji wa Super Admin na kumbukumbu ya kila badiliko.": "Sensitive settings cannot yet be changed from this page. This requires a platform settings table, Super Admin verification, and a record of every change.",
  "Mipangilio ya msingi": "Basic Settings",
  "Vigezo vilivyowekwa kwa mfumo kwa sasa.": "Current system-wide configuration.",
  "Sarafu ya biashara: TZS": "Business currency: TZS",
  "Saa za mfumo: Africa/Dar_es_Salaam": "System time zone: Africa/Dar_es_Salaam",
  "Lugha ya kiolesura: Kiswahili / English": "Interface language: Swahili / English",
  "Udhibiti wa jukwaa": "Platform Controls",
  "Mabadiliko haya yatahitaji kuhifadhiwa kwa usalama na kufuatiliwa.": "These changes must be stored securely and audited.",
  "Mipaka ya mpango wa Free na Pro": "Free and Pro plan limits",
  "Matengenezo ya mfumo na matoleo": "System maintenance and releases",
  "Mipangilio ya arifa na mawasiliano": "Notification and communication settings",
  "Mlinzi wa Usalama": "Security Center",
  "Ufuatiliaji wa uingiaji, ruhusa, matukio na usalama wa tenant.": "Monitoring sign-ins, permissions, events, and tenant security.",
  "RLS na jedwali la platform_admins vipo. Jedwali maalum la audit/security events halijaonekana kwenye schema ya sasa; kwa hiyo hakuna historia ya matukio itakayobuniwa.": "RLS and the platform_admins table exist. A dedicated audit/security events table has not been found in the current schema, so no event history will be fabricated.",
  "Ulinzi wa data": "Data Protection",
  "Msingi wa usalama unaotumika kwenye mfumo.": "Security foundations currently used by the system.",
  "Row Level Security imewashwa kwenye jedwali za biashara": "Row Level Security is enabled on business tables",
  "Biashara zinatenganishwa kwa shop_id": "Businesses are isolated by shop_id",
  "Vitendo vya Super Admin vinapaswa kuthibitisha platform_admins": "Super Admin actions must verify platform_admins",
  "Kumbukumbu za usalama": "Security Audit Log",
  "Audit trail itaonyesha nani alifanya nini, lini na kwa akaunti gani.": "The audit trail will show who did what, when, and under which account.",
  "Majaribio ya kuingia na kutoka": "Sign-in and sign-out attempts",
  "Mabadiliko ya majukumu na usajili": "Role and subscription changes",
  "Vitendo vya uthibitishaji wa malipo": "Payment verification actions",
  "Tahadhari za matumizi yasiyo ya kawaida": "Unusual activity alerts",
  "Ripoti za Jukwaa": "Platform Reports",
  "Ukuaji wa biashara, watumiaji, usajili, matumizi na mapato.": "Business growth, users, subscriptions, usage, and revenue.",
  "Takwimu za biashara na watumiaji zinapatikana kupitia get_platform_metrics. Ripoti za mapato halisi na matumizi ya jukwaa zitaonyesha data baada ya ledger ya mapato kuunganishwa.": "Business and user metrics are available through get_platform_metrics. Actual platform revenue and expense reports will show data once the revenue ledger is connected.",
  "Ripoti zinazolengwa": "Planned Reports",
  "Ripoti za jumla za jukwaa kwa mmiliki wa GUNX.": "Platform-wide reports for the GUNX owner.",
  "Ukuaji wa biashara zilizosajiliwa": "Registered business growth",
  "Watumiaji wapya na watumiaji hai": "New and active users",
  "Idadi ya installations kwa siku 7 na siku 30": "Installations over 7-day and 30-day periods",
  "Muhtasari wa usajili wa Free na Pro": "Free and Pro subscription overview",
  "Ripoti za fedha": "Financial Reports",
  "Mapato yatahesabiwa kutokana na malipo yaliyothibitishwa pekee.": "Revenue will be calculated from verified payments only.",
  "Mapato ya Pro yaliyothibitishwa": "Verified Pro revenue",
  "Malipo yanayosubiri uhakiki": "Payments awaiting verification",
  "Marejesho na marekebisho ya fedha": "Refunds and financial adjustments",
  "Export ya PDF na CSV baada ya ledger kuunganishwa": "PDF and CSV exports after the ledger is connected",
  "Mapato ya Jukwaa": "Platform Revenue",
  "Mapato ya usajili wa GUNX PRO na malipo yaliyothibitishwa.": "GUNX PRO subscription revenue and verified payments.",
  "Mapato halisi bado hayajaunganishwa na ledger ya platform. Mfumo hautachukulia maombi ya malipo yanayosubiri kuwa mapato yaliyopokelewa.": "Actual revenue is not yet connected to the platform ledger. Pending payment requests will not be treated as received revenue.",
  "Vyanzo vya mapato": "Revenue Sources",
  "Mapato ya jukwaa yatatokana na huduma za kulipia.": "Platform revenue will come from paid services.",
  "Usajili wa GUNX PRO": "GUNX PRO subscriptions",
  "Malipo yaliyothibitishwa tu": "Verified payments only",
  "Muhtasari wa provider na malipo yaliyothibitishwa; transaction reference kamili haionyeshwi": "Verified payment and provider summaries; full transaction references are not displayed",
  "Udhibiti wa fedha": "Financial Controls",
  "Kila uthibitisho au marekebisho lazima yawe na kumbukumbu.": "Every verification or adjustment must be recorded.",
  "Jumla ya mapato kwa siku, mwezi na mwaka": "Daily, monthly, and annual revenue totals",
  "Malipo yanayosubiri na yaliyokataliwa": "Pending and rejected payments",
  "Historia ya uthibitishaji wa malipo": "Payment verification history",
  "Afya na Ufanisi wa Mfumo": "System Health and Performance",
  "Hali ya huduma, database, API na upatikanaji wa jukwaa.": "Service, database, API, and platform availability status.",
  "Asilimia ya uptime haiwezi kuonyeshwa bila health-check monitoring yenye vipimo vya muda. Namba ya kubuni haitaonyeshwa.": "Uptime percentage cannot be shown without health-check monitoring with timestamped measurements. No fabricated figures will be displayed.",
  "Vipimo vya ufuatiliaji": "Monitoring Metrics",
  "Vipimo vinavyohitajika ili kutoa hali sahihi ya mfumo.": "Measurements required to report system status accurately.",
  "API availability na response time": "API availability and response time",
  "Database connectivity na latency": "Database connectivity and latency",
  "Makosa ya server na edge functions": "Server and edge function errors",
  "Uptime kwa saa 24, siku 7 na siku 30": "Uptime over 24 hours, 7 days, and 30 days",
  "Matukio ya mfumo": "System Events",
  "Matukio yatapangwa kwa kiwango cha athari.": "Events will be categorized by severity.",
  "Akaunti ya Super Admin": "Super Admin Account",
  "Wasifu wa mmiliki na mamlaka ya usimamizi wa jukwaa.": "Owner profile and platform administration privileges.",
  "Akaunti hii inatambuliwa kupitia uthibitisho wa platform_admins. Mabadiliko ya wasifu na usalama wa session yataunganishwa kwenye hatua inayofuata.": "This account is recognized through platform_admins verification. Profile changes and session security will be connected in a later phase.",
  "Mamlaka ya akaunti": "Account Privileges",
  "Super Admin ana uwezo wa kusimamia jukwaa zima, si tenant moja tu.": "The Super Admin can manage the entire platform, not an individual tenant.",
  "Muhtasari wa idadi ya biashara na hali za usajili": "Business counts and subscription status overview",
  "Watumiaji na majukumu ya jukwaa bila data binafsi za tenant": "Platform users and roles without private tenant data",
  "Usajili, mipango na malipo": "Subscriptions, plans, and payments",
  "Ripoti na usalama wa mfumo": "Reports and system security",
  "Usalama wa akaunti": "Account Security",
  "Vitendo nyeti vitahitaji uthibitisho wa ziada.": "Sensitive actions will require additional verification.",
  "Uthibitishaji wa akaunti": "Account verification",
  "Usimamizi wa session na vifaa": "Session and device management",
  "Historia ya mabadiliko ya akaunti": "Account change history",
  "Kituo cha Arifa": "Notification Center",
  "Arifa muhimu za biashara, usajili, malipo na afya ya mfumo.": "Important business, subscription, payment, and system health notifications.",
  "Huduma ya kuhifadhi na kusambaza arifa bado haijaunganishwa. Kituo hiki hakitaonyesha arifa za kubuni.": "Notification storage and delivery are not yet connected. This center will not display fabricated notifications.",
  "Aina za arifa": "Notification Types",
  "Arifa zitapangwa kwa umuhimu na chanzo.": "Notifications will be organized by severity and source.",
  "Maombi mapya ya usajili wa Pro": "New Pro subscription requests",
  "Biashara au watumiaji wapya": "New businesses or users",
  "Tahadhari za usalama": "Security alerts",
  "Matatizo ya huduma au database": "Service or database issues",
  "Udhibiti wa arifa": "Notification Controls",
  "Super Admin ataweza kuchuja na kufuatilia arifa.": "The Super Admin will be able to filter and track notifications.",
  "Hazijasomwa": "Unread",
  "Zilizofungwa": "Archived"
};
const platformText = (value: string, language: "sw" | "en") => language === "sw" ? value : (PLATFORM_EN[value] ?? value);

type PlatformUserRow = { user_id:string; created_at:string; shop_count:number; roles:string[]; total_count:number };
type PlatformPaymentRow = { request_id:string; shop_id:string; business_name:string; provider:string; amount_tzs:number; status:string; submitted_at:string; verified_at:string|null; total_count:number };
type PlatformSettingRow = { key:string; value:any; description:string|null; updated_at:string; updated_by:string|null };
type PlatformAuditRow = { id:string; actor_id:string|null; action:string; target_type:string; target_id:string|null; metadata:any; created_at:string };
type PlatformNotificationRow = { id:string; title:string; message:string; severity:string; source:string; read_at:string|null; created_at:string };
type PlatformHealthRow = { id:string; service:string; status:string; response_time_ms:number|null; details:any; checked_at:string };

function ModulePage({ moduleKey, metrics, onBack, darkMode, language, onLanguageChange }: { moduleKey: string; metrics: Metrics | null; onBack: () => void; darkMode: boolean; language: "sw" | "en"; onLanguageChange?: (language: "sw" | "en") => void }) {
  const tr = (sw: string, en: string) => language === "sw" ? sw : en;
  const page = MODULE_PAGES[moduleKey];
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [users,setUsers]=useState<PlatformUserRow[]>([]);
  const [payments,setPayments]=useState<PlatformPaymentRow[]>([]);
  const [subscriptionMetrics,setSubscriptionMetrics]=useState<any>(null);
  const [settings,setSettings]=useState<PlatformSettingRow[]>([]);
  const [audit,setAudit]=useState<PlatformAuditRow[]>([]);
  const [notifications,setNotifications]=useState<PlatformNotificationRow[]>([]);
  const [health,setHealth]=useState<PlatformHealthRow[]>([]);
  const [userSearch,setUserSearch]=useState("");
  const [settingDrafts,setSettingDrafts]=useState<Record<string,string>>({});
  const selectedLanguage = language;
  const chooseLanguage=(nextLanguage:"sw"|"en")=>{ onLanguageChange?.(nextLanguage); };
  const loadPage = async () => {
    if (!supabase) { setError(tr("Supabase haijaunganishwa.", "Supabase is not connected.")); return; }
    setBusy(true); setError("");
    try {
      if (moduleKey === "Users") {
        const {data,error:err}=await supabase.rpc("get_platform_admin_users",{p_search:userSearch.trim()||null,p_limit:100,p_offset:0});
        if(err) throw err;
        setUsers((data??[]) as PlatformUserRow[]);
      } else if (moduleKey === "Subscriptions" || moduleKey === "Revenue" || moduleKey === "Reports") {
        const [stats,pay]=await Promise.all([
          supabase.rpc("get_platform_subscription_metrics"),
          supabase.rpc("get_platform_payment_requests",{p_status:null,p_limit:100,p_offset:0})
        ]);
        if(stats.error) throw stats.error;
        if(pay.error) throw pay.error;
        setSubscriptionMetrics(stats.data);
        setPayments((pay.data??[]) as PlatformPaymentRow[]);
      } else if (moduleKey === "Settings") {
        const {data,error:err}=await supabase.rpc("get_platform_settings");
        if(err) throw err;
        const rows=(data??[]) as PlatformSettingRow[];
        setSettings(rows);
        setSettingDrafts(Object.fromEntries(rows.map(row=>[row.key,JSON.stringify(row.value)])));
      } else if (moduleKey === "Security") {
        const {data,error:err}=await supabase.rpc("get_platform_audit_logs",{p_limit:50});
        if(err) throw err; setAudit((data??[]) as PlatformAuditRow[]);
      } else if (moduleKey === "Notifications") {
        const {data,error:err}=await supabase.rpc("get_platform_notifications",{p_limit:50});
        if(err) throw err; setNotifications((data??[]) as PlatformNotificationRow[]);
      } else if (moduleKey === "Health") {
        const {data,error:err}=await supabase.rpc("get_platform_health_checks",{p_limit:50});
        if(err) throw err; setHealth((data??[]) as PlatformHealthRow[]);
      }
    } catch(e:any) { setError(e?.message || tr("Imeshindikana kupakia taarifa.", "Could not load information.")); }
    finally { setBusy(false); }
  };

  useEffect(()=>{ void loadPage(); },[moduleKey]);

  const saveSetting = async (key:string) => {
    if(!supabase) return;
    setBusy(true); setError("");
    try {
      const raw=settingDrafts[key]??"";
      let parsed:any;
      try { parsed=JSON.parse(raw); } catch { parsed=raw; }
      const {error:err}=await supabase.rpc("save_platform_setting",{p_key:key,p_value:parsed,p_description:null});
      if(err) throw err;
      await loadPage();
    } catch(e:any) { setError(e?.message || tr("Mipangilio haijahifadhiwa.", "Settings were not saved.")); }
    finally { setBusy(false); }
  };

  const markRead = async (id:string) => {
    if(!supabase) return;
    const {error:err}=await supabase.rpc("mark_platform_notification_read",{p_notification_id:id});
    if(err) setError(err.message); else setNotifications(rows=>rows.map(row=>row.id===id?{...row,read_at:new Date().toISOString()}:row));
  };

  if (!page) return null;

    const money=(value:number)=>"TZS "+Number(value||0).toLocaleString("en-US");
  return (
    <View style={[s.modulePage,darkMode&&{backgroundColor:"#081522"}]}>
      <Pressable onPress={onBack} style={s.backButton}><Text style={s.backText}>{tr("‹  Rudi Dashboard", "‹  Back to Dashboard")}</Text></Pressable>
      <View style={[s.moduleHero,darkMode&&{backgroundColor:"#102438",borderColor:"#2B4B61"}]}>
        <View style={s.moduleHeroIcon}><Text style={s.moduleHeroIconText}>{page.icon}</Text></View>
        <Text style={s.moduleEyebrow}>GUNX SMART BUSINESS · {tr("MSIMAMIZI MKUU", "SUPER ADMIN")}</Text>
        <Text style={[s.moduleTitle,darkMode&&{color:"#F4F7FA"}]}>{platformText(page.title, language)}</Text>
        <Text style={[s.moduleSubtitle,darkMode&&{color:"#C1CED8"}]}>{platformText(page.subtitle, language)}</Text>
      </View>
      {busy && <View style={s.loading}><ActivityIndicator color="#176B56"/><Text style={s.loadingText}>{tr("Inapakia taarifa halisi...", "Loading live information...")}</Text></View>}
      {!!error && <View style={s.errorBox}><Text style={s.errorText}>{error}</Text></View>}

      {moduleKey==="Users" && <>
        <View style={s.dataToolbar}>
          <TextInput value={userSearch} onChangeText={setUserSearch} placeholder={tr("Tafuta kwa User ID", "Search by User ID")} placeholderTextColor="#526A7E" style={s.searchInput} autoCapitalize="none"/>
          <Pressable onPress={()=>void loadPage()} style={s.searchButton}><Text style={s.searchButtonText}>{tr("TAFUTA", "SEARCH")}</Text></Pressable>
        </View>
        <Text style={s.dataCount}>{tr("Watumiaji:", "Users:")} {users.length ? Number(users[0].total_count).toLocaleString("en-US") : "0"}</Text>
        {users.map(user=><View key={user.user_id} style={s.dataCard}>
          <Text style={s.dataTitle}>{tr("Akaunti ya mtumiaji", "User Account")}</Text>
          <View style={s.dataMetaRow}><Text style={s.dataMeta}>{tr("Biashara:", "Businesses:")} {user.shop_count}</Text><Text style={s.dataMeta}>{tr("Majukumu:", "Roles:")} {user.roles?.join(", ")||tr("Hakuna", "None")}</Text></View>
          <Text style={s.dataSub}>{tr("Amesajiliwa:", "Registered:")} {new Date(user.created_at).toLocaleDateString(language === "sw" ? "sw-TZ" : "en-GB")}</Text>
        </View>)}
        {!busy&&users.length===0&&<View style={s.emptyBox}><Text style={s.emptyTitle}>{tr("Hakuna mtumiaji aliyepatikana", "No users found")}</Text></View>}
      </>}

      {(moduleKey==="Subscriptions"||moduleKey==="Revenue"||moduleKey==="Reports") && <>
        <View style={s.moduleMetrics}>
          <View style={s.moduleMetric}><Text style={s.moduleMetricValue}>{subscriptionMetrics?.total_subscriptions??"—"}</Text><Text style={s.moduleMetricLabel}>{tr("Usajili", "Subscriptions")}</Text></View>
          <View style={s.moduleMetric}><Text style={s.moduleMetricValue}>{subscriptionMetrics?.active_pro??"—"}</Text><Text style={s.moduleMetricLabel}>{tr("PRO hai", "Active PRO")}</Text></View>
          <View style={s.moduleMetric}><Text style={s.moduleMetricValue}>{subscriptionMetrics?.pending_payments??"—"}</Text><Text style={s.moduleMetricLabel}>{tr("Malipo pending", "Pending Payments")}</Text></View>
        </View>
        <View style={s.dataCard}>
          <Text style={s.dataSub}>{tr("MAPATO YALIYOTHIBITISHWA PEKEE", "VERIFIED REVENUE ONLY")}</Text>
          <Text style={s.revenueValue}>{money(subscriptionMetrics?.verified_revenue_tzs??0)}</Text>
          <Text style={s.dataSub}>{tr("Malipo yaliyothibitishwa:", "Verified payments:")} {subscriptionMetrics?.verified_payments??0} · {tr("Yaliyokataliwa:", "Rejected:")} {subscriptionMetrics?.rejected_payments??0}</Text>
        </View>
        <Text style={s.dataSectionTitle}>{tr("Maombi ya malipo ya PRO", "PRO Payment Requests")}</Text>
        {payments.map(payment=><View key={payment.request_id} style={s.dataCard}>
          <View style={s.dataMetaRow}><Text style={s.dataTitle}>{payment.business_name}</Text><Text style={[s.statusPill,payment.status==="verified"?s.statusGood:payment.status==="rejected"?s.statusBad:s.statusPending]}>{payment.status.toUpperCase()}</Text></View>
          <Text style={s.dataSub}>{tr("Njia ya malipo:", "Payment method:")} {payment.provider.toUpperCase()}</Text>
          <Text style={s.dataTitle}>{money(payment.amount_tzs)}</Text>
          <Text style={s.dataSub}>{tr("Tarehe ya ombi:", "Request date:")} {new Date(payment.submitted_at).toLocaleString(language === "sw" ? "sw-TZ" : "en-GB")}</Text>
        </View>)}
        {!busy&&payments.length===0&&<View style={s.emptyBox}><Text style={s.emptyTitle}>{tr("Hakuna maombi ya malipo", "No payment requests")}</Text></View>}
        <Text style={s.footerNote}>{tr("Ukurasa huu unaonyesha rekodi halisi. Vitufe vya ku-verify/reject vitafunguliwa baada ya kuweka uthibitisho wa server-side na audit trail kwa kila hatua.", "This page shows live records. Verify/reject actions will be enabled after server-side authorization and an audit trail are implemented for every action.")}</Text>
      </>}

      {moduleKey==="Settings" && <>
        <View style={s.languageCard}>
          <Text style={s.languageTitle}>{tr("Badilisha Lugha", "Change Language")}</Text>
          <Text style={s.languageHint}>{tr("Chagua lugha ya kiolesura cha GUNX SMART BUSINESS.", "Choose the GUNX SMART BUSINESS interface language.")}</Text>
          {[{code:"sw" as const,title:"Kiswahili",subtitle:"Lugha ya Kiswahili",flag:"🇹🇿"},{code:"en" as const,title:"English",subtitle:"English language",flag:"🇬🇧"}].map(option=><Pressable key={option.code} accessibilityRole="radio" accessibilityState={{selected:selectedLanguage===option.code}} onPress={()=>void chooseLanguage(option.code)} style={[s.languageOption,selectedLanguage===option.code&&s.languageOptionSelected]}>
            <Text style={s.languageFlag}>{option.flag}</Text><View style={s.languageCopy}><Text style={s.languageOptionTitle}>{option.title}</Text><Text style={s.languageOptionSubtitle}>{option.subtitle}</Text></View><View style={[s.languageCheck,selectedLanguage===option.code&&s.languageCheckSelected]}>{selectedLanguage===option.code&&<Text style={s.languageCheckMark}>✓</Text>}</View>
          </Pressable>)}
          <Text style={s.languageSaved}>✓  {selectedLanguage==="sw"?"Lugha iliyochaguliwa: Kiswahili":"Selected language: English"}</Text>
        </View>
        <Text style={s.dataSectionTitle}>{tr("Mipangilio iliyohifadhiwa", "Saved Settings")}</Text>
        {settings.map(setting=><View key={setting.key} style={s.dataCard}>
          <Text style={s.dataTitle}>{setting.key}</Text>
          {!!setting.description&&<Text style={s.dataSub}>{setting.description}</Text>}
          <TextInput value={settingDrafts[setting.key]??JSON.stringify(setting.value)} onChangeText={value=>setSettingDrafts(prev=>({...prev,[setting.key]:value}))} style={s.searchInput} placeholder={tr("Thamani ya JSON au maandishi", "JSON or text value")} placeholderTextColor="#526A7E" autoCapitalize="none"/>
          <Pressable onPress={()=>void saveSetting(setting.key)} style={s.searchButton}><Text style={s.searchButtonText}>{tr("HIFADHI MABADILIKO", "SAVE CHANGES")}</Text></Pressable>
          <Text style={s.dataSub}>{tr("Ilisasishwa:", "Updated:")} {new Date(setting.updated_at).toLocaleString(language === "sw" ? "sw-TZ" : "en-GB")}</Text>
        </View>)}
        {!busy&&settings.length===0&&<View style={s.emptyBox}><Text style={s.emptyTitle}>{tr("Hakuna mipangilio iliyohifadhiwa bado", "No settings have been saved yet")}</Text><Text style={s.managementDescription}>{tr("Jedwali liko tayari; funguo za mfumo zitaongezwa kwa hatua maalum baada ya kukubaliana thamani zake.", "The table is ready; system keys will be added in a dedicated step after their values are agreed.")}</Text></View>}
      </>}

      {moduleKey==="Security" && <>
        <Text style={s.dataSectionTitle}>{tr("Audit trail · Matukio 50 ya mwisho", "Audit trail · Latest 50 events")}</Text>
        {audit.map(item=><View key={item.id} style={s.dataCard}>
          <Text style={s.dataTitle}>{item.action}</Text>
          <Text style={s.dataSub}>{tr("Aina:", "Type:")} {item.target_type} · ID: {item.target_id||"—"}</Text>
          <Text style={s.dataSub}>{tr("Mtendaji:", "Actor:")} {item.actor_id||"System"} · {new Date(item.created_at).toLocaleString(language === "sw" ? "sw-TZ" : "en-GB")}</Text>
          <Text style={s.dataSub}>{JSON.stringify(item.metadata)}</Text>
        </View>)}
        {!busy&&audit.length===0&&<View style={s.emptyBox}><Text style={s.emptyTitle}>{tr("Hakuna matukio yaliyorekodiwa bado", "No events recorded yet")}</Text></View>}
      </>}

      {moduleKey==="Notifications" && <>
        <Text style={s.dataSectionTitle}>{tr("Arifa zilizohifadhiwa", "Saved Notifications")}</Text>
        {notifications.map(item=><Pressable key={item.id} onPress={()=>!item.read_at&&void markRead(item.id)} style={s.dataCard}>
          <View style={s.dataMetaRow}><Text style={s.dataTitle}>{item.title}</Text><Text style={[s.statusPill,item.severity==="critical"?s.statusBad:item.severity==="warning"?s.statusPending:s.statusGood]}>{item.severity.toUpperCase()}</Text></View>
          <Text style={s.dataSub}>{item.message}</Text>
          <Text style={s.dataSub}>{new Date(item.created_at).toLocaleString(language === "sw" ? "sw-TZ" : "en-GB")} · {item.read_at?tr("Imesomwa", "Read"):tr("Haijasomwa — gusa kuweka imesomwa", "Unread — tap to mark as read")}</Text>
        </Pressable>)}
        {!busy&&notifications.length===0&&<View style={s.emptyBox}><Text style={s.emptyTitle}>{tr("Hakuna arifa zilizohifadhiwa bado", "No notifications saved yet")}</Text></View>}
      </>}

      {moduleKey==="Health" && <>
        <Text style={s.dataSectionTitle}>{tr("Vipimo vya afya vilivyorekodiwa", "Recorded Health Checks")}</Text>
        {health.map(item=><View key={item.id} style={s.dataCard}>
          <View style={s.dataMetaRow}><Text style={s.dataTitle}>{item.service}</Text><Text style={[s.statusPill,item.status==="operational"?s.statusGood:item.status==="outage"?s.statusBad:s.statusPending]}>{item.status.toUpperCase()}</Text></View>
          <Text style={s.dataSub}>{tr("Muda wa majibu:", "Response time:")} {item.response_time_ms==null?"—":item.response_time_ms+" ms"} · {new Date(item.checked_at).toLocaleString(language === "sw" ? "sw-TZ" : "en-GB")}</Text>
          <Text style={s.dataSub}>{JSON.stringify(item.details)}</Text>
        </View>)}
        {!busy&&health.length===0&&<View style={s.emptyBox}><Text style={s.emptyTitle}>{tr("Hakuna health checks zilizorekodiwa", "No health checks recorded")}</Text><Text style={s.managementDescription}>{tr("Uptime haitabuniwa. Inahitaji monitor inayotuma vipimo kwenye jedwali hili.", "Uptime will not be fabricated. A monitor must send measurements to this table.")}</Text></View>}
      </>}

      {moduleKey==="Reports" && metrics && <View style={s.moduleMetrics}>
        <View style={s.moduleMetric}><Text style={s.moduleMetricValue}>{metrics.total_shops}</Text><Text style={s.moduleMetricLabel}>{tr("Biashara", "Businesses")}</Text></View>
        <View style={s.moduleMetric}><Text style={s.moduleMetricValue}>{metrics.registrations}</Text><Text style={s.moduleMetricLabel}>{tr("Usajili", "Registrations")}</Text></View>
        <View style={s.moduleMetric}><Text style={s.moduleMetricValue}>{metrics.active_7d}</Text><Text style={s.moduleMetricLabel}>{tr("Hai siku 7", "Active · 7 days")}</Text></View>
      </View>}

      {page.sections.map(section => (
        <View key={platformText(section.heading, language)} style={s.moduleSection}>
          <Text style={[s.moduleSectionTitle,darkMode&&{color:"#F4F7FA"}]}>{platformText(section.heading, language)}</Text>
          <Text style={[s.moduleBody,darkMode&&{color:"#C1CED8"}]}>{platformText(section.body, language)}</Text>
          {section.items.map(item => <View key={item} style={s.moduleItem}><Text style={s.moduleBullet}>✓</Text><Text style={[s.moduleItemText,darkMode&&{color:"#DCE6EF"}]}>{platformText(item, language)}</Text></View>)}
        </View>
      ))}
      <Pressable onPress={()=>void loadPage()} style={s.refresh}><Text style={s.refreshText}>{tr("↻  Sasisha taarifa", "↻ Refresh Information")}</Text></Pressable>
      <View style={s.moduleStatus}>
        <Text style={s.moduleStatusTitle}>{tr("HALI YA HUDUMA", "SERVICE STATUS")}</Text>
        <Text style={s.moduleStatusText}>{platformText(page.status, language)}</Text>
      </View>
    </View>
  );
}

export default function PlatformOwnerDashboard({ language = "sw", onLanguageChange, darkMode, onToggleTheme }: { language?: "sw" | "en"; onLanguageChange?: (language: "sw" | "en") => void; darkMode: boolean; onToggleTheme: () => void }) {
  const tr = (sw: string, en: string) => language === "sw" ? sw : en;
  const { signOut } = useShopContext();
  const [accountName, setAccountName] = useState("Super Admin");
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [subscriptionMetrics, setSubscriptionMetrics] = useState<SubscriptionMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("Inapakia takwimu za mfumo...");
  const [showNotice, setShowNotice] = useState(false);
  const [selectedModule, setSelectedModule] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedModule) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setSelectedModule(null);
      return true;
    });
    return () => subscription.remove();
  }, [selectedModule]);


  const load = useCallback(async () => {
    if (!supabase) {
      setMetrics(null);
      setNotice(tr("Supabase haijaunganishwa. Takwimu za moja kwa moja hazipatikani.", "Supabase is not connected. Live metrics are unavailable."));
      setLoading(false);
      return;
    }
    setLoading(true);
    const [platformResult, subscriptionResult] = await Promise.all([
      supabase.rpc("get_platform_metrics"),
      supabase.rpc("get_platform_subscription_metrics")
    ]);
    if (platformResult.error) {
      setMetrics(null);
      setNotice(tr("Takwimu hazijapatikana: ", "Metrics unavailable: ") + platformResult.error.message + tr(". Hakikisha akaunti imepewa Platform Admin.", ". Ensure this account has Platform Admin access."));
    } else {
      setMetrics(platformResult.data as Metrics);
      setNotice(tr("Takwimu zimechukuliwa moja kwa moja kutoka Supabase.", "Metrics loaded directly from Supabase."));
    }
    if (subscriptionResult.error) setSubscriptionMetrics(null);
    else setSubscriptionMetrics(subscriptionResult.data as SubscriptionMetrics);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let active = true;
    void supabase?.auth.getUser().then(({ data }) => {
      if (!active || !data.user) return;
      const metadata = data.user.user_metadata ?? {};
      const googleName = metadata.full_name || metadata.name || metadata.display_name;
      const emailAddress = data.user.email?.toLowerCase();
      const emailName = emailAddress === "eliaspaulmarwa505@gmail.com" ? "Elias PAUL MARWA" : data.user.email?.split("@")[0]?.replace(/[._-]+/g, " ");
      setAccountName(String(googleName || emailName || "Super Admin").trim());
      const picture = metadata.avatar_url || metadata.picture;
      if (typeof picture === "string" && picture.startsWith("https://")) setAvatarUri(picture);
    });
    return () => { active = false; };
  }, []);

  const changeProfilePhoto = async () => {
    setAvatarBusy(true);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setNotice(tr("Ruhusu GUNX kufikia picha zako ili ubadilishe picha ya wasifu.", "Allow GUNX to access your photos to change your profile picture."));
        setShowNotice(true);
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.85
      });
      if (!result.canceled && result.assets[0]?.uri) setAvatarUri(result.assets[0].uri);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : tr("Imeshindikana kufungua Gallery.", "Could not open Gallery."));
      setShowNotice(true);
    } finally { setAvatarBusy(false); }
  };

  const unavailable = "--";
  const verifiedRevenue = subscriptionMetrics ? "TZS " + Number(subscriptionMetrics.verified_revenue_tzs || 0).toLocaleString("en-US") : loading ? "…" : unavailable;
  const openModule = (name: string) => setSelectedModule(name);
  const showBusinesses = () => setSelectedModule("All Businesses");

  return (
    <View style={[s.screen,darkMode&&{backgroundColor:"#081522"}]}>
      <View style={[s.header,darkMode&&{backgroundColor:"#081522"}]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Akaunti ya Mmiliki", "Owner Account")}
          onPress={() => openModule("Account")}
          style={s.accountButton}
        >
          <Text style={s.accountIcon}>♙</Text>
        </Pressable>
        <View style={s.brandBlock}>
          <Image
            accessibilityLabel={tr("Nembo rasmi ya GUNX SMART BUSINESS", "GUNX SMART BUSINESS official logo")}
            source={GUNX_OFFICIAL_LOGO}
            style={s.brandLogo}
            resizeMode="contain"
          />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={darkMode?tr("Washa Hali ya Mwanga", "Enable Light Mode"):tr("Washa Hali ya Giza", "Enable Dark Mode")} onPress={onToggleTheme} style={[s.accountButton,{marginLeft:8,backgroundColor:darkMode?"#173D36":"#E8EEF5"}]}><Text style={[s.accountIcon,{color:darkMode?"#75E0B8":"#173247"}]}>{darkMode?"☀":"☾"}</Text></Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Taarifa za Mfumo", "System Notifications")}
          onPress={() => openModule("Notifications")}
          style={s.bellButton}
        >
          <Text style={s.bell}>🔔</Text>
          <View style={s.bellDot} />
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" onPress={() => void signOut()} style={s.logoutBar}>
        <Text style={s.logoutBarText}>{tr("⇥  TOKA KWENYE AKAUNTI", "⇥  SIGN OUT")}</Text>
      </Pressable>

      {selectedModule === "All Businesses" ? (
        <BusinessDirectory darkMode={darkMode} language={language} onBack={() => setSelectedModule(null)} />
      ) : selectedModule ? (
        <ModulePage moduleKey={selectedModule} metrics={metrics} darkMode={darkMode} language={language} onLanguageChange={onLanguageChange} onBack={() => setSelectedModule(null)} />
      ) : (
        <>
          <View style={[s.welcomeBanner,darkMode&&{backgroundColor:"#102438",borderColor:"#D7B56D"}]}>
            <Pressable accessibilityRole="button" accessibilityLabel={tr("Badilisha picha ya wasifu", "Change profile photo")} onPress={() => void changeProfilePhoto()} style={s.avatarPicker}>
              <View style={s.welcomeAvatar}>
                {avatarUri ? <Image source={{ uri: avatarUri }} style={s.avatarPhoto} /> : <Text style={s.welcomeAvatarIcon}>👤</Text>}
                <View style={s.crownBadge}><Text style={s.crownBadgeText}>♛</Text></View>
              </View>
              <View style={s.cameraBadge}><Text style={s.cameraBadgeText}>{avatarBusy ? "…" : "📷"}</Text></View>
            </Pressable>
            <View style={s.welcomeCopy}>
              <Text style={s.welcome}>{tr("Karibu Tena!", "Welcome Back!")}</Text>
              <Text style={s.profileName}>{accountName}</Text>
              <View style={s.ownerBadge}><View style={s.ownerDot}/><Text style={s.ownerText}>{tr("MSIMAMIZI MKUU", "SUPER ADMIN")}</Text></View>
            </View>
          </View>

          <View style={s.sectionHeading}>
            <Text style={s.sectionTitle}>{tr("Muhtasari wa Mfumo", "Platform Overview")}</Text>
          </View>
          {loading && <View style={s.loading}><ActivityIndicator color="#1D4ED8"/><Text style={s.loadingText}>{tr("Inasoma taarifa kutoka server...", "Reading information from the server...")}</Text></View>}

          <View style={s.statsGrid}>
            <StatCard icon="🏪" label={tr("Jumla ya Biashara", "Total Businesses")} value={metrics ? metrics.total_shops.toLocaleString("en-US") : loading ? "…" : "--"} tone="blue" darkMode={darkMode} onPress={() => openModule("All Businesses")}/>
            <StatCard icon="👥" label={tr("Jumla ya Watumiaji", "Total Users")} value={metrics ? metrics.registrations.toLocaleString("en-US") : loading ? "…" : "--"} tone="blue" darkMode={darkMode} onPress={() => openModule("Users")}/>
            <StatCard icon="📈" label={tr("Mapato Yaliyothibitishwa", "Verified Revenue")} value={verifiedRevenue} tone="gold" darkMode={darkMode} onPress={() => openModule("Revenue")}/>
            <StatCard icon="🛡️" label={tr("Ufanisi wa Mfumo", "System Performance")} value={unavailable} tone="green" darkMode={darkMode} onPress={() => openModule("Health")}/>
          </View>
          <Text style={s.metricFootnote}>
            {tr("Watumiaji hai:", "Active users:")} {metrics ? metrics.active_7d.toLocaleString("en-US") + (language === "sw" ? " (siku 7) · " : " (7 days) · ") + metrics.active_30d.toLocaleString("en-US") + (language === "sw" ? " (siku 30)" : " (30 days)") : tr("Takwimu za shughuli zitaonekana baada ya server kurudisha data.", "Activity metrics will appear when the server returns data.")}
          </Text>

          <View style={s.sectionHeading}>
            <Text style={s.sectionTitle}>{tr("Zana za Usimamizi", "Management Tools")}</Text>
          </View>
          <View style={s.managementGrid}>
            <ManagementCard icon="🏪" title={tr("Biashara Zote", "All Businesses")} description={tr("Orodha na usimamizi wa biashara.", "Business directory and management.")} darkMode={darkMode} onPress={showBusinesses}/>
            <ManagementCard icon="👥" title={tr("Usimamizi wa Watumiaji", "User Management")} description={tr("Akaunti, majukumu na ruhusa.", "Accounts, roles, and permissions.")} darkMode={darkMode} onPress={() => openModule("Users")}/>
            <ManagementCard icon="🛡️" title={tr("Vifurushi/Usajili", "Plans/Subscriptions")} description={tr("Vifurushi, muda na malipo.", "Plans, durations, and payments.")} darkMode={darkMode} onPress={() => openModule("Subscriptions")}/>
            <ManagementCard icon="⚙️" title={tr("Mipangilio ya Mfumo", "System Settings")} description={tr("Mipangilio ya jukwaa zima.", "Platform-wide settings.")} darkMode={darkMode} onPress={() => openModule("Settings")}/>
            <ManagementCard icon="🛡️" title={tr("Mlinzi wa Usalama", "Security Center")} description={tr("Uingiaji na kumbukumbu za usalama.", "Sign-ins and security audit logs.")} darkMode={darkMode} onPress={() => openModule("Security")}/>
            <ManagementCard icon="📄" title={tr("Ripoti", "Reports")} description={tr("Ukuaji, mapato na matumizi.", "Growth, revenue, and usage.")} darkMode={darkMode} onPress={() => openModule("Reports")}/>
          </View>

          <Pressable
            onPress={() => setSelectedModule(null)}
            style={({ pressed }) => [s.panelButton, pressed && s.panelButtonPressed]}
          >
            <Text style={s.panelCrown}>♛</Text>
            <Text style={s.panelButtonText}>{tr("Jopo la GUNX Super Admin", "GUNX Super Admin Console")}</Text>
          </Pressable>
          {showNotice && <Pressable onPress={() => setShowNotice(false)} style={s.notice}><Text style={s.noticeText}>{notice}</Text><Text style={s.noticeDismiss}>{tr("GUSA KUFUNGA", "TAP TO CLOSE")}</Text></Pressable>}
          <Pressable onPress={() => void load()} style={s.refresh}><Text style={s.refreshText}>{tr("↻  Sasisha takwimu za mfumo", "↻ Refresh Platform Metrics")}</Text></Pressable>
          <Text style={s.footer}>{tr("WEWE – SUPER ADMIN (MMILIKI WA APP)", "YOU – SUPER ADMIN (APP OWNER)")}</Text>
          <Text style={s.footerNote}>{tr("Mapato na ufanisi wa mfumo vitaonyeshwa baada ya huduma husika kuunganishwa. Hakuna takwimu za kubuni.", "Revenue and system performance will appear after the relevant services are connected. No figures are fabricated.")}</Text>
        </>
      )}

    </View>
  );
}

const s = StyleSheet.create({
   languageCard:{backgroundColor:"#F0F7F5",borderColor:"#8BCDB5",borderWidth:1.5,borderRadius:16,padding:15,marginBottom:18},
   languageTitle:{color:"#102A43",fontSize:19,fontWeight:"900"},
   languageHint:{color:"#40566B",fontSize:15,lineHeight:22,marginTop:5,marginBottom:12},
   languageOption:{flexDirection:"row",alignItems:"center",backgroundColor:"#FFFFFF",borderWidth:1.5,borderColor:"#D2DEE7",borderRadius:13,padding:13,marginTop:9,minHeight:70},
   languageOptionSelected:{borderColor:"#16835F",backgroundColor:"#E8F7F0"},
   languageFlag:{fontSize:26,marginRight:12},
   languageCopy:{flex:1},
   languageOptionTitle:{color:"#142D42",fontSize:17,fontWeight:"900"},
   languageOptionSubtitle:{color:"#40566B",fontSize:14,marginTop:3},
   languageCheck:{width:27,height:27,borderRadius:14,borderWidth:2,borderColor:"#91A4B5",alignItems:"center",justifyContent:"center"},
   languageCheckSelected:{backgroundColor:"#16835F",borderColor:"#16835F"},
   languageCheckMark:{color:"#FFFFFF",fontSize:17,fontWeight:"900"},
   languageSaved:{color:"#126347",fontSize:14,fontWeight:"900",marginTop:13},
   modulePage: { paddingBottom: 28 },
  logoutBar:{alignSelf:"flex-end",backgroundColor:"#173D36",borderWidth:1,borderColor:"#43C99A",borderRadius:10,paddingHorizontal:15,paddingVertical:10,marginBottom:12},
  logoutBarText:{color:"#75E0B8",fontSize:14,fontWeight:"900"},

  dataToolbar:{flexDirection:"row",gap:8,marginBottom:10},
  dataCount:{color:"#52697C",fontSize: 14,fontWeight:"800",marginBottom:8},
  dataCard:{padding:13,borderRadius:13,backgroundColor:"#FFFFFF",borderWidth:1,borderColor:"#DCE5EC",marginBottom:9,gap:6},
  dataTitle:{color:"#172B3D",fontSize: 16,fontWeight:"900"},
  dataSub:{color:"#334B61",fontSize: 15,lineHeight: 22},
  dataMetaRow:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8},
  dataMeta:{color:"#425A70",fontSize: 13,fontWeight:"800",flex:1},
  dataSectionTitle:{color:"#163D63",fontSize: 18,fontWeight:"900",marginTop:9,marginBottom:9},
  revenueValue:{color:"#8A6415",fontSize: 23,fontWeight:"900"},
  statusPill:{overflow:"hidden",paddingHorizontal:8,paddingVertical:4,borderRadius:10,fontSize: 12,fontWeight:"900",color:"#334155"},
  statusGood:{backgroundColor:"#DCFCE7",color:"#166534"},
  statusBad:{backgroundColor:"#FEE2E2",color:"#991B1B"},
  statusPending:{backgroundColor:"#FEF3C7",color:"#92400E"},

   moduleHero: { padding: 19, borderRadius: 18, backgroundColor: "#DCEBFA", borderWidth: 1, borderColor: "#A9C9EB", marginBottom: 13 },
   moduleHeroIcon: { width: 58, height: 58, borderRadius: 17, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", marginBottom: 12 },
   moduleHeroIconText: { fontSize: 68 },
   moduleEyebrow: { color: "#315F91", fontSize: 12, fontWeight: "900", letterSpacing: 1 },
   moduleTitle: { color: "#102A43", fontSize: 22, fontWeight: "900", marginTop: 5 },
   moduleSubtitle: { color: "#29465F", fontSize: 16, lineHeight: 24, marginTop: 7 },
   moduleMetrics: { flexDirection: "row", gap: 8, marginBottom: 12 },
   moduleMetric: { flex: 1, minWidth: 0, padding: 11, borderRadius: 12, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#D8E5EF" },
   moduleMetricValue: { color: "#163D63", fontSize: 22, fontWeight: "900" },
   moduleMetricLabel: { color: "#40566B", fontSize: 12, fontWeight: "800", marginTop: 4 },
   moduleSection: { padding: 15, borderRadius: 14, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DCE5EC", marginBottom: 10 },
   moduleSectionTitle: { color: "#163D63", fontSize: 18, fontWeight: "900" },
   moduleBody: { color: "#334B61", fontSize: 16, lineHeight: 23, marginTop: 6, marginBottom: 10 },
   moduleItem: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: "#EEF2F6" },
   moduleBullet: { color: "#16835F", fontSize: 16, fontWeight: "900" },
   moduleItemText: { flex: 1, color: "#243B50", fontSize: 16, lineHeight: 23 },
   moduleStatus: { padding: 13, borderRadius: 12, backgroundColor: "#FFF8E8", borderWidth: 1, borderColor: "#E7D5A8", marginTop: 2 },
   moduleStatusTitle: { color: "#8A6415", fontSize: 12, fontWeight: "900", letterSpacing: 1 },
   moduleStatusText: { color: "#66532E", fontSize: 13, lineHeight: 18, marginTop: 5 },

  accountButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#1E3A8A", borderWidth: 2, borderColor: "#D4AF37", alignItems: "center", justifyContent: "center", elevation: 3 },
  accountIcon: { color: "#FFFFFF", fontSize: 50, fontWeight: "800" },
  notificationStrip: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: "#8FB5E3", backgroundColor: "#D3E4F8", marginBottom: 14 },
  notificationIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: "rgba(255,255,255,0.7)", alignItems: "center", justifyContent: "center" },
  notificationIconText: { color: "#1D4ED8", fontSize: 22, fontWeight: "900" },
  notificationCopy: { flex: 1 },
  notificationTitle: { color: "#0F172A", fontSize: 14, fontWeight: "900" },
  notificationMessage: { color: "#1E293B", fontSize: 13, lineHeight: 16, marginTop: 2 },
  notificationClose: { paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.7)" },
  notificationCloseText: { color: "#0F172A", fontSize: 13, fontWeight: "800" },
  welcomeBanner: { flexDirection: "row", alignItems: "center", gap: 16, padding: 19, minHeight: 142, borderRadius: 22, borderWidth: 1.5, borderColor: "#C6A64A", backgroundColor: "#102A4C", marginBottom: 20, elevation: 4, shadowColor: "#102A4C", shadowOpacity: 0.2, shadowRadius: 9, shadowOffset: { width: 0, height: 4 } },
  avatarPicker: { position: "relative" },
  avatarPhoto: { width: 76, height: 76, borderRadius: 38 },
  cameraBadge: { position: "absolute", right: -2, bottom: -3, width: 30, height: 30, borderRadius: 15, backgroundColor: "#0C9B72", borderWidth: 2, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  cameraBadgeText: { color: "#FFFFFF", fontSize: 15, fontWeight: "900" },
  welcomeAvatar: { width: 82, height: 82, borderRadius: 41, overflow: "visible", backgroundColor: "#173F70", borderWidth: 3, borderColor: "#D8B65A", alignItems: "center", justifyContent: "center" },
  welcomeAvatarIcon: { color: "#FFFFFF", fontSize: 42, fontWeight: "800" },
  crownBadge: { position: "absolute", top: -5, right: -5, width: 25, height: 25, borderRadius: 13, backgroundColor: "#EAB308", borderWidth: 2, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  crownBadgeText: { color: "#0F172A", fontSize: 18, fontWeight: "900" },
  welcomeCopy: { flex: 1, minWidth: 0 },
  ownerDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#4ADE80" },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(15,23,42,0.55)" },
  drawer: { width: "100%", maxWidth: 600, alignSelf: "center", backgroundColor: "#FFFFFF", borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, borderTopWidth: 1, borderColor: "#DCE5EC" },
  drawerHandle: { width: 42, height: 6, borderRadius: 4, backgroundColor: "#CBD5E1", alignSelf: "center", marginBottom: 18 },
  drawerHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  drawerIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: "#E6EFF8", borderWidth: 1, alignItems: "center", justifyContent: "center" },
  drawerCrown: { fontSize: 23, fontWeight: "900" },
  drawerHeadingCopy: { flex: 1 },
  drawerEyebrow: { color: "#40566B", fontSize: 12, fontWeight: "900", letterSpacing: 1 },
  drawerTitle: { color: "#0F172A", fontSize: 20, fontWeight: "900", marginTop: 3 },
  drawerClose: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, backgroundColor: "#F1F5F9" },
  drawerCloseText: { color: "#334155", fontSize: 14, fontWeight: "800" },
  drawerMessage: { color: "#1E293B", fontSize: 16, lineHeight: 24, padding: 15, borderRadius: 16, backgroundColor: "#E6EFF8", borderWidth: 1, borderColor: "#8FB5E3", marginTop: 17 },
  drawerReturn: { backgroundColor: "#0F172A", borderRadius: 12, paddingVertical: 14, alignItems: "center", marginTop: 14 },
  drawerReturnText: { color: "#FFFFFF", fontSize: 16, fontWeight: "900" },
  screen: { position: "relative", overflow: "hidden", paddingHorizontal: 18, paddingTop: 12, paddingBottom: 38, width: "100%", alignSelf: "stretch", backgroundColor: "#FFFFFF", minHeight: "100%" },
  gridOverlay: { ...StyleSheet.absoluteFillObject, opacity: 0 },
  gridVertical: { position: "absolute", top: 0, bottom: 0, width: 1, backgroundColor: "#2A5367" },
  gridHorizontal: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: "#2A5367" },
  glowTop: { position: "absolute", top: -100, right: -100, width: 230, height: 230, borderRadius: 120, backgroundColor: "#FFFFFF", opacity: 0 },
  glowBottom: { position: "absolute", bottom: 140, left: -130, width: 250, height: 250, borderRadius: 130, backgroundColor: "#FFFFFF", opacity: 0 },
  header: { position: "relative", flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 20, minHeight: 274, paddingVertical: 12, backgroundColor: "#FFFFFF" },
  brandBlock: { flex: 1, flexBasis: "100%", minWidth: 0, alignItems: "center", justifyContent: "center", backgroundColor: "transparent", padding: 0 },
  brandLogo: { width: 400, height: 250 },
  bellButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: "#93B8E4", backgroundColor: "#D2E3F7", alignItems: "center", justifyContent: "center" },
  bell: { color: "#1E3A8A", fontSize: 46, fontWeight: "800" },
  bellDot: { position: "absolute", width: 9, height: 9, borderRadius: 5, backgroundColor: "#DC2626", top: 8, right: 9, borderWidth: 1, borderColor: "#D2E3F7" },
  profileCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: "#DCE5EC", backgroundColor: "#F7FAFC", marginBottom: 22 },
  avatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: "#183C42", borderWidth: 2, borderColor: "#D8B86F", alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#F4D994", fontSize: 20, fontWeight: "900" },
  profileCopy: { flex: 1 },
  welcome: { color: "#E9C96D", fontSize: 17, fontWeight: "900", letterSpacing: 0.5 },
  profileName: { color: "#FFFFFF", fontSize: 21, fontWeight: "900", marginTop: 4, letterSpacing: 0.2 },
  ownerBadge: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, backgroundColor: "#0B6B55", borderColor: "#41D5A2", borderWidth: 1, borderRadius: 20, paddingHorizontal: 13, paddingVertical: 6, marginTop: 9 },
  crown: { color: "#F1D18A", fontSize: 16 },
  ownerText: { color: "#D9FFEF", fontSize: 13, fontWeight: "900", letterSpacing: 1.1 },
  accessPill: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#123B35", borderRadius: 20, paddingHorizontal: 8, paddingVertical: 6 },
  accessDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#4BD5A1" },
  accessText: { color: "#75DDB8", fontSize: 12, fontWeight: "900" },
  sectionHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 4, marginBottom: 7 },
  sectionEyebrow: { color: "#16845D", fontSize: 12, fontWeight: "900", letterSpacing: 1.6 },
  sectionTitle: { color: "#0F172A", fontSize: 22, fontWeight: "900", marginTop: 3 },
  sectionCopy: { color: "#40566B", fontSize: 14, lineHeight: 21, marginBottom: 12 },
  liveBadge: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#123A34", borderRadius: 18, paddingHorizontal: 9, paddingVertical: 6, marginBottom: 3 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#51D8A4" },
  liveText: { color: "#7DE0BC", fontSize: 12, fontWeight: "900", letterSpacing: 0.8 },
  loading: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, padding: 11, backgroundColor: "#D3E4F8", borderRadius: 10, marginBottom: 10 },
  loadingText: { color: "#1E293B", fontSize: 14 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  statCard: { width: "48%", minHeight: 188, padding: 16, borderRadius: 18, borderWidth: 1.5, borderColor: "#8FB5E3", justifyContent: "center" },
  statBlueCard: { backgroundColor: "#C7DCF4" },
  statGoldCard: { backgroundColor: "#FFFFFF", borderColor: "#D9B96F" },
  statGreenCard: { backgroundColor: "#FFFFFF", borderColor: "#7CC9A5" },
  statIcon: { width: 92, height: 92, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 9, backgroundColor: "rgba(255,255,255,0.62)" },
  blueIcon: { backgroundColor: "rgba(255,255,255,0.62)" },
  goldIcon: { backgroundColor: "rgba(255,255,255,0.62)" },
  greenIcon: { backgroundColor: "rgba(255,255,255,0.62)" },
  statIconText: { fontSize: 84, fontWeight: "900" },
  blueText: { color: "#1D4ED8" },
  goldText: { color: "#1D4ED8" },
  greenText: { color: "#1D4ED8" },
  statLabel: { color: "#1E293B", fontSize: 14, fontWeight: "700", letterSpacing: 0 },
  statValue: { color: "#0F172A", fontSize: 25, fontWeight: "900", marginTop: 7 },
  metricFootnote: { color: "#334B61", fontSize: 15, lineHeight: 22, marginTop: 10, marginBottom: 18 },
  toolCount: { color: "#D9B96F", fontSize: 12, fontWeight: "900", letterSpacing: 1, marginBottom: 3 },
  managementGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 5 },
  managementCard: { width: "47%", minHeight: 210, borderRadius: 18, borderWidth: 1.5, borderColor: "#8FB5E3", backgroundColor: "#C8DCF3", padding: 9, justifyContent: "center" },
  pressed: { opacity: 0.75, borderColor: "#D8B86F" },
  managementTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 9 },
  managementIcon: { width: 96, height: 96, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.65)", alignItems: "center", justifyContent: "center" },
  managementIconText: { color: "#1D4ED8", fontSize: 88, fontWeight: "900" },
  chevron: { color: "#526A7E", fontSize: 23, marginTop: -4 },
  managementTitle: { color: "#0F172A", fontSize: 14, fontWeight: "900" },
  managementDescription: { color: "#1E293B", fontSize: 12, lineHeight: 15, marginTop: 5 },
  panelButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: "#E7B51C", borderWidth: 1.5, borderColor: "#B45309", borderRadius: 16, paddingVertical: 15, paddingHorizontal: 14, marginTop: 19, shadowColor: "#CA8A04", shadowOpacity: 0.2, shadowRadius: 10, elevation: 3 },
  panelButtonPressed: { opacity: 0.82 },
  panelCrown: { color: "#172536", fontSize: 30 },
  panelButtonText: { color: "#152436", fontSize: 17, fontWeight: "900", letterSpacing: 0.2 },
  panelArrow: { color: "#152436", fontSize: 22, fontWeight: "900" },
  notice: { backgroundColor: "#F4F8FB", borderColor: "#C69D48", borderWidth: 1, borderRadius: 11, padding: 12, marginTop: 12 },
  noticeText: { color: "#24394B", fontSize: 14, lineHeight: 21 },
  noticeDismiss: { color: "#E2C477", fontSize: 12, fontWeight: "900", marginTop: 8, textAlign: "right" },
  refresh: { alignItems: "center", padding: 11, marginTop: 9 },
  refreshText: { color: "#1D4ED8", fontSize: 14, fontWeight: "800" },
  footer: { color: "#8A6415", fontSize: 13, fontWeight: "900", letterSpacing: 1, textAlign: "center", marginTop: 13, padding: 10, borderRadius: 9, backgroundColor: "#FFF8E8", borderWidth: 1, borderColor: "#E8D6A8" },
  footerNote: { color: "#40566B", fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: 8 },
  directory: { marginTop: 5 },
  backButton: { alignSelf: "flex-start", paddingVertical: 9, paddingHorizontal: 12, borderRadius: 9, backgroundColor: "#EDF4F8", borderWidth: 1, borderColor: "#D5E0E8", marginBottom: 17 },
  backText: { color: "#176D54", fontSize: 14, fontWeight: "900" },
  searchRow: { flexDirection: "row", gap: 8, marginTop: 8, marginBottom: 12 },
  searchInput: { flex: 1, minWidth: 0, color: "#172B3D", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#D5E0E8", borderRadius: 10, paddingHorizontal: 11, paddingVertical: 11, fontSize: 14 },
  searchButton: { backgroundColor: "#176B56", borderRadius: 10, justifyContent: "center", paddingHorizontal: 13 },
  searchButtonText: { color: "#EFFFF8", fontSize: 13, fontWeight: "900" },
  directorySummary: { padding: 13, borderRadius: 12, backgroundColor: "#F1F7FC", borderWidth: 1, borderColor: "#D8E5EF", marginBottom: 10 },
  directorySummaryLabel: { color: "#63788B", fontSize: 12, fontWeight: "900", letterSpacing: 1 },
  directorySummaryValue: { color: "#8A6415", fontSize: 23, fontWeight: "900", marginTop: 4 },
  directorySummaryHint: { color: "#526A7E", fontSize: 12, marginTop: 3 },
  businessCard: { padding: 13, borderRadius: 13, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DCE5EC", marginBottom: 9 },
  businessHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  businessIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: "#153D60", alignItems: "center", justifyContent: "center" },
  businessIconText: { color: "#62B9F5", fontSize: 40 },
  businessIdentity: { flex: 1 },
  businessName: { color: "#172B3D", fontSize: 17, fontWeight: "900" },
  businessEmail: { color: "#40566B", fontSize: 13, marginTop: 3 },
  businessMeta: { flexDirection: "row", gap: 8, marginTop: 12 },
  metaItem: { flex: 1, backgroundColor: "#F2F6F9", padding: 8, borderRadius: 8 },
  metaLabel: { color: "#40566B", fontSize: 12, fontWeight: "900" },
  metaValue: { color: "#8A6415", fontSize: 14, fontWeight: "900", marginTop: 4 },
  businessDate: { color: "#40566B", fontSize: 13, marginTop: 10 },
  businessId: { color: "#526A7E", fontSize: 12, marginTop: 5 },
  emptyBox: { padding: 20, borderRadius: 12, backgroundColor: "#F7FAFC", borderWidth: 1, borderColor: "#DCE5EC", alignItems: "center" },
  emptyTitle: { color: "#172B3D", fontSize: 17, fontWeight: "900", marginBottom: 5 },
  errorBox: { padding: 12, borderRadius: 10, backgroundColor: "#3A2025", borderWidth: 1, borderColor: "#8A4148", marginBottom: 10 },
  errorText: { color: "#FFD6D6", fontSize: 14, lineHeight: 19 }
});
