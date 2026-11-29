import React from "react";
import { Text as NativeText, TextInput as NativeTextInput } from "react-native";
import type { TextProps, TextInputProps } from "react-native";
import { useShopContext } from "./AuthGate";

const SW_EN: Array<[string, string]> = [
  ["Karibu kwenye GUNX SMART BUSINESS", "Welcome to GUNX SMART BUSINESS"],
  ["Fungua akaunti", "Create account"], ["Ingia kwenye akaunti yako", "Sign in to your account"],
  ["Umesahau password?", "Forgot password?"], ["Badili lugha", "Change language"],
  ["Badilisha lugha", "Switch language"], ["Rudi Dashboard", "Back to Dashboard"],
  ["Thibitisha akaunti ya mfanyakazi", "Confirm employee account"],
  ["Tafadhali andika jina la biashara yako.", "Please enter your business name."],
  ["Jina la Kampuni / Biashara", "Company / Business Name"],
  ["Tafadhali Andika Jina la Kampuni yako au Biashara yako", "Please enter your company or business name"],
  ["Pakia Picha ya Biashara yako, Logo au Icon", "Upload your business photo, logo or icon"],
  ["Chagua picha, logo au icon kutoka kwenye simu", "Choose a photo, logo or icon from your phone"],
  ["Toka kwenye akaunti", "Sign out"], ["Toka", "Sign out"], ["Hifadhi mabadiliko", "Save changes"],
  ["Mipangilio iliyohifadhiwa", "Saved settings"], ["Hakuna mipangilio iliyohifadhiwa bado", "No settings have been saved yet"],
  ["Lugha iliyochaguliwa: Kiswahili", "Selected language: Swahili"],
  ["Badilisha lugha kwenda Kiswahili", "Switch language to Swahili"],
  ["Badili lugha kwenda English", "Switch language to English"],
  ["Wafanyakazi", "Employees"], ["Wafanyakazi wa biashara", "Business employees"],
  ["Madeni", "Debts"], ["Gharama", "Expenses"], ["Marejesho", "Returns"],
  ["Malipo", "Payments"], ["Ripoti", "Reports"], ["Bidhaa", "Products"],
  ["Mauzo", "Sales"], ["Mapato", "Revenue"], ["Faida", "Profit"],
  ["Stock", "Inventory"], ["Hifadhi", "Save"], ["Futa", "Delete"],
  ["Hariri", "Edit"], ["Tafuta", "Search"], ["Ongeza", "Add"],
  ["Thibitisha", "Confirm"], ["Ghairi", "Cancel"], ["Rudi", "Back"],
  ["Inapakia", "Loading"], ["Inahifadhi", "Saving"], ["Imeshindwa", "Failed"],
  ["Imefanikiwa", "Successful"], ["Hakuna", "None"], ["Leo", "Today"],
  ["Wiki", "Week"], ["Mwezi", "Month"], ["Jumla", "Total"],
  ["Jina", "Name"], ["Tarehe", "Date"], ["Hali", "Status"],
  ["Mteja", "Customer"], ["Bei", "Price"], ["Kiasi", "Amount"],
  ["Idadi", "Quantity"], ["Namba ya simu", "Phone number"],
  ["Jina la biashara", "Business name"], ["Akaunti", "Account"],
  ["Mipangilio", "Settings"], ["Usalama", "Security"],
  ["Taarifa", "Information"], ["Muhtasari", "Overview"],
  ["Taarifa za mfano zinaonyeshwa kwenye hali ya majaribio.", "Sample information is shown in demo mode."],
  ["Hakuna bidhaa zilizopatikana", "No products found"],
  ["Hakuna mauzo yanayosubiri kusawazishwa.", "No sales are waiting to sync."],
  ["Unganisha intaneti kabla ya kujaribu tena.", "Connect to the internet before trying again."],
  ["Takwimu hizi zinahusu mauzo yaliyohusishwa na akaunti yako pekee.", "These figures relate only to sales linked to your account."],
  ["Una ruhusa ya kuona bidhaa na kupokea stock; taarifa za fedha hazionyeshwi.", "You can view products and receive stock; financial information is hidden."],
  ["TAFUTA", "SEARCH"], ["HIFADHI MABADILIKO", "SAVE CHANGES"],
  ["Mmiliki wa Biashara", "Business Owner"], ["Biashara Yangu", "My Business"],
  ["Super Admin", "Super Admin"], ["Washa Light Mode", "Enable Light Mode"],
  ["Washa Dark Mode", "Enable Dark Mode"]

  ["WEKA NEMBO", "ADD YOUR LOGO"], ["Biashara Yako", "Your Business"],
  ["Mauzo ya Leo", "Today's Sales"], ["Stock Kuu", "Main Inventory"],
  ["Muhtasari wa Biashara", "Business Overview"], ["Bidhaa Hai", "Active Products"],
  ["Thamani ya Stock", "Inventory Value"], ["Muhtasari wa Mauzo", "Sales Summary"],
  ["Taarifa za Mfumo", "System Information"], ["Tahadhari ya Stock", "Inventory Alert"],
  ["Menyu ya Mmiliki", "Owner Menu"], ["NEMBO YA BIASHARA", "BUSINESS LOGO"],
  ["Weka logo ya biashara", "Set business logo"], ["Weka picha ya mmiliki", "Set owner photo"],
  ["Ondoa logo/picha", "Remove logo/photo"], ["Arifa za Biashara", "Business Notifications"],
  ["Hakuna arifa mpya kwa sasa.", "There are no new notifications."],
  ["Stock inakaribia kuisha", "Inventory is running low"],
  ["Mauzo yanasubiri kusawazishwa", "Sales are waiting to sync"],
  ["Taarifa ya mfumo", "System notice"], ["Pamoja Tunaijenga Biashara Yako", "Together We Build Your Business"],
  ["Malengo ya Biashara", "Business Goals"], ["Anza Sasa", "Get Started"],
  ["Bonyeza hapa kuweka nembo au picha ya biashara", "Tap here to add your business logo or photo"],
  ["Usimamizi wa akaunti na nafasi za wafanyakazi", "Employee account and role management"],
  ["Wafanyakazi wa Duka", "Store Employees"], ["USIMAMIZI WA AKAUNTI & NAFASI", "ACCOUNT & ROLE MANAGEMENT"],
  ["Alika wafanyakazi kwa namba ya simu.", "Invite employees by phone number."],
  ["Ongeza mfanyakazi", "Add employee"], ["MWALIKO WA SIMU", "PHONE INVITATION"],
  ["Namba ya simu ya mfanyakazi", "Employee phone number"], ["Chagua nafasi", "Choose role"],
  ["MAELEZO YA NAFASI", "ROLE DETAILS"], ["Shiriki tena link", "Share invitation link again"],
  ["Wanachama wa biashara hii", "Members of this business"],
  ["Wanachama waliojiunga na biashara hii wataonekana hapa.", "Members who join this business will appear here."],
  ["AMEJIUNGA", "JOINED"], ["Wasifu / Nyaraka", "Profile / Documents"],
  ["Wasifu wa mfanyakazi", "Employee profile"], ["Hakuna wasifu uliohifadhiwa bado.", "No profile has been saved yet."],
  ["Ruhusa za Meneja", "Manager Permissions"], ["USALAMA WA BIASHARA", "BUSINESS SECURITY"],
  ["＋ Bidhaa Mpya", "＋ New Product"], ["⇅ Pokea Stock", "⇅ Receive Inventory"],
  ["Piga picha", "Take photo"], ["Chagua Gallery", "Choose from Gallery"],
  ["KATALOGI YA BIDHAA", "PRODUCT CATALOG"], ["IMEFICHWA", "HIDDEN"],
  ["Pokea stock", "Receive inventory"], ["Thibitisha kupokea", "Confirm receipt"],
  ["Ripoti ya Biashara", "Business Report"], ["CHAGUA KIPINDI", "SELECT PERIOD"],
  ["Chagua muda wa taarifa unazotaka kuona.", "Choose the reporting period you want to view."],
  ["▦ Tarehe Maalum", "▦ Custom Date"], ["Tumia muundo wa YYYY-MM-DD", "Use YYYY-MM-DD format"],
  ["PAKUA / SHIRIKI RIPOTI", "DOWNLOAD / SHARE REPORT"],
  ["MAUZO BAADA YA REFUNDS", "NET SALES AFTER REFUNDS"],
  ["Jumla ya mauzo ukiondoa marejesho ya kipindi.", "Total sales less refunds for the selected period."],
  ["FAIDA HALISI YA MAKADIRIO", "ESTIMATED NET PROFIT"],
  ["MUHTASARI WA TAARIFA", "REPORT SUMMARY"], ["Mauzo yaliyopakiwa", "Sales loaded"],
  ["Gharama zilizorekodiwa", "Recorded expenses"], ["Hali ya refunds", "Refund status"],
  ["Mipango ya GUNX", "GUNX Plans"], ["Chagua mpango unaolingana na ukubwa wa biashara yako.", "Choose a plan that fits your business size."],
  ["MPANGO WA SASA", "CURRENT PLAN"], ["BIASHARA INAYOKUA", "GROWING BUSINESS"],
  ["Jinsi ya kuomba GUNX PRO", "How to request GUNX PRO"],
  ["Mtandao uliotumia", "Payment network used"], ["Transaction ID / kumbukumbu ya muamala *", "Transaction ID / payment reference *"],
  ["Namba ya simu iliyotuma (hiari)", "Sender phone number (optional)"],
  ["↻ Sasisha hali ya usajili", "↻ Refresh subscription status"],
  ["JUMLA YA MAUZO YA LEO", "TOTAL SALES TODAY"], ["Mgawanyo wa Malipo", "Payment Breakdown"],
  ["Mwenendo wa Mauzo kwa Saa", "Hourly Sales Trend"], ["Kuanzia asubuhi hadi usiku", "From morning to night"],
  ["Wasifu wa Mfanyakazi", "Employee Profile"], ["Jaza taarifa sahihi za ajira.", "Fill in accurate employment details."],
  ["Taarifa binafsi", "Personal Information"], ["Aina ya kitambulisho (chagua kimoja)", "ID type (choose one)"],
  ["Mdhamini", "Guarantor"], ["Makazi na dharura", "Residence and Emergency"],
  ["Taarifa za ajira", "Employment Information"], ["Nyaraka binafsi (picha)", "Personal Documents (Images)"],
  ["Mikataba ya ajira", "Employment Contracts"], ["Pakia picha zilizo wazi.", "Upload clear photos."],
  ["Kichujio", "Filter"], ["Bidhaa Zote", "All Products"], ["Bidhaa Zangu", "My Products"],
  ["Kikapu Changu", "My Cart"], ["Kitabu cha Madeni", "Debt Ledger"],
  ["Rekodi madeni ya wateja na malipo wanayorejesha.", "Record customer debts and their repayments."],
  ["Ongeza deni jipya", "Add New Debt"], ["Gharama za Biashara", "Business Expenses"],
  ["Andika gharama ili ionekane kwenye makadirio ya faida.", "Record expenses so they appear in estimated profit."],
  ["Ongeza gharama", "Add Expense"], ["Sababu ya kurejesha", "Reason for return"],
  ["Hali ya mtandao", "Network status"], ["Risiti zilizorejeshwa kikamilifu", "Fully refunded receipts"],
  ["PLATFORM DIRECTORY", "ORODHA YA MFUMO"], ["All Businesses", "Biashara Zote"],
  ["PLATFORM OVERVIEW", "MUHTASARI WA MFUMO"], ["Inapakia orodha ya biashara...", "Loading business directory..."],
  ["Hakuna biashara iliyopatikana", "No businesses found"],
  ["Biashara mpya zitaonekana hapa baada ya kusajiliwa.", "New businesses will appear here after registration."],
  ["BIASHARA ZILIZOPATIKANA", "BUSINESSES FOUND"], ["BIASHARA", "BUSINESSES"],
  ["Usajili", "Registrations"], ["Hai siku 7", "Active in 7 days"],
  ["HALI YA HUDUMA", "SERVICE STATUS"], ["Muhtasari wa Mfumo", "System Overview"],
  ["Zana za Usimamizi", "Management Tools"], ["Watumiaji hai", "Active Users"],
  ["Akaunti ya mtumiaji", "User Account"], ["Amesajiliwa", "Registered"],
  ["Hakuna mtumiaji aliyepatikana", "No user found"], ["Malipo pending", "Pending payments"],
  ["Maombi ya malipo ya PRO", "PRO payment requests"], ["Njia ya malipo", "Payment method"],
  ["Tarehe ya ombi", "Request date"], ["Hakuna maombi ya malipo", "No payment requests"],
  ["Audit trail", "Audit Trail"], ["Arifa zilizohifadhiwa", "Saved Notifications"],
  ["Vipimo vya afya vilivyorekodiwa", "Recorded Health Checks"],
  ["Uptime haitabuniwa.", "Uptime will not be fabricated."],
  ["‹ Rudi Platform Overview", "‹ Back to Platform Overview"],
  ["‹ Rudi Dashboard", "‹ Back to Dashboard"]
];

