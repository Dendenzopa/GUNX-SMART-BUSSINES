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