const EN_SW: Array<[string, string]> = [
  ["Welcome back", "Karibu tena"], ["Business Manager", "Meneja wa Biashara"],
  ["Cashier", "Msaidizi wa Mauzo"], ["Stockkeeper", "Msimamizi wa Stoo"],
  ["Management Tools", "Zana za Usimamizi"], ["New Sale", "Mauzo Mapya"],
  ["My Debts", "Madeni Yangu"], ["Sync Status", "Hali ya Usawazishaji"],
  ["Stock Check", "Ukaguzi wa Stoo"], ["Sales & POS", "Mauzo na POS"],
  ["Stock Inventory", "Bidhaa na Stoo"], ["Employees", "Wafanyakazi"],
  ["Business Reports", "Ripoti za Biashara"], ["Payment Instructions", "Maelekezo ya Malipo"],
  ["Offline Sync Review", "Ukaguzi wa Usawazishaji wa Offline"],
  ["Payment Instructions", "Maelekezo ya Malipo"], ["Change Language / Badilisha Lugha", "Badilisha Lugha"],
  ["Choose the GUNX SMART BUSINESS interface language.", "Chagua lugha ya kiolesura cha GUNX SMART BUSINESS."],
  ["English language", "Lugha ya Kiingereza"], ["Company / Business Name", "Jina la Kampuni / Biashara"],
  ["Create", "Unda"], ["Skip", "Ruka"], ["Search", "Tafuta"], ["Save", "Hifadhi"],
  ["Cancel", "Ghairi"], ["Back", "Rudi"], ["Loading", "Inapakia"],
  ["Settings", "Mipangilio"], ["Employees", "Wafanyakazi"], ["Products", "Bidhaa"],
  ["Sales", "Mauzo"], ["Revenue", "Mapato"], ["Profit", "Faida"],
  ["Expenses", "Gharama"], ["Debts", "Madeni"], ["Returns", "Marejesho"],
  ["Reports", "Ripoti"], ["Payments", "Malipo"], ["Today", "Leo"],
  ["Week", "Wiki"], ["Month", "Mwezi"], ["Total", "Jumla"],
  ["Name", "Jina"], ["Date", "Tarehe"], ["Status", "Hali"],
  ["Customer", "Mteja"], ["Price", "Bei"], ["Amount", "Kiasi"],
  ["Quantity", "Idadi"], ["Phone number", "Namba ya simu"],
  ["Business name", "Jina la biashara"], ["Account", "Akaunti"],
  ["Information", "Taarifa"], ["Overview", "Muhtasari"],
  ["No products found", "Hakuna bidhaa zilizopatikana"],
  ["No sales are waiting to sync.", "Hakuna mauzo yanayosubiri kusawazishwa."]

  ["ADD YOUR LOGO", "WEKA NEMBO"], ["Your Business", "Biashara Yako"],
  ["Today's Sales", "Mauzo ya Leo"], ["Main Inventory", "Stock Kuu"],
  ["Business Overview", "Muhtasari wa Biashara"], ["Active Products", "Bidhaa Hai"],
  ["Inventory Value", "Thamani ya Stock"], ["Sales Summary", "Muhtasari wa Mauzo"],
  ["System Information", "Taarifa za Mfumo"], ["Owner Menu", "Menyu ya Mmiliki"],
  ["BUSINESS LOGO", "NEMBO YA BIASHARA"], ["Set business logo", "Weka logo ya biashara"],
  ["Set owner photo", "Weka picha ya mmiliki"], ["Remove logo/photo", "Ondoa logo/picha"],
  ["Business Notifications", "Arifa za Biashara"], ["No new notifications.", "Hakuna arifa mpya kwa sasa."],
  ["Inventory is running low", "Stock inakaribia kuisha"],
  ["Sales are waiting to sync", "Mauzo yanasubiri kusawazishwa"],
  ["Together We Build Your Business", "Pamoja Tunaijenga Biashara Yako"],
  ["Business Goals", "Malengo ya Biashara"], ["Get Started", "Anza Sasa"],
  ["Tap here to add your business logo or photo", "Bonyeza hapa kuweka nembo au picha ya biashara"],
  ["Employee account and role management", "Usimamizi wa akaunti na nafasi za wafanyakazi"],
  ["Store Employees", "Wafanyakazi wa Duka"], ["ACCOUNT & ROLE MANAGEMENT", "USIMAMIZI WA AKAUNTI & NAFASI"],
  ["Invite employees by phone number.", "Alika wafanyakazi kwa namba ya simu."],
  ["Add employee", "Ongeza mfanyakazi"], ["PHONE INVITATION", "MWALIKO WA SIMU"],
  ["Employee phone number", "Namba ya simu ya mfanyakazi"], ["Choose role", "Chagua nafasi"],
  ["ROLE DETAILS", "MAELEZO YA NAFASI"], ["Share invitation link again", "Shiriki tena link"],
  ["Members of this business", "Wanachama wa biashara hii"],
  ["Members who join this business will appear here.", "Wanachama waliojiunga na biashara hii wataonekana hapa."],
  ["JOINED", "AMEJIUNGA"], ["Profile / Documents", "Wasifu / Nyaraka"],
  ["Employee profile", "Wasifu wa mfanyakazi"], ["No profile has been saved yet.", "Hakuna wasifu uliohifadhiwa bado."],
  ["Manager Permissions", "Ruhusa za Meneja"], ["BUSINESS SECURITY", "USALAMA WA BIASHARA"],
  ["＋ New Product", "＋ Bidhaa Mpya"], ["⇅ Receive Inventory", "⇅ Pokea Stock"],
  ["Take photo", "Piga picha"], ["Choose from Gallery", "Chagua Gallery"],
  ["PRODUCT CATALOG", "KATALOGI YA BIDHAA"], ["HIDDEN", "IMEFICHWA"],
  ["Receive inventory", "Pokea stock"], ["Confirm receipt", "Thibitisha kupokea"],
  ["Business Report", "Ripoti ya Biashara"], ["SELECT PERIOD", "CHAGUA KIPINDI"],
  ["Choose the reporting period you want to view.", "Chagua muda wa taarifa unazotaka kuona."],
  ["▦ Custom Date", "▦ Tarehe Maalum"], ["Use YYYY-MM-DD format", "Tumia muundo wa YYYY-MM-DD"],
  ["DOWNLOAD / SHARE REPORT", "PAKUA / SHIRIKI RIPOTI"],
  ["NET SALES AFTER REFUNDS", "MAUZO BAADA YA REFUNDS"],
  ["Total sales less refunds for the selected period.", "Jumla ya mauzo ukiondoa marejesho ya kipindi."],
  ["ESTIMATED NET PROFIT", "FAIDA HALISI YA MAKADIRIO"],
  ["REPORT SUMMARY", "MUHTASARI WA TAARIFA"], ["Sales loaded", "Mauzo yaliyopakiwa"],
  ["Recorded expenses", "Gharama zilizorekodiwa"], ["Refund status", "Hali ya refunds"],
  ["GUNX Plans", "Mipango ya GUNX"], ["Choose a plan that fits your business size.", "Chagua mpango unaolingana na ukubwa wa biashara yako."],
  ["CURRENT PLAN", "MPANGO WA SASA"], ["GROWING BUSINESS", "BIASHARA INAYOKUA"],
  ["How to request GUNX PRO", "Jinsi ya kuomba GUNX PRO"],
  ["Payment network used", "Mtandao uliotumia"], ["Transaction ID / payment reference *", "Transaction ID / kumbukumbu ya muamala *"],
  ["Sender phone number (optional)", "Namba ya simu iliyotuma (hiari)"],
  ["↻ Refresh subscription status", "↻ Sasisha hali ya usajili"],
  ["TOTAL SALES TODAY", "JUMLA YA MAUZO YA LEO"], ["Payment Breakdown", "Mgawanyo wa Malipo"],
  ["Hourly Sales Trend", "Mwenendo wa Mauzo kwa Saa"], ["From morning to night", "Kuanzia asubuhi hadi usiku"],
  ["Personal Information", "Taarifa binafsi"], ["ID type (choose one)", "Aina ya kitambulisho (chagua kimoja)"],
  ["Guarantor", "Mdhamini"], ["Residence and Emergency", "Makazi na dharura"],
  ["Employment Information", "Taarifa za ajira"], ["Personal Documents (Images)", "Nyaraka binafsi (picha)"],
  ["Debt Ledger", "Kitabu cha Madeni"], ["Add New Debt", "Ongeza deni jipya"],
  ["Business Expenses", "Gharama za Biashara"], ["Add Expense", "Ongeza gharama"],
  ["Reason for return", "Sababu ya kurejesha"], ["Network status", "Hali ya mtandao"],
  ["PLATFORM DIRECTORY", "ORODHA YA MFUMO"], ["All Businesses", "Biashara Zote"],
  ["Loading business directory...", "Inapakia orodha ya biashara..."],
  ["No businesses found", "Hakuna biashara iliyopatikana"],
  ["BUSINESSES FOUND", "BIASHARA ZILIZOPATIKANA"], ["BUSINESSES", "BIASHARA"],
  ["Registrations", "Usajili"], ["Active in 7 days", "Hai siku 7"],
  ["SERVICE STATUS", "HALI YA HUDUMA"], ["System Overview", "Muhtasari wa Mfumo"],
  ["Management Tools", "Zana za Usimamizi"], ["Active Users", "Watumiaji hai"],
  ["User Account", "Akaunti ya mtumiaji"], ["Registered", "Amesajiliwa"],
  ["No user found", "Hakuna mtumiaji aliyepatikana"], ["Pending payments", "Malipo pending"],
  ["PRO payment requests", "Maombi ya malipo ya PRO"], ["Payment method", "Njia ya malipo"],
  ["Request date", "Tarehe ya ombi"], ["No payment requests", "Hakuna maombi ya malipo"],
  ["Audit Trail", "Audit trail"], ["Saved Notifications", "Arifa zilizohifadhiwa"],
  ["Recorded Health Checks", "Vipimo vya afya vilivyorekodiwa"],
  ["‹ Back to Platform Overview", "‹ Rudi Platform Overview"],
  ["‹ Back to Dashboard", "‹ Rudi Dashboard"]
];

function translate(value: string, language: "sw" | "en") {
  const pairs = language === "en" ? SW_EN : EN_SW;
  let result = value;
  for (const [from, to] of [...pairs].sort((a, b) => b[0].length - a[0].length)) {
    result = result.split(from).join(to);
  }
  return result;
}

function translateChildren(children: React.ReactNode, language: "sw" | "en"): React.ReactNode {
  return React.Children.map(children, child => {
    if (typeof child === "string") return translate(child, language);
    if (typeof child === "number" || child == null || typeof child === "boolean") return child;
    if (React.isValidElement(child)) {
      const props = child.props as { children?: React.ReactNode };
      if (props.children === undefined) return child;
      return React.cloneElement(child, undefined, translateChildren(props.children, language));
    }
    return child;
  });
}

export function LocalizedText(props: TextProps) {
  const { language } = useShopContext();
  return <NativeText {...props}>{translateChildren(props.children, language)}</NativeText>;
}

export function LocalizedTextInput(props: TextInputProps) {
  const { language } = useShopContext();
  const placeholder = typeof props.placeholder === "string" ? translate(props.placeholder, language) : props.placeholder;
  const accessibilityLabel = typeof props.accessibilityLabel === "string" ? translate(props.accessibilityLabel, language) : props.accessibilityLabel;
  return <NativeTextInput {...props} placeholder={placeholder} accessibilityLabel={accessibilityLabel} />;
}
