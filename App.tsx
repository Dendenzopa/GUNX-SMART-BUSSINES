import React, { useEffect, useMemo, useRef, useState } from "react";
import NetInfo from "@react-native-community/netinfo";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SafeAreaView, ScrollView, StatusBar, StyleSheet, View, AppState, Pressable as NativePressable, TextInput as NativeTextInput, Image, BackHandler, Animated, Modal, KeyboardAvoidingView, Platform, Linking, useWindowDimensions } from "react-native";
import LocalizedPressable from "./src/components/LocalizedPressable";
const Pressable = LocalizedPressable;
import LocalizedTextInput from "./src/components/LocalizedTextInput";
const TextInput = LocalizedTextInput;
import LocalizedText from "./src/components/LocalizedText";
const Text = LocalizedText;
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { demoProducts, demoSales, demoExpenses } from "./src/data/demoData";
import type { RefundRecord } from "./src/domain/money";
import { countSales, formatTZS, netProfit, totalSales } from "./src/domain/money";
import { allocateDiscountedLineAmounts, calculateCumulativeLineRefund } from "./src/domain/refundAllocation";
import type { Product, Sale, Expense, DebtEntry } from "./src/domain/types";
import AuthGate, { useShopContext } from "./src/components/AuthGate";
import AppLockGate, { AppLockSettingsPanel, useAppLock } from "./src/components/AppLockGate";
import { supabase, supabaseConfigured } from "./src/lib/supabase";
import { submitCheckout, submitCheckoutWithPaymentSplits, submitPharmacyCheckout, type CheckoutPaymentSplit } from "./src/services/checkout";
import { loadProductUnitOptions, receiveBranchStockInUnit, type ProductUnitOption } from "./src/services/productUnits";
import { readPendingSales, writePendingSales, readCachedProducts, writeCachedProducts, readCachedBusinessSnapshot, writeCachedBusinessSnapshot, type PendingSale } from "./src/services/offlineSales";
import { exportBusinessReportPdf, exportBusinessReportCsv } from "./src/services/reportExports";
import StaffManagement from "./src/components/StaffManagement";
import SubscriptionManagement from "./src/components/SubscriptionManagement";
import ProductManagement from "./src/components/ProductManagement";
import MainWarehousePanel from "./src/components/MainWarehousePanel";
import PlatformOwnerDashboard from "./src/components/PlatformOwnerDashboard";
import OwnerBusinessDashboard from "./src/components/OwnerBusinessDashboard";
import PosDashboard from "./src/components/PosDashboard";
import BusinessCalculator from "./src/components/BusinessCalculator";
import BusinessBrandBlock from "./src/components/BusinessBrandBlock";
import GunxAIChat from "./src/components/GunxAIChat";
import BusinessICUMonitor from "./src/components/BusinessICUMonitor";
import { useInterfaceLanguage } from "./src/services/interfaceLanguage";
import { LanguageProvider } from "./src/i18n/LanguageContext";
import { getGunxTheme, GUNX_LAYOUT } from "./src/design/tokens";
import LanguageToggle from "./src/components/LanguageToggle";
import { playStockAlertSound, disposeStockAlertSound } from "./src/services/stockAlertSound";
type Screen = "Home" | "POS" | "Stock" | "ICU" | "Debts" | "Expenses" | "Returns" | "Sync" | "Payments" | "Reports" | "Staff" | "Subscription" | "Settings" | "Calculator" | "Owner";
type CartLine = { productId: string; quantity: number; unit?: string; unitMultiplier?: number; unitOptionId?: string; unitPrice?: number };
function Button({label,onPress,quiet=false,large=false,disabled=false}:{label:string;onPress:()=>void;quiet?:boolean;large?:boolean;disabled?:boolean}) { return <Pressable onPress={onPress} disabled={disabled} style={[s.button,quiet&&s.quiet,disabled&&{opacity:0.5}]}><Text style={[s.buttonText,large&&{fontSize:14}]}>{label}</Text></Pressable>; }
function Metric({label,value,darkMode=true}:{label:string;value:string;darkMode?:boolean}) { return <View style={[s.metric,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.label,!darkMode&&{color:"#334155"}]}>{label}</Text><Text style={[s.value,!darkMode&&{color:"#142D42"}]}>{value}</Text></View>; }
function SettingsRow({title,subtitle,onPress,darkMode,tail="›",danger=false}:{title:string;subtitle?:string;onPress:()=>void;darkMode:boolean;tail?:string;danger?:boolean}){return <Pressable onPress={onPress} accessibilityRole="button" style={{minHeight:56,flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:13,borderBottomWidth:1,borderBottomColor:darkMode?"#29475D":"#E2E8F0"}}><View style={{flex:1,paddingVertical:8}}><Text style={{fontSize:15,fontWeight:"800",color:danger?"#DC5555":darkMode?"#F4F7FA":"#142D42"}}>{title}</Text>{!!subtitle&&<Text style={{fontSize:13,color:darkMode?"#AFC0CF":"#64748B",marginTop:3}}>{subtitle}</Text>}</View><Text style={{fontSize:24,fontWeight:"700",color:danger?"#DC5555":darkMode?"#8FA6B8":"#64748B",marginLeft:10}}>{tail}</Text></Pressable>}
function SettingsToggle({enabled,onToggle,darkMode}:{enabled:boolean;onToggle:()=>void;darkMode:boolean}){return <Pressable accessibilityRole="switch" accessibilityState={{checked:enabled}} onPress={onToggle} style={{width:48,height:28,borderRadius:16,backgroundColor:enabled?"#159A70":darkMode?"#405467":"#CBD5E1",padding:3,justifyContent:"center"}}><View style={{width:22,height:22,borderRadius:11,backgroundColor:"#FFFFFF",alignSelf:enabled?"flex-end":"flex-start"}}/></Pressable>}
function ReportKpi({label,value,darkMode}:{label:string;value:string;darkMode:boolean}) { const unavailable=value==="Haijapatikana"; return <View style={{width:"48%",minWidth:145,flexGrow:1,minHeight:112,padding:15,marginBottom:2,borderRadius:15,borderWidth:1,borderColor:unavailable?(darkMode?"#80612B":"#F0D59A"):(darkMode?"#29475D":"#D8E2EA"),backgroundColor:unavailable?(darkMode?"#332A1B":"#FFFBEB"):(darkMode?"#102438":"#FFFFFF"),justifyContent:"space-between"}}><Text style={{color:darkMode?"#C5D2DE":"#526477",fontSize:12,fontWeight:"900",letterSpacing:0.65,lineHeight:15}}>{label}</Text>{unavailable?<View style={{alignSelf:"flex-start",marginTop:12,paddingHorizontal:10,paddingVertical:6,borderRadius:8,backgroundColor:darkMode?"#57421F":"#FEF3C7"}}><Text style={{color:darkMode?"#FDE68A":"#92400E",fontSize:12,fontWeight:"900"}}>Haijapatikana</Text></View>:<Text style={{color:darkMode?"#F4F7FA":"#142D42",fontSize:18,fontWeight:"900",marginTop:13}} numberOfLines={2}>{value}</Text>}</View>; }
function localDateKey(date:Date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`; }
function makeIdempotencyKey() { return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, ch => { const r = Math.floor(Math.random()*16); return (ch==="x"?r:(r&3)|8).toString(16); }); }
function Dashboard() {
 const { shopId, isPlatformAdmin, shopRole, userId, signOut, darkMode, themeMode, setThemeMode, toggleTheme, businessMode } = useShopContext();
 const theme = getGunxTheme(darkMode);
 const { width: viewportWidth } = useWindowDimensions();
 const isDesktop = Platform.OS === "web" && viewportWidth >= GUNX_LAYOUT.desktopBreakpoint;
 const { language, setLanguage } = useInterfaceLanguage();
 const { runExternalIntent } = useAppLock();
 const effectiveRole = shopRole ?? "owner";
 const allowedScreens: Record<"owner"|"manager"|"cashier"|"stockkeeper", Screen[]> = {
  owner: ["Home","POS","Stock","ICU","Debts","Expenses","Returns","Sync","Payments","Reports","Staff","Subscription"],
  manager: ["Home"],
  cashier: ["Home","POS","Debts","Expenses","Sync"],
  stockkeeper: ["Home","Stock"]
 };
 const [businessBrand,setBusinessBrand]=useState<{name:string;logo:string|null;mediaType:"business_logo"|"owner_photo"|null}>({name:"Biashara Yangu",logo:null,mediaType:null});
 useEffect(()=>{if(!shopId||!supabase||isPlatformAdmin)return;let active=true;supabase.from("shops").select("name,hero_media_type,hero_media_url").eq("id",shopId).maybeSingle().then(({data,error})=>{if(!active||error||!data)return;setBusinessBrand({name:data.name||"Biashara Yangu",logo:(data.hero_media_type==="business_logo"||data.hero_media_type==="owner_photo")&&typeof data.hero_media_url==="string"?data.hero_media_url:null,mediaType:data.hero_media_type==="business_logo"||data.hero_media_type==="owner_photo"?data.hero_media_type:null});});const channel=supabase.channel("business-brand-"+shopId).on("postgres_changes",{event:"UPDATE",schema:"public",table:"shops",filter:"id=eq."+shopId},payload=>{const row=payload.new as any;setBusinessBrand({name:row.name||"Biashara Yangu",logo:(row.hero_media_type==="business_logo"||row.hero_media_type==="owner_photo")&&typeof row.hero_media_url==="string"?row.hero_media_url:null,mediaType:row.hero_media_type==="business_logo"||row.hero_media_type==="owner_photo"?row.hero_media_type:null});}).subscribe();return()=>{active=false;void supabase!.removeChannel(channel);};},[shopId,isPlatformAdmin]);
 const [availableBranches,setAvailableBranches]=useState<Array<{id:string;name:string;is_primary:boolean}>>([]);
 const [activeBranchId,setActiveBranchId]=useState<string|null>(null);
 useEffect(()=>{
  if(isPlatformAdmin||!shopId||!supabase||!userId){setAvailableBranches([]);setActiveBranchId(null);return;}
  let active=true;
  const loadBranches=async()=>{
   const {data:all,error}=await supabase!.from("branches").select("id,name,is_primary").eq("shop_id",shopId).eq("active",true).order("is_primary",{ascending:false}).order("name");
   if(!active)return;
   if(error){setAvailableBranches([]);setActiveBranchId(null);setNotice("Imeshindikana kupakia matawi. Tafadhali jaribu tena.");return;}
   let allowed=all??[];
   if(effectiveRole!=="owner"){
    const {data:assignments,error:assignmentError}=await supabase!.from("shop_member_branches").select("branch_id").eq("shop_id",shopId).eq("user_id",userId);
    if(!active)return;
    if(assignmentError){setAvailableBranches([]);setActiveBranchId(null);setNotice("Ruhusa za matawi hazijathibitishwa. Tafadhali jaribu tena.");return;}
    const assigned=new Set((assignments??[]).map((row:any)=>row.branch_id));
    allowed=allowed.filter((row:any)=>assigned.has(row.id));
   }
   setAvailableBranches(allowed);
   setActiveBranchId(current=>allowed.some((row:any)=>row.id===current)?current:(allowed.find((row:any)=>row.is_primary)?.id??allowed[0]?.id??null));
   if(!allowed.length)setNotice("Akaunti hii haijaunganishwa na tawi lolote. Boss lazima akupangie tawi kabla ya kutumia POS au Stock.");
  };
  void loadBranches();
  return()=>{active=false;};
 },[shopId,userId,effectiveRole,isPlatformAdmin]);
 const [managerPermissions,setManagerPermissions]=useState<string[]>([]);
 const [managerPermissionsLoaded,setManagerPermissionsLoaded]=useState(false);
 useEffect(()=>{
  if(isPlatformAdmin||effectiveRole!=="manager"||!shopId||!supabase){setManagerPermissions([]);setManagerPermissionsLoaded(true);return;}
  let active=true;
  setManagerPermissionsLoaded(false);
  supabase.rpc("get_my_shop_permissions",{p_shop_id:shopId}).then(({data,error})=>{
   if(!active)return;
   setManagerPermissions(!error&&Array.isArray(data)?data:[]);
   setManagerPermissionsLoaded(true);
  });
  return ()=>{active=false;};
 },[shopId,effectiveRole,isPlatformAdmin]);
 const managerScreens:Screen[]=["Home"];
 if(managerPermissions.includes("pos.use"))managerScreens.push("POS");
 if(managerPermissions.includes("stock.manage"))managerScreens.push("Stock");
 if(managerPermissions.includes("debts.manage"))managerScreens.push("Debts");
 if(managerPermissions.includes("expenses.manage"))managerScreens.push("Expenses");
 if(managerPermissions.includes("refunds.manage")&&(managerPermissions.includes("sales.view")||managerPermissions.includes("reports.view")))managerScreens.push("Returns");
 if(managerPermissions.includes("sync.manage")||managerPermissions.includes("pos.use"))managerScreens.push("Sync");
 if(managerPermissions.includes("reports.view"))managerScreens.push("Reports");
 const visibleScreens: Screen[] = isPlatformAdmin ? ["Owner","Settings","Calculator"] : [...(effectiveRole==="manager" ? (managerPermissionsLoaded?managerScreens:["Home" as Screen]) : allowedScreens[effectiveRole]),"Settings","Calculator"];
 const [screen,setScreen]=useState<Screen>("Home");
 const [stockWorkspaceTab,setStockWorkspaceTab]=useState<"overview"|"products"|"warehouse"|"out"|"alerts"|"history">("overview");
 const [showMore,setShowMore]=useState(false);
 const [accountEmail,setAccountEmail]=useState("");
 const [accountPhone,setAccountPhone]=useState("");
 const [accountPassword,setAccountPassword]=useState("");
 const [accountPasswordConfirm,setAccountPasswordConfirm]=useState("");
 const [passwordModalOpen,setPasswordModalOpen]=useState(false);
 const [privacyModalOpen,setPrivacyModalOpen]=useState(false);
 const [accountBusy,setAccountBusy]=useState(false);
 const [accountNotice,setAccountNotice]=useState("");
 const [logoBusy,setLogoBusy]=useState(false);
 const [logoNotice,setLogoNotice]=useState("");
 const [confirmRemoveLogo,setConfirmRemoveLogo]=useState(false);
 const screenRef=useRef<Screen>("Home");
 const screenHistory=useRef<Screen[]>([]);
 const navigateTo=(next:Screen)=>{const current=screenRef.current;if(next===current)return;screenHistory.current.push(current);screenRef.current=next;setScreen(next);setShowMore(false);};
 const resetToHome=()=>{screenHistory.current=[];screenRef.current="Home";setScreen("Home");setShowMore(false);};
 const goBack=()=>{if(showMore){setShowMore(false);return true;}const current=screenRef.current;let previous:Screen|undefined;while(screenHistory.current.length){const candidate=screenHistory.current.pop()!;if(visibleScreens.includes(candidate)){previous=candidate;break;}}if(previous){screenRef.current=previous;setScreen(previous);return true;}if(current!=="Home"){screenRef.current="Home";setScreen("Home");return true;}return false;};
 useEffect(()=>{const subscription=BackHandler.addEventListener("hardwareBackPress",()=>goBack());return ()=>subscription.remove();},[showMore,isPlatformAdmin,visibleScreens.join("|")]);
 useEffect(()=>{if(!visibleScreens.includes(screen)){screenHistory.current=[];screenRef.current="Home";resetToHome();}},[screen,shopRole,isPlatformAdmin,visibleScreens.join("|")]);
 useEffect(()=>{if(isPlatformAdmin){screenHistory.current=[];screenRef.current="Owner";setScreen("Owner");}},[isPlatformAdmin]);
 useEffect(()=>{if(screen!=="Settings"||!supabase)return;let active=true;supabase.auth.getUser().then(({data,error})=>{if(!active)return;if(error){setAccountNotice("Imeshindikana kusoma taarifa za akaunti. Tafadhali jaribu tena.");return;}setAccountEmail(data.user?.email??"");setAccountPhone(data.user?.phone??"");});return()=>{active=false;};},[screen,userId]);
 async function updateAccountPassword(){if(!supabase)return;if(accountPassword.length<8){setAccountNotice("Password iwe na angalau herufi 8.");return;}if(accountPassword!==accountPasswordConfirm){setAccountNotice("Password mbili hazifanani.");return;}setAccountBusy(true);setAccountNotice("");const {error}=await supabase.auth.updateUser({password:accountPassword});setAccountBusy(false);if(error){setAccountNotice("Password haikubadilishwa. Tafadhali hakiki taarifa zako ujaribu tena.");return;}setAccountPassword("");setAccountPasswordConfirm("");setAccountNotice("Password imebadilishwa kwa mafanikio.");}
 async function sendBossRecoveryEmail(){if(!supabase||!accountEmail){setAccountNotice("Akaunti hii haina email iliyounganishwa. Tumia njia ya kuingia ya simu au wasiliana na msaada.");return;}setAccountBusy(true);setAccountNotice("");const {error}=await supabase.auth.resetPasswordForEmail(accountEmail,{redirectTo:Platform.OS==="web"&&typeof window!=="undefined"?window.location.origin:"gunxsmartbusiness://auth/callback"});setAccountBusy(false);setAccountNotice(error?"Link haikutumwa. Tafadhali jaribu tena.":"Ikiwa email hii imesajiliwa, link ya kurejesha password imetumwa. Angalia Inbox na Spam.");}
 async function removeStoredBrandAsset(url:string|null){if(!supabase||!url)return;const marker="/object/public/";const markerIndex=url.indexOf(marker);if(markerIndex<0)return;const remainder=url.slice(markerIndex+marker.length);const slashIndex=remainder.indexOf("/");if(slashIndex<1)return;const bucket=remainder.slice(0,slashIndex);const path=decodeURIComponent(remainder.slice(slashIndex+1));if(bucket==="shop-branding"||bucket==="business-assets"){await supabase.storage.from(bucket).remove([path]);}}
 async function changeBusinessLogo(type:"business_logo"|"owner_photo"="business_logo"){if(effectiveRole!=="owner"||isPlatformAdmin)return;setLogoNotice("");const permission=await ImagePicker.requestMediaLibraryPermissionsAsync();if(!permission.granted){setLogoNotice("Ruhusu GUNX kufikia picha ili kuchagua logo.");return;}const result=await runExternalIntent(()=>ImagePicker.launchImageLibraryAsync({mediaTypes:["images"],allowsEditing:true,aspect:[1,1],quality:0.85}));if(result.canceled||!result.assets?.[0])return;const asset=result.assets[0];if(asset.fileSize&&asset.fileSize>5*1024*1024){setLogoNotice("Picha imezidi 5 MB. Chagua picha ndogo.");return;}setLogoBusy(true);try{let publicUrl=asset.uri;if(supabase&&shopId){const {data:userResult,error:userError}=await supabase.auth.getUser();if(userError||!userResult.user)throw new Error("Akaunti haijathibitishwa. Ingia tena.");const localFile=new File(asset.uri);if(!localFile.exists)throw new Error("Picha haipatikani kwenye simu. Chagua picha tena.");const mimeType=asset.mimeType??localFile.type??"image/jpeg";if(!["image/jpeg","image/png","image/webp"].includes(mimeType))throw new Error("Tumia picha ya JPG, PNG au WEBP.");const fileBytes=await localFile.bytes();if(!fileBytes.byteLength)throw new Error("Picha haina data inayoweza kusomwa.");if(fileBytes.byteLength>5*1024*1024)throw new Error("Picha imezidi 5 MB. Chagua picha ndogo.");const extension=mimeType.split("/")[1].replace("jpeg","jpg");const uploadedPath=shopId+"/"+userResult.user.id+"/branding/"+type+"-"+Date.now()+"."+extension;const {error:uploadError}=await supabase.storage.from("business-assets").upload(uploadedPath,fileBytes,{contentType:mimeType,cacheControl:"3600",upsert:false});if(uploadError)throw uploadError;publicUrl=supabase.storage.from("business-assets").getPublicUrl(uploadedPath).data.publicUrl;const {error:updateError}=await supabase.from("shops").update({hero_media_type:type,hero_media_url:publicUrl}).eq("id",shopId);if(updateError){await supabase.storage.from("business-assets").remove([uploadedPath]);throw updateError;}await removeStoredBrandAsset(businessBrand.logo);}setBusinessBrand(current=>({...current,logo:publicUrl,mediaType:type}));setConfirmRemoveLogo(false);setLogoNotice(supabase&&shopId?(type==="business_logo"?"Logo ya biashara imehifadhiwa.":"Picha ya mmiliki imehifadhiwa."):"Picha imewekwa kwenye Demo Mode; haitahifadhiwa baada ya kufunga app.");}catch(error){const reason=error instanceof Error?error.message:String(error);setLogoNotice("Logo haikuhifadhiwa: "+reason.slice(0,180));}finally{setLogoBusy(false);}}
 async function removeBusinessLogo(){if(effectiveRole!=="owner"||isPlatformAdmin||!businessBrand.logo)return;setLogoBusy(true);setLogoNotice("");try{const previousLogo=businessBrand.logo;if(supabase&&shopId){const {error}=await supabase.from("shops").update({hero_media_type:null,hero_media_url:null}).eq("id",shopId);if(error)throw error;await removeStoredBrandAsset(previousLogo);}setBusinessBrand(current=>({...current,logo:null,mediaType:null}));setConfirmRemoveLogo(false);setLogoNotice("Logo imeondolewa kwenye biashara.");}catch(error){setLogoNotice("Logo haikuondolewa. Tafadhali jaribu tena.");}finally{setLogoBusy(false);}}


 const [products,setProducts]=useState<Product[]>(supabaseConfigured ? [] : demoProducts);
 const [productUnitOptions,setProductUnitOptions]=useState<ProductUnitOption[]>([]);
 const [sales,setSales]=useState<Sale[]>(supabaseConfigured ? [] : demoSales);
 const [refundTotal,setRefundTotal]=useState(0);
 const [refunds,setRefunds]=useState<RefundRecord[]>([]);
 const [refundsLoaded,setRefundsLoaded]=useState(!supabaseConfigured);
 const [reportRange,setReportRange]=useState<"today"|"7d"|"30d"|"year"|"all">("30d");
 const [expenses,setExpenses]=useState<Expense[]>(supabaseConfigured ? [] : demoExpenses);
 const [debts,setDebts]=useState<DebtEntry[]>(supabaseConfigured ? [] : [{id:"d1",customerId:"c1",customerName:"Asha M.",saleId:"s-debt-1",originalAmount:12000,amountPaid:2000,balance:10000,createdAt:new Date().toISOString()}]);
 const [customers,setCustomers]=useState<{id:string;name:string;phone?:string|null}[]>([]);
 const expenseSubmitLock=useRef(false);
 const [expenseName,setExpenseName]=useState("");
 const [expenseAmount,setExpenseAmount]=useState("");
 const [voidExpenseId,setVoidExpenseId]=useState<string|null>(null);
 const [voidExpenseReason,setVoidExpenseReason]=useState("");
 const [expensePaymentMethod,setExpensePaymentMethod]=useState<"cash"|"mobile_money"|"bank">("cash");
 const [debtorName,setDebtorName]=useState("");
 const [debtAmount,setDebtAmount]=useState("");
 const [repaymentAmount,setRepaymentAmount]=useState("");
 const [stockInAmounts,setStockInAmounts]=useState<Record<string,string>>({});
 const [stockInUnitOptions,setStockInUnitOptions]=useState<Record<string,string>>({});
 const [stockInCosts,setStockInCosts]=useState<Record<string,string>>({});
 const [stockOutProductId,setStockOutProductId]=useState<string|null>(null);
 const [stockOutQuantity,setStockOutQuantity]=useState("1");
 const [stockOutType,setStockOutType]=useState<"damage"|"loss"|"correction"|"count">("damage");
 const [stockOutReason,setStockOutReason]=useState("");
 const [stockOutKey,setStockOutKey]=useState<string|null>(null);
 const [stockOutBusy,setStockOutBusy]=useState(false);
 const stockOutSubmitLock=useRef(false);
 const stockOutScrollRef=useRef<ScrollView|null>(null);
 const [stockAdjustmentHistory,setStockAdjustmentHistory]=useState<any[]>([]);
 const [stockPanelBranchId,setStockPanelBranchId]=useState<string|null>(null);
 const [branchStockAlerts,setBranchStockAlerts]=useState<any[]>([]);
 const [stockAlertsContextKey,setStockAlertsContextKey]=useState<string|null>(null);
 const stockPanelRequest=useRef(0);
 const stockAlertRequest=useRef(0);
 const [stockAlertSoundEnabled,setStockAlertSoundEnabled]=useState(true);
 const stockAlertSoundBranchRef=useRef<string|null>(null);
 const seenStockAlertIdsRef=useRef<Set<string>>(new Set());
 const stockAlertSoundStorageKey="gunx:stock-alert-sound:"+String(userId??"guest");
 useEffect(()=>{let active=true;AsyncStorage.getItem(stockAlertSoundStorageKey).then(value=>{if(active&&value!==null)setStockAlertSoundEnabled(value==="true");}).catch(()=>{});return()=>{active=false;};},[stockAlertSoundStorageKey]);
 useEffect(()=>()=>{disposeStockAlertSound();},[]);
 useEffect(()=>{if(!activeBranchId)return;const branchKey=String(userId??"guest")+":"+activeBranchId;if(stockAlertsContextKey!==branchKey)return;const activeIds=branchStockAlerts.filter(alert=>alert.branch_id===activeBranchId&&alert.status==="active").map(alert=>String(alert.alert_id));if(stockAlertSoundBranchRef.current!==branchKey){stockAlertSoundBranchRef.current=branchKey;seenStockAlertIdsRef.current=new Set(activeIds);return;}const newAlert=activeIds.some(id=>!seenStockAlertIdsRef.current.has(id));activeIds.forEach(id=>seenStockAlertIdsRef.current.add(id));if(newAlert&&stockAlertSoundEnabled)void playStockAlertSound().catch(()=>{});},[branchStockAlerts,activeBranchId,stockAlertsContextKey,userId,stockAlertSoundEnabled]);
 function toggleStockAlertSound(){const next=!stockAlertSoundEnabled;setStockAlertSoundEnabled(next);void AsyncStorage.setItem(stockAlertSoundStorageKey,String(next)).catch(()=>setNotice(language==="sw"?"Mpangilio wa sauti haukuhifadhiwa.":"Sound preference could not be saved."));}
 function previewStockAlertSound(){void playStockAlertSound().catch(()=>setNotice(language==="sw"?"Sauti haikuweza kuchezwa kwenye kifaa hiki.":"The alert sound could not be played on this device."));}
 const [pendingStockReceipts,setPendingStockReceipts]=useState<Record<string,{key:string;quantity:number;branchId:string;unitOptionId:string|null;unitCost:number}>>({});
 const [openingCash,setOpeningCash]=useState("0");
 const [countedCash,setCountedCash]=useState("");
 const [dailyCloseSummary,setDailyCloseSummary]=useState<any>(null);
 const [paymentProviderBreakdown,setPaymentProviderBreakdown]=useState<any[]>([]);
 const [branchCloseHistory,setBranchCloseHistory]=useState<any[]>([]);
 const [dailyCloseBusy,setDailyCloseBusy]=useState(false);
 const [dailyCloseKey,setDailyCloseKey]=useState<string|null>(null);
 const [pharmacyProductId,setPharmacyProductId]=useState("");
 const [pharmacyGenericName,setPharmacyGenericName]=useState("");
 const [pharmacyBrandName,setPharmacyBrandName]=useState("");
 const [pharmacyStrength,setPharmacyStrength]=useState("");
 const [pharmacyDosageForm,setPharmacyDosageForm]=useState("Tablet");
 const [pharmacyBaseUnit,setPharmacyBaseUnit]=useState("tablet");
 const [pharmacyPackUnit,setPharmacyPackUnit]=useState("strip");
 const [pharmacyUnitsPerPack,setPharmacyUnitsPerPack]=useState("10");
 const [pharmacyRequiresPrescription,setPharmacyRequiresPrescription]=useState(false);
 const [pharmacyBatchNumber,setPharmacyBatchNumber]=useState("");
 const [pharmacyBatchExpiry,setPharmacyBatchExpiry]=useState("");
 const [pharmacyBatchQuantity,setPharmacyBatchQuantity]=useState("1");
 const [pharmacyBatchUnitCost,setPharmacyBatchUnitCost]=useState("0");
 const [pharmacySupplier,setPharmacySupplier]=useState("");
 const [pharmacyBatches,setPharmacyBatches]=useState<any[]>([]);
 const [pharmacyProductDetails,setPharmacyProductDetails]=useState<any[]>([]);
 const [pharmacyExpiryAlerts,setPharmacyExpiryAlerts]=useState<any[]>([]);
 const [pharmacyReceiptKey,setPharmacyReceiptKey]=useState<string|null>(null);
 const [pharmacyOpeningKey,setPharmacyOpeningKey]=useState<string|null>(null);
 const [selectedPharmacyBatchId,setSelectedPharmacyBatchId]=useState<string|null>(null);
 const [pharmacyAdjustment,setPharmacyAdjustment]=useState("-1");
 const [pharmacyAdjustmentReason,setPharmacyAdjustmentReason]=useState("");
 const [pharmacyAdjustmentKey,setPharmacyAdjustmentKey]=useState<string|null>(null);
 const [refundReason,setRefundReason]=useState("");
 const [refundKeys,setRefundKeys]=useState<Record<string,string>>({});
 const [repaymentKeys,setRepaymentKeys]=useState<Record<string,string>>({});
 const [refundQuantities,setRefundQuantities]=useState<Record<string,string>>({});
 const [cart,setCart]=useState<CartLine[]>([]);
 const [notice,setNotice]=useState(supabaseConfigured ? "" : "Huduma za biashara hazijaunganishwa. Wasiliana na msimamizi.");
 useEffect(()=>{setNotice(current=>{if(current==="Data ya mwisho iliyohifadhiwa kwenye simu inaonyeshwa. Inatafuta taarifa mpya mtandaoni."||current==="Data ya mwisho iliyohifadhiwa kwenye kifaa chako inaonyeshwa. Tunatafuta taarifa mpya kutoka kwenye seva. Tafadhali subiri..."||current==="Showing the last data saved on your device. Looking for updated information from the server. Please wait...")return language==="sw"?"Data ya mwisho iliyohifadhiwa kwenye kifaa chako inaonyeshwa. Tunatafuta taarifa mpya kutoka kwenye seva. Tafadhali subiri...":"Showing the last data saved on your device. Looking for updated information from the server. Please wait...";return current;});},[language]);
 const [cloudLoading,setCloudLoading]=useState(false);
 const [pendingCheckoutKey,setPendingCheckoutKey]=useState<string | null>(null);
 const [isConnected,setIsConnected]=useState<boolean | null>(null);
 const [hasShopProductCache,setHasShopProductCache]=useState(false);
 const [pendingOutbox,setPendingOutbox]=useState<PendingSale[]>([]);
 useEffect(()=>{
  if(!supabaseConfigured)return;
  setProducts([]);setProductUnitOptions([]);
  setSales([]);
  setExpenses([]);
  setDebts([]);
  setCustomers([]);
  setRefundTotal(0);
  setRefunds([]);
  setRefundsLoaded(false);
  setPendingOutbox([]);
  setHasShopProductCache(false);
 },[shopId,userId,isPlatformAdmin]);
 useEffect(()=>{
  if(isPlatformAdmin||!supabaseConfigured||!supabase||!shopId||(effectiveRole!=="owner"&&effectiveRole!=="cashier")){setCustomers([]);return;}
  let active=true;
  supabase.from("customers").select("id,name,phone").eq("shop_id",shopId).order("name",{ascending:true}).limit(200)
   .then(({data,error})=>{if(!active)return;if(error){setNotice("Orodha ya wateja haijapakiwa. Unaweza kujaribu tena.");return;}setCustomers((data??[]).map((row:any)=>({id:row.id,name:row.name,phone:row.phone??null})));});
  return()=>{active=false;};
 },[shopId,userId,effectiveRole,isPlatformAdmin]);
 const syncingOutboxRef=useRef(false);
 const cartTotal=useMemo(()=>cart.reduce((sum,line)=>{const product=products.find(p=>p.id===line.productId);return sum+(line.unitPrice??(product?.sellingPrice||0)*(line.unitMultiplier??1))*line.quantity;},0),[cart,products]);
 const lowStock=products.filter(p=>p.stockQuantity<=p.reorderLevel).length;
 const saleDebtEntries:DebtEntry[]=sales.filter(sale=>sale.status==="partially_paid"&&sale.balance>0&&Boolean(sale.customerId)).map(sale=>({
  id:"sale:"+sale.id,customerId:sale.customerId!,customerName:sale.customerName??customers.find(customer=>customer.id===sale.customerId)?.name??"Mteja",
  saleId:sale.id,originalAmount:sale.total,amountPaid:sale.amountPaid,balance:sale.balance,createdAt:sale.createdAt
 }));
 const visibleDebts=[...saleDebtEntries,...debts];
 const outstandingDebt=visibleDebts.reduce((sum,d)=>sum+d.balance,0);
 const reportStart=useMemo(()=>{const now=new Date();const start=new Date(now);if(reportRange==="today")start.setHours(0,0,0,0);else if(reportRange==="7d"){start.setDate(start.getDate()-6);start.setHours(0,0,0,0);}else if(reportRange==="30d"){start.setDate(start.getDate()-29);start.setHours(0,0,0,0);}else if(reportRange==="year"){start.setMonth(0,1);start.setHours(0,0,0,0);}else return null;return start;},[reportRange]);
 const reportSales=useMemo(()=>reportStart?sales.filter(sale=>new Date(sale.createdAt)>=reportStart&&new Date(sale.createdAt)<=new Date()):sales,[sales,reportStart]);
 const reportExpenses=useMemo(()=>reportStart?expenses.filter(expense=>{
  const expenseDate=new Date((expense.expenseDate??expense.createdAt).slice(0,10)+"T00:00:00");
  return expenseDate>=reportStart && expenseDate<=new Date();
 }):expenses,[expenses,reportStart]);
 const reportRefundTotal=useMemo(()=>{
  if(!refundsLoaded)return reportRange==="all"?refundTotal:null;
  return refunds.filter(refund=>!reportStart || (new Date(refund.createdAt)>=reportStart && new Date(refund.createdAt)<=new Date()))   .reduce((sum,refund)=>sum+refund.amount,0);
 },[refunds,refundsLoaded,reportRange,reportStart,refundTotal]);
 const reportRefundRecords=useMemo(()=>refunds.filter(refund=>!reportStart || (new Date(refund.createdAt)>=reportStart && new Date(refund.createdAt)<=new Date())),[refunds,reportStart]);
 const reportSalesValue=totalSales(reportSales,reportRefundTotal??0);
 const reportExpenseValue=reportExpenses.reduce((sum,expense)=>sum+expense.amount,0);
 const reportProfit=!refundsLoaded||reportRefundTotal===null?null:netProfit(reportSales,reportExpenses,reportRefundRecords);
 useEffect(() => {
  const unsubscribe=NetInfo.addEventListener(state=>setIsConnected(Boolean(state.isConnected)));
  NetInfo.fetch().then(state=>setIsConnected(Boolean(state.isConnected)));
  return unsubscribe;
 },[]);
 useEffect(() => {
  if(isPlatformAdmin||!shopId||!activeBranchId)return;
  let active=true;
  Promise.all([readPendingSales(shopId,userId,effectiveRole),readCachedProducts(shopId,userId,effectiveRole,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"",activeBranchId)]).then(([items,cached])=>{
   if(!active)return;
   setPendingOutbox(items);
   if(cached.length){
    const reserved=new Map<string,number>();
    items.forEach(item=>item.items.forEach(line=>reserved.set(line.product_id,(reserved.get(line.product_id)??0)+line.quantity)));
    setProducts(cached.map(product=>({...product,stockQuantity:Math.max(0,product.stockQuantity-(reserved.get(product.id)??0))})));
    setHasShopProductCache(true);
   }
   if(items.length)setSales(current=>[...items.map(item=>({...item.sale})),...current.filter(sale=>!items.some(item=>item.sale.id===sale.id))]);
  });
  return ()=>{active=false;};
 },[shopId,userId,effectiveRole,managerPermissions.join(","),isPlatformAdmin,activeBranchId]);
 useEffect(() => {
  const client=supabase;
  if(businessMode==="pharmacy")return; // Never sync pharmacy tickets through the generic checkout RPC.
  if(isPlatformAdmin||!supabaseConfigured||!client||!shopId||!activeBranchId||isConnected!==true||pendingOutbox.length===0||syncingOutboxRef.current)return;
  syncingOutboxRef.current=true;
  const sync=async()=>{
   let remaining=[...pendingOutbox];
   for(const item of pendingOutbox){
    if(item.syncIssue)continue;
    try{
     if(!item.branchId)throw new Error("BRANCH_REQUIRED: mauzo ya zamani offline hayana tawi lililothibitishwa; yahakikiwe na Boss.");
      const result=await submitCheckout({shopId:item.shopId,branchId:item.branchId,idempotencyKey:item.idempotencyKey,items:item.items,paymentMethod:"cash",expectedTotal:item.sale.total});
     const {data:confirmedSales}=await client.rpc("get_branch_sales",{p_shop_id:shopId,p_branch_id:activeBranchId,p_sale_id:result.saleId});
     const confirmedSale=confirmedSales?.[0] ?? null;
     setSales(current=>current.map(sale=>sale.id===item.sale.id?(confirmedSale?{
      id:confirmedSale.id,receiptNumber:confirmedSale.receipt_number,createdAt:confirmedSale.created_at,
      lines:(confirmedSale.sale_items??[]).map((line:any)=>({id:line.id,productId:line.product_id??"",productName:line.product_name_snapshot,quantity:Number(line.quantity),unitPrice:Number(line.unit_price),unitCost:Number(line.unit_cost_snapshot),lineTotal:Number(line.line_total),saleUnitName:line.sale_unit_name??undefined,saleUnitQuantity:line.sale_unit_quantity==null?undefined:Number(line.sale_unit_quantity),unitConversionFactor:line.unit_conversion_factor==null?undefined:Number(line.unit_conversion_factor),saleUnitPrice:line.sale_unit_price==null?undefined:Number(line.sale_unit_price)})),
      subtotal:Number(confirmedSale.subtotal),discount:Number(confirmedSale.discount),total:Number(confirmedSale.total),amountPaid:Number(confirmedSale.amount_paid),balance:Math.max(0,Number(confirmedSale.total)-Number(confirmedSale.amount_paid)),paymentMethod:confirmedSale.payments?.[0]?.method??"cash",status:confirmedSale.status==="partially_paid"?"partially_paid":"completed",customerId:confirmedSale.customer_id??undefined,customerName:customers.find(customer=>customer.id===confirmedSale.customer_id)?.name
     }:{...sale,id:result.saleId,receiptNumber:result.receiptNumber,total:result.total,subtotal:result.total,amountPaid:result.total,balance:0,status:"completed"}):sale));
     remaining=remaining.filter(entry=>entry.idempotencyKey!==item.idempotencyKey);
     setPendingOutbox([...remaining]);
     await writePendingSales(shopId,userId,effectiveRole,remaining);
     setNotice("Mauzo ya offline yamesawazishwa: "+result.receiptNumber);
    }catch(error){
     const message=error instanceof Error?error.message:"";
     const issue=message.includes("PRICE_CHANGED")?"PRICE_CHANGED":message.includes("Insufficient stock")?"STOCK_CHANGED":"SYNC_FAILED";
     remaining=remaining.map(entry=>entry.idempotencyKey===item.idempotencyKey?{...entry,syncIssue:issue}:entry);
     setPendingOutbox([...remaining]);
     await writePendingSales(shopId,userId,effectiveRole,remaining);
     setNotice(issue==="PRICE_CHANGED"?"Bei imebadilika. Mauzo yamesimamishwa kwa ukaguzi wa mmiliki; hakuna bei mpya iliyokubaliwa.":issue==="STOCK_CHANGED"?"Stock ya server haitoshi. Mauzo yamesimamishwa kwa ukaguzi wa mmiliki.":"Mauzo "+item.sale.receiptNumber+" bado yanasubiri mtandao/server. Hayajatumwa mara mbili.");
     break;
    }
   }
   const [{data:latestProducts,error:productsError},{data:branchRows,error:branchError}]=await Promise.all([client.rpc("get_shop_products",{p_shop_id:shopId}),client.rpc("get_branch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId})]);
   if(!productsError&&!branchError&&latestProducts){const stockMap=new Map((branchRows??[]).map((row:any)=>[row.product_id,row]));const mapped=latestProducts.map((p:any)=>{const stock:any=stockMap.get(p.id);return {id:p.id,name:p.name,sku:p.sku??"",imageUrl:p.image_url??null,unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(stock?.quantity??0),reorderLevel:Number(stock?.reorder_level??p.reorder_level),active:p.active};});setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"",activeBranchId??"");}
   syncingOutboxRef.current=false;
  };
  void sync();
 },[shopId,userId,effectiveRole,isConnected,pendingOutbox,isPlatformAdmin,businessMode,activeBranchId]);
 useEffect(() => {
  if (isPlatformAdmin || !supabaseConfigured || !supabase || !shopId || !activeBranchId || (effectiveRole !== "owner" && effectiveRole !== "manager")) return;
  let active = true;
  setCloudLoading(true);
  Promise.all([readCachedBusinessSnapshot(shopId,userId,effectiveRole,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"",activeBranchId??""),readPendingSales(shopId,userId,effectiveRole)]).then(([snapshot,pending])=>{
   if(!active||!snapshot)return;
   const branchPending=pending.filter(item=>item.branchId===activeBranchId);
   setSales([...branchPending.map(item=>({...item.sale})),...snapshot.sales.filter(sale=>!branchPending.some(item=>item.sale.id===sale.id))]);
   setExpenses(snapshot.expenses);
   setDebts(snapshot.debts);
   setRefundTotal(snapshot.refundTotal);
   setNotice(language==="sw"?"Data ya mwisho iliyohifadhiwa kwenye kifaa chako inaonyeshwa. Tunatafuta taarifa mpya kutoka kwenye seva. Tafadhali subiri...":"Showing the last data saved on your device. Looking for updated information from the server. Please wait...");
  });
  Promise.all([supabase.rpc("get_shop_products",{p_shop_id:shopId}),supabase.rpc("get_branch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId})])
   .then(([productsResult,stockResult]) => {
    if (!active) return;
    if (productsResult.error||stockResult.error) setNotice("Imeshindikana kupakia stock ya tawi. Tafadhali jaribu tena.");
    else { const stockMap=new Map((stockResult.data??[]).map((row:any)=>[row.product_id,row]));const mapped=(productsResult.data ?? []).map((p:any) => {const stock:any=stockMap.get(p.id);return {id:p.id,name:p.name,sku:p.sku ?? "",imageUrl:p.image_url??null,unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(stock?.quantity??0),reorderLevel:Number(stock?.reorder_level??p.reorder_level),active:p.active};});setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"",activeBranchId); }
    setCloudLoading(false);
   });
  Promise.all([
   supabase.rpc("get_branch_sales",{p_shop_id:shopId,p_branch_id:activeBranchId}),
   supabase.from("expenses").select("id,description,category,amount,expense_date,created_at,created_by,voided_at,voided_by,void_reason").eq("shop_id",shopId).eq("branch_id",activeBranchId).order("created_at",{ascending:false}),
   supabase.from("debts").select("id,customer_id,description,original_amount,balance,created_at,customers(name)").eq("shop_id",shopId).eq("branch_id",activeBranchId).order("created_at",{ascending:false}),
   supabase.from("sale_refunds").select("sale_id,refund_total,created_at,sale_refund_items(sale_item_id,quantity),sales!inner(branch_id)").eq("shop_id",shopId).eq("sales.branch_id",activeBranchId)
  ]).then(async([salesResult,expensesResult,debtsResult,refundsResult]) => {
   if(!active) return;
   const mappedSales:Sale[]|null=!salesResult.error&&salesResult.data?salesResult.data.map((r:any):Sale=>({id:r.id,receiptNumber:r.receipt_number,createdAt:r.created_at,lines:(r.sale_items??[]).map((x:any)=>({id:x.id,productId:x.product_id??"",productName:x.product_name_snapshot,quantity:Number(x.quantity),unitPrice:Number(x.unit_price),unitCost:x.unit_cost_snapshot==null?Number.NaN:Number(x.unit_cost_snapshot),lineTotal:Number(x.line_total),saleUnitName:x.sale_unit_name??undefined,saleUnitQuantity:x.sale_unit_quantity==null?undefined:Number(x.sale_unit_quantity),unitConversionFactor:x.unit_conversion_factor==null?undefined:Number(x.unit_conversion_factor),saleUnitPrice:x.sale_unit_price==null?undefined:Number(x.sale_unit_price)})),subtotal:Number(r.subtotal),discount:Number(r.discount),total:Number(r.total),amountPaid:Number(r.amount_paid),balance:Math.max(0,Number(r.total)-Number(r.amount_paid)),paymentMethod:r.payments?.[0]?.method??"cash",status:r.status==="refunded"?"refunded":r.status==="partially_paid"?"partially_paid":r.status==="voided"?"voided":"completed",customerId:r.customer_id??undefined,customerName:customers.find(customer=>customer.id===r.customer_id)?.name})):null;
   const mappedExpenses=!expensesResult.error&&expensesResult.data?expensesResult.data.map((e:any)=>({id:e.id,description:e.description,category:e.category,amount:Number(e.amount),expenseDate:e.expense_date,createdAt:e.created_at,createdBy:e.created_by,voidedAt:e.voided_at,voidedBy:e.voided_by,voidReason:e.void_reason})):null;
   const mappedDebts=!debtsResult.error&&debtsResult.data?debtsResult.data.map((d:any)=>({id:d.id,customerId:d.customer_id,customerName:d.customers?.[0]?.name??"Mteja",saleId:"manual",originalAmount:Number(d.original_amount),amountPaid:Number(d.original_amount)-Number(d.balance),balance:Number(d.balance),createdAt:d.created_at})):null;
   const mappedRefunds=!refundsResult.error&&refundsResult.data?refundsResult.data.reduce((sum:number,row:any)=>sum+Number(row.refund_total),0):null;
   // Read cost snapshots only through get_branch_sales, whose SECURITY DEFINER contract applies the business-role gate.
   const saleItemCosts=new Map<string,number>();
   (salesResult.data??[]).forEach((sale:any)=>(sale.sale_items??[]).forEach((item:any)=>{
    if(item.unit_cost_snapshot!==null&&item.unit_cost_snapshot!==undefined&&Number.isFinite(Number(item.unit_cost_snapshot)))saleItemCosts.set(item.id,Number(item.unit_cost_snapshot));
   }));
   const refundRows=refundsResult.data??[];
   const mappedRefundRecords:RefundRecord[]|null=!refundsResult.error?refundRows.map((row:any)=>{
    const items=row.sale_refund_items??[];
    const costsAvailable=!salesResult.error&&items.every((item:any)=>saleItemCosts.has(item.sale_item_id));
    const returnedCost=costsAvailable?items.reduce((sum:number,item:any)=>sum+Number(item.quantity)*saleItemCosts.get(item.sale_item_id)!,0):Number.NaN;
    return {saleId:row.sale_id,amount:Number(row.refund_total),createdAt:row.created_at,returnedCost,items:items.map((item:any)=>({saleItemId:item.sale_item_id,quantity:Number(item.quantity),returnedCost:costsAvailable?Number(item.quantity)*saleItemCosts.get(item.sale_item_id)!:Number.NaN}))};
   }):null;
   const [pending]=await Promise.all([readPendingSales(shopId,userId,effectiveRole)]);
   if(!active)return;
   const branchPending=pending.filter(item=>item.branchId===activeBranchId);
   if(mappedSales)setSales([...branchPending.map(item=>({...item.sale})),...mappedSales.filter(sale=>!branchPending.some(item=>item.sale.id===sale.id))]);
   if(mappedExpenses)setExpenses(mappedExpenses);
   if(mappedDebts)setDebts(mappedDebts);
   if(mappedRefunds!==null)setRefundTotal(mappedRefunds);
   if(mappedRefundRecords!==null){setRefunds(mappedRefundRecords);setRefundsLoaded(true);}else setRefundsLoaded(false);
   if(mappedSales&&mappedExpenses&&mappedDebts&&mappedRefunds!==null){
    await writeCachedBusinessSnapshot(shopId,userId,effectiveRole,{sales:mappedSales,expenses:mappedExpenses,debts:mappedDebts,refundTotal:mappedRefunds,cachedAt:new Date().toISOString()},effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"",activeBranchId);
   }
  });
  return () => { active = false; };
 },[shopId,userId,effectiveRole,managerPermissions.join(","),isPlatformAdmin,activeBranchId]);
 useEffect(()=>{
  if(isPlatformAdmin||!supabaseConfigured||!supabase||!shopId||!activeBranchId||effectiveRole!=="cashier")return;
  let active=true;
  supabase.from("expenses").select("id,description,category,amount,expense_date,created_at,created_by,voided_at,voided_by,void_reason")
   .eq("shop_id",shopId).eq("branch_id",activeBranchId).eq("created_by",userId)
   .order("created_at",{ascending:false}).then(({data,error})=>{
    if(!active)return;
    if(error){setNotice("Gharama zako hazijapakiwa. Tafadhali jaribu tena.");return;}
    setExpenses((data??[]).map((e:any)=>({id:e.id,description:e.description,category:e.category,amount:Number(e.amount),expenseDate:e.expense_date,createdAt:e.created_at,createdBy:e.created_by,voidedAt:e.voided_at,voidedBy:e.voided_by,voidReason:e.void_reason})));
   });
  return()=>{active=false;};
 },[shopId,userId,effectiveRole,isPlatformAdmin,activeBranchId]);
 useEffect(()=>{
  if(isPlatformAdmin||!supabaseConfigured||!supabase||!shopId||!activeBranchId||(effectiveRole!=="cashier"&&effectiveRole!=="stockkeeper"))return;
  let active=true;
  Promise.all([supabase.rpc("get_shop_products",{p_shop_id:shopId}),supabase.rpc("get_branch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId})]).then(([productsResult,stockResult])=>{
   if(!active)return;
   if(productsResult.error||stockResult.error){setNotice("Bidhaa na stock ya tawi hazijapakiwa. Tafadhali jaribu tena.");return;}
   const stockMap=new Map((stockResult.data??[]).map((row:any)=>[row.product_id,row]));
   const mapped=(productsResult.data??[]).map((p:any)=>{const stock:any=stockMap.get(p.id);return {id:p.id,name:p.name,sku:p.sku??"",imageUrl:p.image_url??null,unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(stock?.quantity??0),reorderLevel:Number(stock?.reorder_level??p.reorder_level),active:p.active};});
   setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,"",activeBranchId);
  });
  return()=>{active=false;};
 },[shopId,userId,effectiveRole,isPlatformAdmin,activeBranchId]);

 async function voidExpense(expenseId:string) {
  const reason=voidExpenseReason.trim();
  if(reason.length<3){setNotice("Andika sababu ya kughairi gharama (angalau herufi 3).");return;}
  if(!supabase||!shopId){setNotice("Hakuna duka lililounganishwa.");return;}
  if(isConnected===false){setNotice("Unganisha intaneti kabla ya kughairi gharama.");return;}
  setCloudLoading(true);
  const {error}=await supabase.rpc("void_branch_expense",{p_shop_id:shopId,p_expense_id:expenseId,p_reason:reason});
  setCloudLoading(false);
  if(error){setNotice(error.message?.includes("BRANCH_DAY_CLOSED")?"Ripoti imefungwa; gharama haiwezi kubadilishwa.":"Gharama haikughairiwa. Hakiki ruhusa na ujaribu tena.");return;}
  const now=new Date().toISOString();
  setExpenses(current=>current.map(item=>item.id===expenseId?{...item,voidedAt:now,voidedBy:userId,voidReason:reason}:item));
  setVoidExpenseId(null);setVoidExpenseReason("");setNotice("Gharama imeghairiwa na historia imehifadhiwa.");
 }
  async function loadBranchStockAlerts(branchId=activeBranchId){
  const requestId=++stockAlertRequest.current;
  if(!supabase||!shopId||!branchId){setBranchStockAlerts([]);setStockAlertsContextKey(null);return;}
  const {data,error}=await supabase.rpc("get_my_branch_stock_alerts",{p_shop_id:shopId,p_branch_id:branchId});
  if(requestId!==stockAlertRequest.current||branchId!==activeBranchId)return;
  setBranchStockAlerts(error?[]:(data??[]).filter((alert:any)=>alert.branch_id===branchId));
  setStockAlertsContextKey(error?null:String(userId??"guest")+":"+branchId);
 }
 async function loadBranchStockPanel(branchId=activeBranchId){
  const requestId=++stockPanelRequest.current;
  if(!supabase||!shopId||!branchId){setStockAdjustmentHistory([]);setStockPanelBranchId(null);void loadBranchStockAlerts(null);return;}
  setStockAdjustmentHistory([]);setStockPanelBranchId(null);
  const {data,error}=await supabase.from("branch_stock_adjustments").select("id,product_id,adjustment_type,quantity_before,quantity_after,quantity_change,reason,created_at").eq("shop_id",shopId).eq("branch_id",branchId).order("created_at",{ascending:false}).limit(30);
  if(requestId!==stockPanelRequest.current||branchId!==activeBranchId)return;
  setStockAdjustmentHistory(error?[]:(data??[]));
  setStockPanelBranchId(branchId);
  void loadBranchStockAlerts(branchId);
 }
 async function markBranchStockAlertRead(alertId:string){
  if(!supabase)return;
  const {error}=await supabase.rpc("mark_branch_stock_alert_read",{p_alert_id:alertId});
  if(!error)setBranchStockAlerts(current=>current.map(alert=>alert.alert_id===alertId?{...alert,read_at:alert.read_at??new Date().toISOString()}:alert));
 }
 useEffect(()=>{if(screen==="Stock"&&businessMode!=="pharmacy"&&supabaseConfigured)void loadBranchStockPanel(activeBranchId);else{stockPanelRequest.current++;setStockAdjustmentHistory([]);setStockPanelBranchId(null);}},[screen,shopId,activeBranchId,businessMode]);
 useEffect(()=>{if(isPlatformAdmin||!supabaseConfigured||!activeBranchId||businessMode==="pharmacy")return;void Promise.all([loadBranchStockAlerts(activeBranchId),refreshProductsFromCloud()]);const poll=setInterval(()=>{if(AppState.currentState==="active")void Promise.all([loadBranchStockAlerts(activeBranchId),refreshProductsFromCloud()]);},45000);return()=>clearInterval(poll);},[shopId,userId,activeBranchId,businessMode,isPlatformAdmin]);
 async function refreshProductsFromCloud() {
   if(!supabase||!shopId||!activeBranchId)return;
   const [{data,error},{data:branchRows,error:branchError},unitOptions]=await Promise.all([supabase.rpc("get_shop_products",{p_shop_id:shopId}),supabase.rpc("get_branch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId}),businessMode==="general_business"?loadProductUnitOptions(shopId).catch(()=>[]):Promise.resolve([])]);
   if(!error&&!branchError&&data){const stockMap=new Map((branchRows??[]).map((row:any)=>[row.product_id,row]));const mapped=data.map((p:any)=>{const stock:any=stockMap.get(p.id);return {id:p.id,name:p.name,sku:p.sku??"",imageUrl:p.image_url??null,unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(stock?.quantity??0),reorderLevel:Number(stock?.reorder_level??p.reorder_level),active:p.active};});setProducts(mapped);setProductUnitOptions(unitOptions);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"",activeBranchId);}
  }
 function add(p:Product,unit?:string,unitMultiplier=1,unitOptionId?:string,unitPrice?:number) { if(pendingCheckoutKey){setNotice("Malizia au thibitisha mauzo yaliyosubiri kabla ya kubadilisha cart.");return;} setCart(current=>{if(businessMode!=="pharmacy"&&current.some(x=>x.productId===p.id&&(x.unitOptionId??"")!==(unitOptionId??""))){setNotice("Chagua kipimo kimoja cha "+p.name+" kwa mauzo haya. Ondoa kipimo kingine kwanza.");return current;}const existing=current.find(x=>x.productId===p.id&&(x.unit??"")===(unit??""));const q=(existing?.quantity||0)+1;const totalForProduct=current.filter(x=>x.productId===p.id).reduce((sum,x)=>sum+x.quantity*(x.unitMultiplier??1),0)+unitMultiplier;if(totalForProduct>p.stockQuantity){setNotice("Stock limit reached for "+p.name);return current;}return existing?current.map(x=>x.productId===p.id&&(x.unit??"")===(unit??"")?{...x,quantity:q,unitMultiplier,unitOptionId,unitPrice}:x):[...current,{productId:p.id,quantity:1,unit,unitMultiplier,unitOptionId,unitPrice}];});setNotice(p.name+" added to cart."); }
 function decreaseCart(productId:string,unit?:string) { if(pendingCheckoutKey){setNotice("Thibitisha mauzo yanayosubiri kabla ya kubadilisha kikapu.");return;} setCart(current=>current.flatMap(line=>line.productId===productId&&(line.unit??"")===(unit??"")?(line.quantity<=1?[]:[{...line,quantity:line.quantity-1}]):[line])); }
 function setCartLineQuantity(productId:string,quantity:number,unit?:string) {
  if(pendingCheckoutKey){setNotice("Thibitisha mauzo yanayosubiri kabla ya kubadilisha kikapu.");return;}
  if(!Number.isInteger(quantity)||quantity<1){setNotice("Weka idadi kamili iliyo zaidi ya sifuri.");return;}
  const product=products.find(item=>item.id===productId);
  if(!product){setNotice("Bidhaa haipatikani kwenye orodha.");return;}
  setCart(current=>{
   const target=current.find(line=>line.productId===productId&&(line.unit??"")===(unit??""));
   if(!target)return current;
   const otherUnits=current.filter(line=>line.productId===productId&&line!==target).reduce((sum,line)=>sum+line.quantity*(line.unitMultiplier??1),0);
   const requested=otherUnits+quantity*(target.unitMultiplier??1);
   if(requested>product.stockQuantity){setNotice("Stock haitoshi. Kiasi cha juu kinachopatikana ni "+Math.max(0,Math.floor((product.stockQuantity-otherUnits)/(target.unitMultiplier??1)))+".");return current;}
   setNotice("Idadi ya "+product.name+" imesasishwa.");
   return current.map(line=>line===target?{...line,quantity}:line);
  });
 }
 async function loadBranchDailySummary(){
  if(!supabase||!shopId||!activeBranchId){setDailyCloseSummary(null);return;}
  const [summary,history,providerRows]=await Promise.all([
   supabase.rpc("get_branch_daily_summary",{p_shop_id:shopId,p_branch_id:activeBranchId,p_business_date:null}),
   supabase.from("branch_daily_closings").select("business_date,gross_sales,refund_total,net_sales,expected_cash,counted_cash,cash_difference,sale_count").eq("shop_id",shopId).eq("branch_id",activeBranchId).order("business_date",{ascending:false}).limit(14),
   supabase.rpc("get_branch_payment_provider_breakdown",{p_shop_id:shopId,p_branch_id:activeBranchId,p_business_date:null})
  ]);
  if(summary.error){setDailyCloseSummary(null);setNotice("Muhtasari wa tawi haujapakiwa. Tafadhali jaribu tena.");return;}
  setDailyCloseSummary(summary.data);if(!history.error)setBranchCloseHistory(history.data??[]);
  setPaymentProviderBreakdown(providerRows.error?[]:(providerRows.data??[]));
 }
 useEffect(()=>{if(screen==="Reports"&&supabaseConfigured&&supabase&&shopId&&activeBranchId)void loadBranchDailySummary();},[screen,shopId,activeBranchId]);
 useEffect(()=>{setDailyCloseKey(null);setDailyCloseSummary(null);setBranchCloseHistory([]);setPaymentProviderBreakdown([]);},[activeBranchId]);
 async function closeBranchDay(){
  if(!supabase||!shopId||!activeBranchId){setNotice("Chagua tawi kabla ya kufunga siku.");return;}
  const opening=Number(openingCash),counted=Number(countedCash);
  if(!Number.isFinite(opening)||opening<0||!Number.isFinite(counted)||counted<0){setNotice("Weka opening cash na counted cash sahihi.");return;}
  if(dailyCloseSummary?.is_closed){setNotice("Tawi hili tayari limefungwa kwa leo.");return;}
  const key=dailyCloseKey??makeIdempotencyKey();if(!dailyCloseKey)setDailyCloseKey(key);
  setDailyCloseBusy(true);
  const {data,error}=await supabase.rpc("close_branch_day",{p_shop_id:shopId,p_branch_id:activeBranchId,p_opening_cash:opening,p_counted_cash:counted,p_idempotency_key:key});
  setDailyCloseBusy(false);
  if(error){setNotice("Kufunga siku hakujakamilika. Tafadhali hakiki taarifa na ujaribu tena.");return;}
  setDailyCloseKey(null);setNotice("Daily close imehifadhiwa salama. Rejea: "+String(data).slice(0,8));await loadBranchDailySummary();
 }
 async function loadPharmacyData(){
  if(!supabase||!shopId||!activeBranchId||businessMode!=="pharmacy"){setPharmacyBatches([]);setPharmacyExpiryAlerts([]);return;}
  const [batches,details,alerts]=await Promise.all([
   supabase.from("pharmacy_batches").select("id,product_id,batch_number,expiry_date,quantity_remaining,unit_cost,supplier_name").eq("shop_id",shopId).eq("branch_id",activeBranchId).order("expiry_date"),
   supabase.from("pharmacy_product_details").select("product_id,generic_name,brand_name,strength,dosage_form,base_unit,pack_unit,units_per_pack,requires_prescription").eq("shop_id",shopId),
   supabase.rpc("get_pharmacy_expiry_alerts",{p_shop_id:shopId,p_branch_id:activeBranchId,p_days:30})
  ]);
  if(!batches.error)setPharmacyBatches(batches.data??[]);
  if(!details.error){setPharmacyProductDetails(details.data??[]);const selected=(details.data??[]).find((d:any)=>d.product_id===pharmacyProductId)??(!pharmacyProductId?(details.data??[])[0]:undefined);if(selected){setPharmacyProductId(selected.product_id);setPharmacyGenericName(selected.generic_name??"");setPharmacyBrandName(selected.brand_name??"");setPharmacyStrength(selected.strength??"");setPharmacyDosageForm(selected.dosage_form??"Tablet");setPharmacyBaseUnit(selected.base_unit??"tablet");setPharmacyPackUnit(selected.pack_unit??"");setPharmacyUnitsPerPack(String(selected.units_per_pack??1));setPharmacyRequiresPrescription(Boolean(selected.requires_prescription));}else{setPharmacyGenericName("");setPharmacyBrandName("");setPharmacyStrength("");setPharmacyDosageForm("Tablet");setPharmacyBaseUnit(products.find(p=>p.id===pharmacyProductId)?.unit??"unit");setPharmacyPackUnit("");setPharmacyUnitsPerPack("1");setPharmacyRequiresPrescription(false);}}
  if(!alerts.error)setPharmacyExpiryAlerts(alerts.data??[]);
 }
 useEffect(()=>{if((screen==="Stock"||screen==="POS")&&businessMode==="pharmacy"&&shopId&&activeBranchId)void loadPharmacyData();},[screen,businessMode,shopId,activeBranchId,pharmacyProductId]);
 useEffect(()=>{
  if(businessMode!=="pharmacy")return;
  const today=new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Dar_es_Salaam"});
  const available=new Map<string,number>();
  for(const batch of pharmacyBatches){if(batch.expiry_date>=today&&Number(batch.quantity_remaining)>0)available.set(batch.product_id,(available.get(batch.product_id)??0)+Number(batch.quantity_remaining));}
  setProducts(current=>{const next=current.map(product=>({...product,stockQuantity:available.get(product.id)??0}));return next.every((product,index)=>product.stockQuantity===current[index]?.stockQuantity)?current:next;});
 },[businessMode,pharmacyBatches,products]);

 useEffect(()=>{if(!pharmacyProductId&&products.length)setPharmacyProductId(products[0].id);},[products,pharmacyProductId]);
 async function adjustPharmacyBatch(){
  if(!supabase||!shopId||!activeBranchId||!selectedPharmacyBatchId){setNotice("Chagua batch ya kurekebisha.");return;}
  const delta=Number(pharmacyAdjustment);if(!Number.isFinite(delta)||delta===0||!pharmacyAdjustmentReason.trim()){setNotice("Weka adjustment isiyo sifuri na sababu ya marekebisho.");return;}
  const key=pharmacyAdjustmentKey??makeIdempotencyKey();if(!pharmacyAdjustmentKey)setPharmacyAdjustmentKey(key);
  const {data,error}=await supabase.rpc("adjust_pharmacy_batch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId,p_batch_id:selectedPharmacyBatchId,p_quantity_change:delta,p_reason:pharmacyAdjustmentReason,p_idempotency_key:key});
  if(error){setNotice("Marekebisho ya batch hayajakamilika. Tafadhali jaribu tena.");return;}
  setPharmacyAdjustmentKey(null);setSelectedPharmacyBatchId(null);setPharmacyAdjustmentReason("");setPharmacyAdjustment("-1");
  setNotice("Batch adjustment imehifadhiwa na kuingia kwenye audit ledger. Rejea: "+String(data).slice(0,8));
  await Promise.all([loadPharmacyData(),refreshProductsFromCloud()]);
 }
 async function savePharmacyProductDetails(){
  if(cart.length>0){setNotice("Maliza au futa cart kabla ya kubadilisha unit conversion ya dawa.");return;}
  if(!supabase||!shopId||!pharmacyProductId){setNotice("Chagua dawa kabla ya kuhifadhi taarifa zake.");return;}
  const units=Number(pharmacyUnitsPerPack);if(!pharmacyGenericName.trim()||!pharmacyDosageForm.trim()||!pharmacyBaseUnit.trim()||!Number.isFinite(units)||units<=0){setNotice("Jaza generic name, dosage form, base unit na conversion sahihi.");return;}  const {data,error}=await supabase.rpc("upsert_pharmacy_product_details",{p_shop_id:shopId,p_product_id:pharmacyProductId,p_generic_name:pharmacyGenericName,p_brand_name:pharmacyBrandName||null,p_strength:pharmacyStrength||null,p_dosage_form:pharmacyDosageForm,p_base_unit:pharmacyBaseUnit,p_pack_unit:pharmacyPackUnit||null,p_units_per_pack:units,p_requires_prescription:pharmacyRequiresPrescription,p_notes:null});
  if(error){setNotice("Taarifa za dawa hazijahifadhiwa. Tafadhali hakiki taarifa ujaribu tena.");return;}
  setNotice("Taarifa za dawa zimehifadhiwa.");await loadPharmacyData();
 }
 async function receivePharmacyBatch(opening=false){
  if(!supabase||!shopId||!activeBranchId||!pharmacyProductId){setNotice("Chagua tawi na dawa kabla ya kupokea batch.");return;}
  const quantity=Number(pharmacyBatchQuantity),unitCost=Number(pharmacyBatchUnitCost);
  if(!pharmacyBatchNumber.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(pharmacyBatchExpiry)||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(unitCost)||unitCost<0){setNotice("Weka batch number, expiry YYYY-MM-DD, quantity na unit cost sahihi.");return;}
  const key=opening?(pharmacyOpeningKey??makeIdempotencyKey()):(pharmacyReceiptKey??makeIdempotencyKey());
  if(opening&&!pharmacyOpeningKey)setPharmacyOpeningKey(key);if(!opening&&!pharmacyReceiptKey)setPharmacyReceiptKey(key);
  const rpc=opening?"record_pharmacy_opening_batch":"receive_pharmacy_batch";
  const args=opening?{p_shop_id:shopId,p_branch_id:activeBranchId,p_product_id:pharmacyProductId,p_batch_number:pharmacyBatchNumber,p_expiry_date:pharmacyBatchExpiry,p_quantity:quantity,p_unit_cost:unitCost,p_idempotency_key:key,p_note:"Opening batch balance"}:{p_shop_id:shopId,p_branch_id:activeBranchId,p_product_id:pharmacyProductId,p_batch_number:pharmacyBatchNumber,p_expiry_date:pharmacyBatchExpiry,p_quantity:quantity,p_unit_cost:unitCost,p_supplier_name:pharmacySupplier||null,p_idempotency_key:key,p_note:"Pharmacy batch receiving"};
  const {data,error}=await supabase.rpc(rpc,args);
  if(error){setNotice("Batch haijahifadhiwa. Tafadhali hakiki taarifa ujaribu tena.");return;}
  if(opening)setPharmacyOpeningKey(null);else setPharmacyReceiptKey(null);
  setPharmacyBatchNumber("");setPharmacyBatchExpiry("");setPharmacyBatchQuantity("1");setPharmacyBatchUnitCost("0");setPharmacySupplier("");
  setNotice((opening?"Opening batch imerekodiwa.":"Batch imepokelewa.")+" Rejea: "+String(data).slice(0,8));
  await Promise.all([loadPharmacyData(),refreshProductsFromCloud()]);
 }
 async function exportReport(kind:"pdf"|"csv") {
  try {
   const labels={today:"Leo", "7d":"Siku 7", "30d":"Siku 30", year:"Mwaka huu", all:"Tangu mwanzo"};
   if(!refundsLoaded||reportRefundTotal===null){setNotice("Historia kamili ya refunds haijapakiwa. Unganisha mtandao kisha ujaribu tena; sitatoa ripoti ya fedha isiyokamilika.");return;}
   const input={businessName:businessBrand.name?.trim()||"GUNX SMART BUSINESS",periodLabel:labels[reportRange],sales:reportSales,expenses:reportExpenses,refundTotal:reportRefundTotal,refunds:reportRefundRecords};
   if(kind==="pdf")await exportBusinessReportPdf(input);else await exportBusinessReportCsv(input);
   setNotice(kind==="pdf"?"Ripoti ya PDF imeandaliwa kwa kushirikishwa.":"Ripoti ya CSV inayofunguka kwenye Excel imeandaliwa.");
  }catch(error){setNotice("Imeshindikana kutoa ripoti. Tafadhali jaribu tena.");}
 }
 async function receiveStock(productId:string) {
  if(businessMode==="pharmacy"){setNotice("Pharmacy Mode: pokea dawa kupitia batch receiving yenye batch number na expiry date.");return;}
  const product=products.find(item=>item.id===productId);
  if(!product){setNotice("Bidhaa haipatikani.");return;}
  const quantity=Number(stockInAmounts[productId]??"1");
  const unitOptionId=stockInUnitOptions[productId]||null;
  const unitOption=productUnitOptions.find(option=>option.id===unitOptionId&&option.productId===productId&&option.active);
  if(unitOptionId&&!unitOption){setNotice("Kipimo cha kupokea hakipatikani tena. Chagua kipimo upya.");return;}
  const factor=unitOption?.conversionFactor??1;
  const defaultCost=product.costPrice*factor;
  const rawCost=stockInCosts[productId];
  const unitCost=rawCost?.trim()?Number(rawCost):defaultCost;
  if(!Number.isFinite(quantity)||quantity<=0||(unitOptionId&&!Number.isInteger(quantity))){setNotice(unitOptionId?"Idadi ya boksi/kreti lazima iwe namba kamili.":"Weka kiasi sahihi cha kipimo cha msingi.");return;}
  if(!Number.isFinite(unitCost)||unitCost<0){setNotice("Weka gharama sahihi ya kipimo cha kununua.");return;}
  if(supabaseConfigured&&isConnected===false){setNotice("Stock-in haiwezi kuthibitishwa bila mtandao. Hakuna mabadiliko yaliyofanywa.");return;}
  if(supabaseConfigured){
   if(!supabase||!shopId){setNotice("Hakuna duka lililounganishwa.");return;}
   if(!activeBranchId){setNotice("Chagua tawi kabla ya kupokea stock.");return;}
   const pending=pendingStockReceipts[productId];
   if(pending&&(pending.quantity!==quantity||pending.branchId!==activeBranchId||pending.unitOptionId!==unitOptionId||pending.unitCost!==unitCost)){
    setNotice("Ombi la awali linaweza kuwa limepokelewa. Rudia kwa kipimo, kiasi na gharama vilevile kabla ya kuanza ombi jingine.");return;
   }
   const key=pending?.key??makeIdempotencyKey();
   if(!pending)setPendingStockReceipts(v=>({...v,[productId]:{key,quantity,branchId:activeBranchId,unitOptionId,unitCost}}));
   setCloudLoading(true);
   try{
    const receiptId=await receiveBranchStockInUnit({
     shopId,branchId:activeBranchId,idempotencyKey:key,
     items:[{product_id:productId,quantity,unit_option_id:unitOptionId,unit_cost:unitCost}],
     note:"Stock received from app"
    });
    setCloudLoading(false);
    setPendingStockReceipts(v=>{const n={...v};delete n[productId];return n;});
    setStockInAmounts(v=>({...v,[productId]:"1"}));
    setStockInCosts(v=>({...v,[productId]:""}));
    await refreshProductsFromCloud();
    void loadBranchStockPanel(activeBranchId);
    setNotice("Stock imepokelewa kwa "+(unitOption?.unitName??product.unit)+". Jumla imebadilishwa kuwa "+(quantity*factor)+" "+product.unit+". Rejea: "+receiptId.slice(0,8));return;
   }catch(error){
    setCloudLoading(false);
    setNotice("Stock haijathibitishwa. Rudia kwa kipimo, kiasi na gharama vilevile ili kuzuia kuongeza mara mbili.");
    return;
   }
  }
  setProducts(v=>v.map(p=>p.id===productId?{...p,stockQuantity:p.stockQuantity+quantity*factor}:p));
  setNotice("Stock imeongezwa kwenye demo.");
 }
 async function submitStockOut(){
  const product=products.find(item=>item.id===stockOutProductId);
  const quantity=Number(stockOutQuantity);
  const reason=stockOutReason.trim();
  if(!product||!activeBranchId||!shopId){setNotice("Chagua bidhaa na tawi kabla ya kupunguza stock.");return;}
  if(!Number.isFinite(quantity)||(stockOutType==="count"?quantity<0:(stockOutType==="correction"?quantity===0:quantity<=0))){setNotice(stockOutType==="count"?"Stock iliyohesabiwa haiwezi kuwa hasi.":"Weka kiasi sahihi cha stock.");return;}
  if(reason.length<3||reason.length>500){setNotice("Andika sababu yenye herufi 3 hadi 500.");return;}
  if(supabaseConfigured&&isConnected!==true){setNotice("Stock haijabadilishwa. Unganisha intaneti kwanza ili historia ihifadhiwe salama.");return;}
  if(supabaseConfigured){
   if(!supabase){setNotice("Database haijaunganishwa.");return;}
   if(stockOutSubmitLock.current)return;
   stockOutSubmitLock.current=true;
   const key=stockOutKey??makeIdempotencyKey();if(!stockOutKey)setStockOutKey(key);
   setStockOutBusy(true);setCloudLoading(true);
   try{
    const {data,error}=await supabase.rpc("adjust_branch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId,p_product_id:product.id,p_adjustment_type:stockOutType,p_quantity:quantity,p_reason:reason,p_idempotency_key:key});
    if(error){setNotice("Stock haijabadilishwa: "+error.message);return;}
    setStockOutKey(null);setStockOutProductId(null);setStockOutQuantity("1");setStockOutReason("");setStockOutType("damage");
    await Promise.all([refreshProductsFromCloud(),loadBranchStockPanel(activeBranchId)]);
    setNotice("Stock imebadilishwa na historia imehifadhiwa. Rejea: "+String(data?.[0]?.adjustment_id??data).slice(0,8));
   }catch(error){setNotice("Majibu ya Stock Out hayajathibitishwa. Rudia kwa taarifa zilezile ili kuzuia kurekodi mara mbili.");}
   finally{stockOutSubmitLock.current=false;setStockOutBusy(false);setCloudLoading(false);}
   return;
  }
  const next=stockOutType==="count"?quantity:stockOutType==="correction"?product.stockQuantity+quantity:product.stockQuantity-quantity;
  if(next<0){setNotice("Stock haitoshi. Marekebisho hayawezi kufanya stock kuwa hasi.");return;}
  setProducts(items=>items.map(item=>item.id===product.id?{...item,stockQuantity:next}:item));
  setStockOutProductId(null);setNotice("Stock imebadilishwa kwenye Demo Mode pekee.");
 }
 async function addExpense() {
  if(expenseSubmitLock.current)return;
  const amount=Number(expenseAmount);
  if(!expenseName.trim()||!Number.isFinite(amount)||amount<=0){setNotice("Weka jina la gharama na kiasi sahihi.");return;}
  if(supabaseConfigured&&isConnected===false){setNotice("Gharama haijahifadhiwa. Unganisha mtandao ili iandikwe kwenye database.");return;}
  if(supabaseConfigured&&(!supabase||!shopId)){setNotice("Hakuna duka lililounganishwa.");return;}
  if(supabaseConfigured&&!activeBranchId){setNotice("Chagua tawi kabla ya kurekodi gharama.");return;}
  expenseSubmitLock.current=true;
  setCloudLoading(true);
  try{
   if(supabaseConfigured){
    const {data,error}=await supabase!.rpc("create_branch_expense",{p_shop_id:shopId,p_branch_id:activeBranchId,p_description:expenseName.trim(),p_category:"General",p_amount:amount,p_payment_method:expensePaymentMethod,p_note:null,p_expense_date:null});
    if(error){setNotice("Gharama haijahifadhiwa. Tafadhali jaribu tena.");return;}
    const {data:row,error:loadError}=await supabase!.from("expenses").select("id,description,category,amount,expense_date,created_at,created_by,voided_at,voided_by,void_reason").eq("id",data).maybeSingle();
    if(loadError||!row){setNotice("Gharama imehifadhiwa lakini haikuweza kupakiwa kwenye orodha.");return;}
    setExpenses(v=>[{id:row.id,description:row.description,category:row.category,amount:Number(row.amount),expenseDate:row.expense_date,createdAt:row.created_at,createdBy:row.created_by,voidedAt:row.voided_at,voidedBy:row.voided_by,voidReason:row.void_reason},...v]);
    setExpenseName("");setExpenseAmount("");setNotice("Gharama imehifadhiwa.");return;
   }
   const createdAt=new Date().toISOString();setExpenses(v=>[{id:"local-exp-"+Date.now(),description:expenseName.trim(),category:"General",amount,expenseDate:localDateKey(new Date()),createdAt},...v]);
   setExpenseName("");setExpenseAmount("");setNotice("Gharama imeongezwa kwenye demo.");
  }catch(error){setNotice("Gharama haijahifadhiwa. Tafadhali kagua mtandao na ujaribu tena.");}
  finally{expenseSubmitLock.current=false;setCloudLoading(false);}
 }
 async function addDebt() {
  const amount=Number(debtAmount);
  if(!debtorName.trim()||!Number.isFinite(amount)||amount<=0){setNotice("Weka jina la mteja na deni sahihi.");return;}
  if(supabaseConfigured&&isConnected===false){setNotice("Deni halijahifadhiwa. Unganisha mtandao ili kuepuka deni kurudiwa.");return;}
  if(supabaseConfigured){
   if(!supabase||!shopId||!activeBranchId){setNotice("Chagua tawi kabla ya kuunda deni.");return;}
   setCloudLoading(true);
   const {data,error}=await supabase.rpc("create_branch_manual_debt",{p_shop_id:shopId,p_branch_id:activeBranchId,p_customer_name:debtorName.trim(),p_amount:amount,p_description:null});
   setCloudLoading(false);
   if(error){setNotice("Deni halijahifadhiwa: "+error.message);return;}
   const {data:rows,error:loadError}=await supabase.from("debts").select("id,customer_id,description,original_amount,balance,created_at,customers(name)").eq("id",data).eq("branch_id",activeBranchId).single();
   if(loadError||!rows){setNotice("Deni limeundwa, lakini halikuweza kuonyeshwa. Fungua tena ukurasa.");return;}
   setDebts(v=>[{id:rows.id,customerId:rows.customer_id,customerName:rows.customers?.[0]?.name??debtorName.trim(),saleId:"manual",originalAmount:Number(rows.original_amount),amountPaid:0,balance:Number(rows.balance),createdAt:rows.created_at},...v]);
   setDebtorName("");setDebtAmount("");setNotice("Deni limehifadhiwa kwenye database.");return;
  }
  setDebts(v=>[{id:"local-debt-"+Date.now(),customerId:"local-customer",customerName:debtorName.trim(),saleId:"manual",originalAmount:amount,amountPaid:0,balance:amount,createdAt:new Date().toISOString()},...v]);
  setDebtorName("");setDebtAmount("");setNotice("Deni limehifadhiwa kwenye demo.");
 }
 async function repayDebt(id:string) {
  const amount=Number(repaymentAmount);
  if(!Number.isFinite(amount)||amount<=0){setNotice("Weka kiasi cha marejesho sahihi.");return;}
  const debt=visibleDebts.find(d=>d.id===id);
  if(!debt||amount>debt.balance){setNotice("Marejesho hayawezi kuzidi deni lililobaki.");return;}
  if(supabaseConfigured&&isConnected===false){setNotice("Marejesho hayajahifadhiwa. Unganisha mtandao kabla ya kurekodi malipo ya deni.");return;}
  if(supabaseConfigured){
   if(!supabase||!shopId){setNotice("Database haijaunganishwa.");return;}
   setCloudLoading(true);
   if(debt.saleId!=="manual"){
    const key=repaymentKeys[id]??makeIdempotencyKey();
    if(!repaymentKeys[id])setRepaymentKeys(current=>({...current,[id]:key}));
    const {data,error}=await supabase.rpc("record_sale_balance_payment",{
     p_shop_id:shopId,p_sale_id:debt.saleId,p_idempotency_key:key,p_amount:amount,p_method:"cash",p_provider:null,p_reference:null
    });
    setCloudLoading(false);
    if(error){setNotice("Marejesho ya deni la mauzo hayajahifadhiwa: "+error.message);return;}
    setSales(current=>current.map(sale=>sale.id===debt.saleId?{...sale,amountPaid:sale.total-Number(data),balance:Number(data),status:Number(data)>0?"partially_paid":"completed"}:sale));
    setRepaymentKeys(current=>{const next={...current};delete next[id];return next;});
    setRepaymentAmount("");setNotice("Marejesho yamehifadhiwa. Salio la risiti: "+formatTZS(Number(data)));return;
   }
   const {data,error}=await supabase.rpc("record_branch_debt_payment",{p_debt_id:id,p_amount:amount,p_method:"cash",p_note:null});
   setCloudLoading(false);
   if(error){setNotice("Marejesho hayajahifadhiwa: "+error.message);return;}
   setDebts(v=>v.map(d=>d.id===id?{...d,amountPaid:d.originalAmount-Number(data),balance:Number(data)}:d));
   setRepaymentAmount("");setNotice("Marejesho yamehifadhiwa kwenye database. Salio: "+formatTZS(Number(data)));return;
  }
  if(debt.saleId!=="manual"){
   setSales(current=>current.map(sale=>sale.id===debt.saleId?{...sale,amountPaid:sale.amountPaid+amount,balance:sale.balance-amount,status:sale.balance-amount>0?"partially_paid":"completed"}:sale));
  }else{
   setDebts(v=>v.map(d=>d.id===id?{...d,amountPaid:d.amountPaid+amount,balance:d.balance-amount}:d));
  }
  setRepaymentAmount("");setNotice("Marejesho yameandikwa kwenye demo.");
 }
 function returnedQuantity(sale:Sale,line:Sale["lines"][number]) {
  const lineId=line.id??line.productId;
  return refunds.filter(refund=>refund.saleId===sale.id).flatMap(refund=>refund.items??[]).filter(item=>item.saleItemId===lineId).reduce((sum,item)=>sum+item.quantity,0);
 }
 function estimateSelectedRefund(sale:Sale): number | null {
  try {
   const allocations=allocateDiscountedLineAmounts(sale.subtotal,sale.total,sale.lines.map((line,index)=>({saleItemId:line.id??`${line.productId}:${index}`,grossAmount:line.lineTotal??line.unitPrice*line.quantity})));
   const byId=new Map(allocations.map(item=>[item.saleItemId,item]));
   return sale.lines.reduce((sum,line,index)=>{
    const id=line.id??`${line.productId}:${index}`;
    const quantity=Number(refundQuantities[sale.id+":"+(line.id??line.productId+":"+index)]??"0");
    if(!Number.isFinite(quantity)||quantity<=0)return sum;
    const allocation=byId.get(id);
    if(!allocation)return sum;
    const alreadyReturned=returnedQuantity(sale,line);
    const previousTarget=alreadyReturned>0?calculateCumulativeLineRefund({allocatedNetAmount:allocation.netAmount,originalQuantity:line.quantity,cumulativeReturnedQuantity:alreadyReturned,previouslyRefundedAmount:0}).targetAmount:0;
    const next=calculateCumulativeLineRefund({allocatedNetAmount:allocation.netAmount,originalQuantity:line.quantity,cumulativeReturnedQuantity:alreadyReturned+quantity,previouslyRefundedAmount:previousTarget});
    return sum+next.refundAmount;
   },0);
  } catch { return null; }
 }
 async function refundSale(sale:Sale) {
  if(cloudLoading)return;
  const reason=refundReason.trim();
  if(reason.length<3){setNotice("Andika sababu ya kurejesha bidhaa (angalau herufi 3).");return;}
  if(sale.status!=="completed"||sale.amountPaid<sale.total){setNotice("Marejesho yanaruhusiwa kwa mauzo yaliyolipwa kikamilifu pekee.");return;}
  if(!sale.lines.length){setNotice("Risiti haina bidhaa za kurejesha.");return;}
  const selected=sale.lines.map((line,index)=>({line,quantity:Number(refundQuantities[sale.id+":"+(line.id??line.productId+":"+index)]??"0")}))
   .filter(item=>Number.isFinite(item.quantity)&&item.quantity>0);
  if(!selected.length){setNotice("Chagua bidhaa na kiasi cha kurejesha kwanza.");return;}
  for(const item of selected){
   const remaining=item.line.quantity-returnedQuantity(sale,item.line);
   if(item.quantity>remaining){setNotice("Kiasi cha "+item.line.productName+" kinazidi kilichobaki kurejeshwa ("+remaining+").");return;}
  }
  if(supabaseConfigured&&isConnected===false){setNotice("Refund haijafanyika. Unganisha mtandao ili kuthibitisha marejesho na stock.");return;}
  if(supabaseConfigured){
   if(selected.some(item=>!item.line.id)){setNotice("Taarifa za bidhaa za risiti hazijakamilika; refund salama haiwezekani.");return;}
   if(!supabase||!shopId){setNotice("Hakuna duka lililounganishwa.");return;}
   const key=refundKeys[sale.id]??makeIdempotencyKey();
   if(!refundKeys[sale.id])setRefundKeys(v=>({...v,[sale.id]:key}));
   setCloudLoading(true);setNotice("Inathibitisha marejesho kwenye database...");
   const {data,error}=await supabase.rpc("refund_sale",{
    p_shop_id:shopId,p_sale_id:sale.id,p_idempotency_key:key,p_reason:reason,p_refund_method:"cash",
    p_items:selected.map(item=>({sale_item_id:item.line.id,quantity:item.quantity}))
   });
   setCloudLoading(false);
   if(error){setNotice("Refund haijakamilika: "+error.message);return;}
   const refunded=Array.isArray(data)?Number(data[0]?.refund_total):Number(data?.refund_total);
   const record:RefundRecord={saleId:sale.id,amount:refunded,createdAt:new Date().toISOString(),returnedCost:selected.reduce((sum,item)=>sum+item.line.unitCost*item.quantity,0),items:selected.map(item=>({saleItemId:item.line.id!,quantity:item.quantity,returnedCost:item.line.unitCost*item.quantity}))};
   setRefunds(v=>[...v,record]);setRefundTotal(v=>v+refunded);
   const fullyReturned=sale.lines.every(line=>returnedQuantity(sale,line)+selected.filter(item=>item.line.id===line.id).reduce((sum,item)=>sum+item.quantity,0)>=line.quantity);
   setSales(v=>v.map(item=>item.id===sale.id?{...item,status:fullyReturned?"refunded":"completed"}:item));
   setRefundKeys(v=>{const next={...v};delete next[sale.id];return next;});
   setRefundQuantities(v=>{const next={...v};sale.lines.forEach((line,index)=>delete next[sale.id+":"+(line.id??line.productId+":"+index)]);return next;});
   setRefundReason("");void refreshProductsFromCloud();
   setNotice("Refund ya "+selected.length+" aina ya bidhaa imehifadhiwa. Kiasi: "+formatTZS(refunded||0)+". Stock imesasishwa.");
   return;
  }
  const amount=selected.reduce((sum,item)=>sum+item.line.unitPrice*item.quantity,0);
  const returnedCost=selected.reduce((sum,item)=>sum+item.line.unitCost*item.quantity,0);
  setProducts(v=>v.map(product=>{const quantity=selected.filter(item=>item.line.productId===product.id).reduce((sum,item)=>sum+item.quantity,0);return quantity?{...product,stockQuantity:product.stockQuantity+quantity}:product;}));
  setRefunds(v=>[...v,{saleId:sale.id,amount,returnedCost,createdAt:new Date().toISOString(),items:selected.map(item=>({saleItemId:item.line.id??item.line.productId,quantity:item.quantity,returnedCost:item.line.unitCost*item.quantity}))}]);
  setRefundTotal(v=>v+amount);
  const fullyReturned=sale.lines.every(line=>returnedQuantity(sale,line)+selected.filter(item=>item.line.id===line.id&&item.line.productId===line.productId).reduce((sum,item)=>sum+item.quantity,0)>=line.quantity);
  setSales(v=>v.map(item=>item.id===sale.id?{...item,status:fullyReturned?"refunded":"completed"}:item));
  setRefundQuantities(v=>{const next={...v};sale.lines.forEach((line,index)=>delete next[sale.id+":"+(line.id??line.productId+":"+index)]);return next;});
  setRefundReason("");setNotice("Demo refund imehifadhiwa. Kiasi: "+formatTZS(amount)+". Stock imesasishwa.");
 }
 async function retryPendingSale(key:string) {
  if(!shopId){setNotice("Hakuna duka lililochaguliwa.");return;}
  if(isConnected!==true){setNotice("Unganisha intaneti kabla ya kujaribu tena.");return;}
  const item=pendingOutbox.find(entry=>entry.idempotencyKey===key);
  if(!item||item.syncIssue==="PRICE_CHANGED"||item.syncIssue==="STOCK_CHANGED"){setNotice("Mauzo haya yanahitaji ukaguzi wa mmiliki; retry ya moja kwa moja imezuiwa.");return;}
  const next=pendingOutbox.map(entry=>entry.idempotencyKey===key?{...entry,syncIssue:undefined}:entry);
  await writePendingSales(shopId,userId,effectiveRole,next);
  setPendingOutbox(next);
  setNotice("Jaribio la kusawazisha limeanzishwa.");
 }
 async function queueOfflineCheckout(key:string) {
   if(businessMode==="pharmacy"){setNotice("Pharmacy dispensing haiwezi kufanyika offline. Unganisha mtandao ili FEFO ihakikiwe server.");return;}
  if(cart.some(line=>line.unitOptionId)){setNotice("Mauzo ya kreti/boksi yanahitaji intaneti ili server ihakiki bei na conversion sahihi. Hakuna mauzo yaliyohifadhiwa offline.");return;}
  if(!shopId||!activeBranchId){setNotice("Chagua tawi lililoruhusiwa kabla ya kuweka mauzo offline.");return;}
  if(!hasShopProductCache){setNotice("Hatujahifadhi orodha ya bidhaa ya duka hili kwenye simu. Unganisha intaneti kwanza ili kupakua bidhaa kabla ya kutumia POS offline.");return;}
  const lines=cart.map(line=>{const p=products.find(item=>item.id===line.productId);if(!p)throw new Error("Bidhaa haipo kwenye orodha ya ndani.");if(line.quantity*(line.unitMultiplier??1)>p.stockQuantity)throw new Error("Stock ya "+p.name+" haitoshi kulingana na cache ya mwisho.");return {productId:p.id,productName:p.name,quantity:line.quantity*(line.unitMultiplier??1),unitPrice:p.sellingPrice,unitCost:p.costPrice,lineTotal:p.sellingPrice*line.quantity*(line.unitMultiplier??1)};});
  const total=lines.reduce((sum,line)=>sum+line.lineTotal,0);
  const sale:Sale={id:"pending-"+key,receiptNumber:"PENDING-"+key.slice(0,8).toUpperCase(),createdAt:new Date().toISOString(),lines,subtotal:total,discount:0,total,amountPaid:total,balance:0,paymentMethod:"cash",status:"pending_sync"};
  const item:PendingSale={shopId,branchId:activeBranchId,idempotencyKey:key,items:cart.map(line=>({product_id:line.productId,quantity:line.quantity,unit:line.unit})),sale,queuedAt:new Date().toISOString()};
  const next=[...pendingOutbox.filter(entry=>entry.idempotencyKey!==key),item];
  await writePendingSales(shopId,userId,effectiveRole,next);
  setPendingOutbox(next);setSales(current=>[sale,...current]);
  setProducts(current=>current.map(p=>{const line=cart.find(x=>x.productId===p.id);return line?{...p,stockQuantity:Math.max(0,p.stockQuantity-line.quantity)}:p;}));
  setCart([]);setPendingCheckoutKey(null);
  setNotice("Mauzo yamehifadhiwa kwenye simu bila mtandao. Yatasawazishwa mtandao utakaporudi; bado hayajathibitishwa na server.");  resetToHome();
 }
 async function createPosCustomer(name:string,phone:string):Promise<string|null>{
  if(!supabase||!shopId){setNotice("Database haijaunganishwa. Mteja hakuweza kuhifadhiwa.");return null;}
  const normalizedPhone=phone.trim();
  if(normalizedPhone){
   const existing=customers.find(customer=>customer.phone?.replace(/[\s-]/g,"")===normalizedPhone.replace(/[\s-]/g,""));
   if(existing){setNotice("Mteja mwenye namba hii tayari yupo.");return existing.id;}
  }
  const {data,error}=await supabase.from("customers").insert({shop_id:shopId,name:name.trim(),phone:normalizedPhone||null}).select("id,name,phone").single();
  if(error||!data){setNotice("Mteja hakuweza kuhifadhiwa: "+(error?.message??"jaribu tena"));return null;}
  const customer={id:data.id,name:data.name,phone:data.phone??null};
  setCustomers(current=>[customer,...current]);
  setNotice("Mteja amehifadhiwa.");
  return customer.id;
 }
 async function checkout(paymentInput?:{payments:CheckoutPaymentSplit[];customerId?:string}) {

  if(!cart.length){setNotice("Add a product before checkout.");return;}
  if (supabaseConfigured) {
   if(isConnected===false){
    const tender=paymentInput?.payments??[{method:"cash" as const,amount:cartTotal}];
    const paid=tender.reduce((sum,item)=>sum+item.amount,0);
    if(businessMode!=="pharmacy"&&(tender.some(item=>item.method!=="cash")||Math.abs(paid-cartTotal)>0.001)){
     setNotice("Malipo ya mchanganyiko, simu, benki au deni yanahitaji intaneti. Hakuna malipo yaliyorekodiwa.");
     return;
    }
    try{await queueOfflineCheckout(pendingCheckoutKey??makeIdempotencyKey());}catch(e){setNotice("Haikuweza kuhifadhi mauzo offline: "+(e instanceof Error?e.message:"hitilafu"));}
    return;
   }
   if (!shopId || !supabase) { setNotice("Akaunti haijaunganishwa na duka. Ingia tena au unda duka."); return; }
    if(!activeBranchId){setNotice("Akaunti hii haina tawi lililothibitishwa. Muombe Boss akupangie tawi.");return;}
   const key=pendingCheckoutKey ?? makeIdempotencyKey();
   if(!pendingCheckoutKey) setPendingCheckoutKey(key);
   setCloudLoading(true);setNotice("Inatuma mauzo salama kwenye database...");
   try {
     const items=cart.map(x=>({product_id:x.productId,quantity:businessMode==="pharmacy"?x.quantity:x.quantity,unit:x.unit,unit_option_id:businessMode==="pharmacy"?undefined:(x.unitOptionId??null)}));
     const tender=paymentInput?.payments??[{method:"cash" as const,amount:cartTotal}];
     const paid=tender.reduce((sum,item)=>sum+item.amount,0);
     const result=businessMode==="pharmacy"
      ?await submitPharmacyCheckout({shopId,branchId:activeBranchId,idempotencyKey:key,items:cart.map(x=>({product_id:x.productId,quantity:x.quantity,unit:x.unit})),paymentMethod:"cash"})
      :await submitCheckoutWithPaymentSplits({shopId,branchId:activeBranchId,idempotencyKey:key,items,payments:tender,customerId:paymentInput?.customerId,expectedTotal:cartTotal});
     const saleLines=cart.map(line=>{const product=products.find(item=>item.id===line.productId)!;const multiplier=line.unitMultiplier??1;const selectedPrice=line.unitPrice??product.sellingPrice*multiplier;return {productId:product.id,productName:product.name,quantity:line.quantity*multiplier,unitPrice:selectedPrice/multiplier,unitCost:product.costPrice,lineTotal:selectedPrice*line.quantity,saleUnitName:line.unit??product.unit,saleUnitQuantity:line.quantity,unitConversionFactor:multiplier,saleUnitPrice:selectedPrice};});
     const balance=Math.max(0,result.total-(businessMode==="pharmacy"?result.total:paid));
     setSales(current=>[{id:result.saleId,receiptNumber:result.receiptNumber,createdAt:new Date().toISOString(),lines:saleLines,subtotal:result.total,discount:0,total:result.total,amountPaid:result.total-balance,balance,paymentMethod:businessMode==="pharmacy"?"cash":(tender[0]?.method??"credit"),status:balance>0?"partially_paid":"completed",customerId:paymentInput?.customerId,customerName:customers.find(customer=>customer.id===paymentInput?.customerId)?.name},...current]);
     setCart([]);setPendingCheckoutKey(null);
     await refreshProductsFromCloud();
     if(businessMode==="pharmacy")await loadPharmacyData();
     setNotice("Mauzo yamehifadhiwa: "+result.receiptNumber+" · "+formatTZS(result.total)+(balance>0?" · Deni: "+formatTZS(balance):"")+(tender.some(item=>item.method!=="cash")?" · Malipo ya simu/benki bado hayajathibitishwa.":""));
     resetToHome();
   } catch(e) { const network=await NetInfo.fetch();if(!network.isConnected){const tender=paymentInput?.payments??[{method:"cash" as const,amount:cartTotal}];const paid=tender.reduce((sum,item)=>sum+item.amount,0);if(businessMode==="pharmacy"){setNotice("Mtandao umekatika. Pharmacy sale haijawekwa offline; tumia Retry ukiwa online kwa idempotency key ileile.");}else if(tender.some(item=>item.method!=="cash")||Math.abs(paid-cartTotal)>0.001){setNotice("Mtandao umekatika. Malipo haya hayajawekwa offline; hakuna muamala uliothibitishwa. Unganisha intaneti na ujaribu tena.");}else{try{await queueOfflineCheckout(key);}catch(queueError){setNotice("Mtandao umekatika na mauzo hayajahifadhiwa offline: "+(queueError instanceof Error?queueError.message:"hitilafu"));}}}else{setPendingCheckoutKey(null);setNotice("Mauzo hayajakamilika: "+(e instanceof Error?e.message:"Hitilafu isiyojulikana")+". Unaweza kurekebisha cart na kujaribu tena.");} }
   finally { setCloudLoading(false); }
   return;
  }
  if(!cart.length){setNotice("Add a product before checkout.");return;}
  const lines=cart.map(x=>{const p=products.find(y=>y.id===x.productId)!;const multiplier=x.unitMultiplier??1;const selectedPrice=x.unitPrice??p.sellingPrice*multiplier;return {productId:p.id,productName:p.name,quantity:x.quantity*multiplier,unitPrice:selectedPrice/multiplier,unitCost:p.costPrice,lineTotal:selectedPrice*x.quantity,saleUnitName:x.unit??p.unit,saleUnitQuantity:x.quantity,unitConversionFactor:multiplier,saleUnitPrice:selectedPrice};});
  const total=lines.reduce((a,x)=>a+x.lineTotal,0);
  const sale:Sale={id:"local-"+Date.now(),receiptNumber:"DEMO-"+String(sales.length+1).padStart(4,"0"),createdAt:new Date().toISOString(),lines,subtotal:total,discount:0,total,amountPaid:total,balance:0,paymentMethod:"cash",status:"completed"};
  setSales(v=>[sale,...v]);setProducts(v=>v.map(p=>{const line=cart.find(x=>x.productId===p.id);return line?{...p,stockQuantity:p.stockQuantity-line.quantity}:p;}));setCart([]);setNotice("Demo checkout completed: "+sale.receiptNumber);resetToHome();
 }
 if (screen === "Owner" && isPlatformAdmin) {
  return (
   <SafeAreaView style={[s.adminSafe,darkMode&&{backgroundColor:"#081522"}]}>
    <StatusBar barStyle={darkMode?"light-content":"dark-content"} backgroundColor={darkMode?"#081522":"#FFFFFF"}/>
    <ScrollView style={[s.adminScroll,darkMode&&{backgroundColor:"#081522"}]} contentContainerStyle={[s.adminScrollContent,darkMode&&{backgroundColor:"#081522"}]}>
     <PlatformOwnerDashboard darkMode={darkMode} onToggleTheme={toggleTheme}/>
    </ScrollView>
   </SafeAreaView>
  );
 }
 const managerProfit=netProfit(sales,expenses,refunds);
 const posTodayKey=new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Dar_es_Salaam"});
 const posTodaySales=sales.filter(sale=>new Date(sale.createdAt).toLocaleDateString("en-CA",{timeZone:"Africa/Dar_es_Salaam"})===posTodayKey&&sale.status!=="refunded");
 const posWeek=Array.from({length:7},(_,index)=>{const date=new Date();date.setDate(date.getDate()-(6-index));const key=date.toLocaleDateString("en-CA",{timeZone:"Africa/Dar_es_Salaam"});const amount=totalSales(sales.filter(sale=>new Date(sale.createdAt).toLocaleDateString("en-CA",{timeZone:"Africa/Dar_es_Salaam"})===key&&sale.status!=="refunded"));return {label:date.toLocaleDateString("sw-TZ",{weekday:"short",timeZone:"Africa/Dar_es_Salaam"}),amount};});
 const posWeekMax=Math.max(1,...posWeek.map(day=>day.amount));
 const ownerHome=screen==="Home"&&effectiveRole==="owner";
 const compactPageHeader=(["Debts","Expenses","Returns","Sync","Subscription"] as Screen[]).includes(screen);
 const pageTitles:Partial<Record<Screen,string>>=language==="sw"?{Debts:"Kitabu cha Madeni",Expenses:"Gharama za Biashara",Returns:"Marejesho na Rejesho la Fedha",Sync:"Usawazishaji wa Data",Subscription:"Mipango ya GUNX"}:{Debts:"Debt Ledger",Expenses:"Business Expenses",Returns:"Returns & Refunds",Sync:"Offline Sync",Subscription:"Plans"};
 return <SafeAreaView style={[s.safe,{backgroundColor:theme.canvas}]}><StatusBar barStyle={darkMode?"light-content":"dark-content"} backgroundColor={theme.canvas}/>
  <View style={[s.header,{backgroundColor:theme.canvas},ownerHome&&{paddingTop:6,paddingBottom:6,minHeight:44,justifyContent:"flex-end"}]}>{compactPageHeader?<Pressable accessibilityRole="button" onPress={goBack} style={s.backHeader}><Text style={s.backArrow}>‹</Text><Text style={[s.backTitle,!darkMode&&{color:"#142D42"}]}>{pageTitles[screen]??screen}</Text></Pressable>:<>{!ownerHome&&<BusinessBrandBlock name={businessBrand.name} logoUrl={businessBrand.logo} darkMode={darkMode}/>}</>}<View style={s.headerControls}><LanguageToggle darkMode={darkMode}/><NativePressable accessibilityRole="button" accessibilityLabel={darkMode?"Switch to light mode":"Switch to dark mode"} onPress={toggleTheme} style={[s.headerControl,!darkMode&&s.headerControlLight]}><Text style={[s.headerThemeIcon,!darkMode&&{color:"#142D42"}]}>{darkMode?"☀":"☾"}</Text></NativePressable></View></View>
{showMore&&<View style={[s.morePanel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}>{[...new Set<Screen>([...visibleScreens,"Settings"])].filter(x=>!["Home","POS","Stock"].includes(x)).map(x=><Pressable key={x} onPress={()=>navigateTo(x)} style={[s.moreItem,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.moreText,!darkMode&&{color:"#142D42"}]}>{(language==="sw"?{Debts:"Madeni",Expenses:"Gharama",Returns:"Marejesho",Sync:"Usawazishaji",Payments:"Malipo",Reports:"Ripoti",Staff:"Wafanyakazi",Subscription:"Mipango",Settings:"Mipangilio",Owner:"Super Admin"}:{Debts:"Debts",Expenses:"Expenses",Returns:"Returns",Sync:"Offline Sync",Payments:"Payments",Reports:"Reports",Staff:"Staff",Subscription:"Plans",Settings:"Settings",Owner:"Super Admin"} as Partial<Record<Screen,string>>)[x]??x}</Text></Pressable>)}</View>}
  <View style={isDesktop?{flex:1,flexDirection:"row"}:{flex:1}}>
  {isDesktop&&!ownerHome&&<View style={[s.desktopSidebar,{backgroundColor:theme.surface,borderRightColor:theme.border}]}>
    <View style={[s.desktopBrand,{borderBottomColor:theme.border}]}>
      <Text style={[s.desktopBrandName,{color:theme.text}]}>GUNX</Text>
      <Text style={[s.desktopBrandCaption,{color:theme.textMuted}]}>SMART BUSINESS</Text>
      <Text numberOfLines={1} style={[s.desktopBusinessName,{color:theme.text}]}>{businessBrand.name}</Text>
    </View>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{paddingVertical:12}}>
      {visibleScreens.map((item)=>{
        const labels:Partial<Record<Screen,{sw:string;en:string;icon:string}>>={
          Home:{sw:"Muhtasari",en:"Overview",icon:"⌂"},POS:{sw:"Mauzo / POS",en:"Sales / POS",icon:"▣"},
          Stock:{sw:"Stoo",en:"Inventory",icon:"▤"},ICU:{sw:"GUNX ICU",en:"GUNX ICU",icon:"⌁"},
          Debts:{sw:"Madeni",en:"Debts",icon:"◷"},Expenses:{sw:"Gharama",en:"Expenses",icon:"−"},
          Returns:{sw:"Marejesho",en:"Returns",icon:"↶"},Sync:{sw:"Usawazishaji",en:"Sync",icon:"⇄"},
          Payments:{sw:"Malipo",en:"Payments",icon:"◇"},Reports:{sw:"Ripoti",en:"Reports",icon:"▥"},
          Staff:{sw:"Wafanyakazi",en:"Staff",icon:"♙"},Subscription:{sw:"Mipango",en:"Plans",icon:"☆"},
          Settings:{sw:"Mipangilio",en:"Settings",icon:"⚙"},Calculator:{sw:"Kikokotoo",en:"Calculator",icon:"＋"},
          Owner:{sw:"Super Admin",en:"Super Admin",icon:"◆"}
        };
        const label=labels[item]??{sw:item,en:item,icon:"•"};
        const active=screen===item;
        return <Pressable key={item} accessibilityRole="button" accessibilityState={{selected:active}} onPress={()=>navigateTo(item)} style={[s.desktopNavItem,active&&{backgroundColor:darkMode?"#174A40":"#DDF7ED",borderColor:theme.accent}]}>
          <Text style={[s.desktopNavIcon,{color:active?theme.accent:theme.textMuted}]}>{label.icon}</Text>
          <Text numberOfLines={1} style={[s.desktopNavLabel,{color:active?theme.text:theme.textMuted}]}>{language==="sw"?label.sw:label.en}</Text>
          {active&&<View style={[s.desktopNavIndicator,{backgroundColor:theme.accent}]}/>}
        </Pressable>;
      })}
    </ScrollView>
    <View style={[s.desktopSidebarFooter,{borderTopColor:theme.border}]}>
      <Text style={[s.desktopFooterText,{color:theme.textMuted}]}>{language==="sw"?"Biashara yako. Data zako.":"Your Business. Your Data."}</Text>
    </View>
  </View>}
  <ScrollView style={{flex:1,minWidth:0}} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content,{backgroundColor:theme.canvas,width:"100%",maxWidth:isDesktop?GUNX_LAYOUT.wideContentMaxWidth:GUNX_LAYOUT.contentMaxWidth,paddingHorizontal:isDesktop?GUNX_LAYOUT.desktopGutter:GUNX_LAYOUT.screenGutter}]}>
    {screen==="Home"&&effectiveRole==="owner"&&<OwnerBusinessDashboard darkMode={darkMode} shopId={shopId} sales={sales} products={products} expenses={expenses} debts={debts} refunds={refunds} refundsLoaded={refundsLoaded} pendingSales={pendingOutbox} notice={notice} online={isConnected} onNavigate={navigateTo}/>}
    {screen==="Home"&&effectiveRole!=="owner"&&<> 
     <View style={[s.profileHero,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.profileCopy}><Text style={s.eyebrow}>WELCOME BACK</Text><Text style={[s.heroTitle,!darkMode&&{color:"#142D42"}]}>{effectiveRole==="manager"?"Business Manager":effectiveRole==="cashier"?"Cashier":"Stockkeeper"}</Text><Text style={s.rolePill}>{effectiveRole.toUpperCase()}</Text></View><View style={s.profileAvatar}><Text style={s.avatarLetter}>{effectiveRole==="manager"?"M":effectiveRole==="cashier"?"C":"S"}</Text></View></View>
     {effectiveRole==="manager"&&<><View style={s.row}><Metric darkMode={darkMode} label="NET SALES" value={refundsLoaded?formatTZS(totalSales(sales,refundTotal)):"Inapakia"}/><Metric darkMode={darkMode} label="EST. NET PROFIT*" value={refundsLoaded?(managerProfit===null?"Haijapatikana":formatTZS(managerProfit)):"Inapakia"}/></View><View style={s.row}><Metric darkMode={darkMode} label="LOW STOCK" value={lowStock+" items"}/><Metric darkMode={darkMode} label="SALES COUNT" value={String(countSales(sales))}/></View><View style={s.row}><Metric darkMode={darkMode} label="MADENI YALIYOBAKI" value={formatTZS(outstandingDebt)}/><Metric darkMode={darkMode} label="GHARAMA" value={formatTZS(expenses.reduce((a,x)=>a+x.amount,0))}/></View></>}
     {effectiveRole==="cashier"&&<><View style={s.row}><Metric darkMode={darkMode} label="MAUZO YAKO" value={formatTZS(totalSales(sales.filter(sale=>sale.status!=="refunded")))}/><Metric darkMode={darkMode} label="IDADI YA RISITI" value={String(countSales(sales.filter(sale=>sale.status!=="refunded")))}/></View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Takwimu hizi zinahusu mauzo yaliyohusishwa na akaunti yako pekee.</Text></>}
     {effectiveRole==="stockkeeper"&&<><View style={s.row}><Metric darkMode={darkMode} label="BIDHAA ZINAZOFUATILIWA" value={String(products.filter(p=>p.active).length)}/><Metric darkMode={darkMode} label="LOW STOCK" value={lowStock+" items"}/></View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Una ruhusa ya kuona bidhaa na kupokea stock; taarifa za fedha hazionyeshwi.</Text></>}
     <Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Management Tools</Text><View style={s.actionGrid}>{(effectiveRole==="cashier"?[["＋","New Sale","POS"],["▤","My Debts","Debts"],["⇄","Sync Status","Sync"]]:effectiveRole==="stockkeeper"?[["▤","Stock Check","Stock"],["⇄","Sync Status","Sync"]]:[["▣","Sales & POS","POS"],["▤","Stock Inventory","Stock"],["♙","Employees","Staff"],["▥","Business Reports","Reports"]]).filter(item=>visibleScreens.includes(item[2] as Screen)).map(([icon,label,target])=><Pressable key={target} onPress={()=>navigateTo(target as Screen)} style={[s.actionTile,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.actionIcon}>{icon}</Text><Text style={[s.actionLabel,!darkMode&&{color:"#142D42"}]}>{label}</Text></Pressable>)}</View>
     <Text style={s.notice}>{isConnected===false?"OFFLINE · ":isConnected===true?"ONLINE · ":""}{pendingOutbox.length>0?pendingOutbox.length+" mauzo yanasubiri kusawazishwa. ":""}{notice}</Text>
    </>}
   {screen==="ICU"&&effectiveRole==="owner"&&!isPlatformAdmin&&<BusinessICUMonitor sales={sales} products={products} expenses={expenses} refunds={refunds} darkMode={darkMode} language={language} online={isConnected} databaseConfigured={supabaseConfigured}/>}
   {screen==="POS"&&<PosDashboard
      language={language}
      darkMode={darkMode}
      products={products}
      sales={sales}
      expenses={expenses}
      debts={visibleDebts}
      customers={customers}
      cart={cart}
      branches={availableBranches}
      activeBranchId={activeBranchId}
      canSwitchBranch={!cart.length&&!pendingCheckoutKey&&Object.keys(pendingStockReceipts).length===0&&!pharmacyReceiptKey&&!pharmacyOpeningKey&&!pharmacyAdjustmentKey}
      pharmacyMode={businessMode==="pharmacy"}
      pharmacyProductDetails={pharmacyProductDetails}
      productUnitOptions={productUnitOptions}
      online={isConnected}
      pendingSales={pendingOutbox.length}
      notice={notice}
      profitValue={managerProfit}
      showProfit={effectiveRole==="owner"||effectiveRole==="manager"}
      checkoutBusy={cloudLoading}
      visibleScreens={visibleScreens}
      onAdd={add}
      onDecrease={decreaseCart}
      onSetQuantity={setCartLineQuantity}
      onClearCart={()=>{if(!pendingCheckoutKey)setCart([]);}}
      onCheckout={checkout}
      onCreateCustomer={createPosCustomer}
      onNavigate={target=>navigateTo(target)}
      onSelectBranch={branch=>{setActiveBranchId(branch.id);setCart([]);setPharmacyReceiptKey(null);setPharmacyOpeningKey(null);setSelectedPharmacyBatchId(null);setPharmacyAdjustmentKey(null);setNotice("Tawi limebadilishwa: "+branch.name);}}
    />}
    {screen==="Stock"&&businessMode==="pharmacy"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Pharmacy Batch Management</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Stock ya Pharmacy inadhibitiwa kwa batch na expiry. Dispensing hutumia FEFO na hairuhusiwi offline.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Tawi la Pharmacy</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)} onPress={()=>{setActiveBranchId(branch.id);setPharmacyBatches([]);setPharmacyExpiryAlerts([]);setPharmacyReceiptKey(null);setPharmacyOpeningKey(null);setSelectedPharmacyBatchId(null);setPharmacyAdjustmentKey(null);}} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Chagua dawa</Text>{products.filter(p=>p.active).map(p=><Pressable key={p.id} onPress={()=>{setPharmacyProductId(p.id);setPharmacyReceiptKey(null);setPharmacyOpeningKey(null);}} style={{padding:11,marginTop:7,borderWidth:1,borderRadius:10,borderColor:pharmacyProductId===p.id?"#159A70":"#64748B",backgroundColor:pharmacyProductId===p.id?"#D1FAE5":"transparent"}}><Text style={{fontWeight:"800",color:pharmacyProductId===p.id?"#065F46":darkMode?"#F4F7FA":"#142D42"}}>{p.name} · Stock {p.stockQuantity} {p.unit}</Text></Pressable>)}<Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Taarifa za dawa</Text><TextInput value={pharmacyGenericName} onChangeText={setPharmacyGenericName} placeholder="Generic name" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBrandName} onChangeText={setPharmacyBrandName} placeholder="Brand name (optional)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyStrength} onChangeText={setPharmacyStrength} placeholder="Strength (mf. 500 mg)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyDosageForm} onChangeText={setPharmacyDosageForm} placeholder="Dosage form (Tablet, Syrup...)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBaseUnit} onChangeText={setPharmacyBaseUnit} placeholder="Base unit (tablet, ml...)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyPackUnit} onChangeText={setPharmacyPackUnit} placeholder="Pack unit (strip, bottle...)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyUnitsPerPack} onChangeText={setPharmacyUnitsPerPack} placeholder="Units per pack" keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={s.field}/><Button label="Hifadhi taarifa za dawa" onPress={()=>void savePharmacyProductDetails()}/></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Pokea batch mpya</Text><TextInput value={pharmacyBatchNumber} onChangeText={setPharmacyBatchNumber} placeholder="Batch / Lot number" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBatchExpiry} onChangeText={setPharmacyBatchExpiry} placeholder="Expiry date (YYYY-MM-DD)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBatchQuantity} onChangeText={setPharmacyBatchQuantity} placeholder="Quantity (base units)" keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBatchUnitCost} onChangeText={setPharmacyBatchUnitCost} placeholder="Unit cost (TZS)" keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacySupplier} onChangeText={setPharmacySupplier} placeholder="Supplier (optional)" placeholderTextColor="#8194A5" style={s.field}/><Button label="Pokea batch" onPress={()=>void receivePharmacyBatch(false)}/><Button quiet label="Rekodi batch ya opening stock iliyopo" onPress={()=>void receivePharmacyBatch(true)}/><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Opening batch hutenga stock ya zamani iliyopo bila kuongeza tena jumla ya stock. Usitumie kupokea mzigo mpya.</Text></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Batch na expiry alerts</Text>{pharmacyExpiryAlerts.length===0?<Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Hakuna alert iliyopatikana au akaunti haina ruhusa ya kuona expiry alerts.</Text>:pharmacyExpiryAlerts.map((a:any)=><View key={a.batch_id} style={s.list}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{a.product_name} · {a.batch_number}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{a.alert_status==="expired"?"IMEISHA MUDA":"Inakaribia kuisha"} · {a.expiry_date} · Siku {a.days_to_expiry}</Text></View><Text style={s.stock}>{a.quantity_remaining}</Text></View>)}{pharmacyBatches.map((b:any)=><View key={b.id} style={s.list}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{products.find(p=>p.id===b.product_id)?.name??"Dawa"} · {b.batch_number}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Expiry {b.expiry_date} · Unit cost {formatTZS(Number(b.unit_cost))}</Text></View><Text style={s.stock}>{b.quantity_remaining}</Text><Button label="Adjust" quiet onPress={()=>{setSelectedPharmacyBatchId(b.id);setPharmacyAdjustmentKey(null);}}/></View>)}{selectedPharmacyBatchId&&<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Rekebisha batch stock</Text><TextInput value={pharmacyAdjustment} onChangeText={v=>{setPharmacyAdjustment(v);setPharmacyAdjustmentKey(null);}} placeholder="Quantity change (+ kuongeza / - kupunguza)" keyboardType="numbers-and-punctuation" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyAdjustmentReason} onChangeText={v=>{setPharmacyAdjustmentReason(v);setPharmacyAdjustmentKey(null);}} placeholder="Sababu ya adjustment (lazima)" placeholderTextColor="#8194A5" style={s.field}/><Button label="Thibitisha adjustment" onPress={()=>void adjustPharmacyBatch()}/><Button quiet label="Ghairi" onPress={()=>{setSelectedPharmacyBatchId(null);setPharmacyAdjustmentKey(null);}}/></View>}</View></>}
   {screen==="Stock"&&businessMode!=="pharmacy"&&<><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Tawi lililochaguliwa: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8,marginTop:8}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)||Boolean(stockOutProductId)||stockOutBusy} onPress={()=>setActiveBranchId(branch.id)} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View>
   <View style={{marginTop:14,marginBottom:12,padding:14,borderRadius:16,borderWidth:1,borderColor:darkMode?"#29466F":"#DCE5EC",backgroundColor:darkMode?"#10213D":"#FFFFFF",gap:10}}>
    <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8}}>
     <View style={{flex:1}}>
      <Text style={{fontSize:10,fontWeight:"900",letterSpacing:1.2,color:"#0B9872"}}>GUNX · STOCK CONTROL</Text>
      <Text style={{fontSize:19,fontWeight:"900",color:darkMode?"#F4F7FA":"#142D42"}}>{businessBrand.name}</Text>
      <Text style={{fontSize:12,fontWeight:"700",color:darkMode?"#B8C7D5":"#526477"}}>{availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi lililochaguliwa"}</Text>
     </View>
     <Pressable accessibilityRole="button" accessibilityLabel="Fungua arifa za stock" onPress={()=>setStockWorkspaceTab("alerts")} style={{minWidth:46,minHeight:46,borderRadius:13,borderWidth:1,borderColor:darkMode?"#456178":"#DCE5EC",backgroundColor:darkMode?"#132B40":"#F8FAFC",alignItems:"center",justifyContent:"center"}}>
      <Text style={{fontSize:20,color:darkMode?"#F4F7FA":"#142D42"}}>🔔</Text>
      {branchStockAlerts.filter(a=>a.branch_id===activeBranchId&&a.status==="active").length>0&&<View style={{position:"absolute",right:5,top:4,minWidth:17,height:17,borderRadius:9,backgroundColor:"#DC4444",alignItems:"center",justifyContent:"center"}}><Text style={{color:"#FFFFFF",fontSize:9,fontWeight:"900"}}>{Math.min(99,branchStockAlerts.filter(a=>a.branch_id===activeBranchId&&a.status==="active").length)}</Text></View>}
     </Pressable>
    </View>
    <View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>
     {[{label:"TOTAL PRODUCTS",value:String(products.filter(p=>p.active).length),tone:"#16A37A"},{label:"STOCK VALUE",value:effectiveRole==="owner"||managerPermissions.includes("costs.view")?formatTZS(products.filter(p=>p.active).reduce((sum,p)=>sum+(p.costPrice||0)*p.stockQuantity,0)):"••••",tone:"#D69E0B"},{label:"LOW STOCK",value:String(products.filter(p=>p.active&&p.reorderLevel>0&&p.stockQuantity<=p.reorderLevel).length),tone:"#D69E0B"},{label:"STOCK OUT",value:String(products.filter(p=>p.active&&p.stockQuantity<=0).length),tone:"#D94848"}].map(metric=><View key={metric.label} style={{flexGrow:1,width:"47%",minHeight:76,padding:11,borderRadius:12,borderWidth:1,borderColor:darkMode?"#29466F":"#DCE5EC",backgroundColor:darkMode?"#132B40":"#F8FAFC",justifyContent:"space-between"}}>
      <Text style={{fontSize:9,fontWeight:"900",letterSpacing:0.7,color:darkMode?"#B8C7D5":"#526477"}}>{metric.label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{fontSize:17,fontWeight:"900",color:darkMode?"#F4F7FA":"#142D42"}}>{metric.value}</Text>
      <View style={{height:3,width:28,borderRadius:3,backgroundColor:metric.tone}}/>
     </View>)}
    </View>
    <View style={{flexDirection:"row",flexWrap:"wrap",gap:6}}>
     {[{id:"overview",label:"Muhtasari"},{id:"warehouse",label:"Stoo Kuu / Matawi"},{id:"out",label:"Stock Out"},{id:"alerts",label:"Arifa"},{id:"history",label:"Historia"},...((effectiveRole==="owner"||(effectiveRole==="manager"&&managerPermissions.includes("products.manage")))?[{id:"products",label:"Bidhaa"}]:[])].map(tab=><Pressable key={tab.id} onPress={()=>setStockWorkspaceTab(tab.id as typeof stockWorkspaceTab)} style={{flexGrow:1,minWidth:"29%",paddingHorizontal:9,paddingVertical:10,borderRadius:10,alignItems:"center",backgroundColor:stockWorkspaceTab===tab.id?"#0B9872":darkMode?"#061127":"#F1F5F9",borderWidth:1,borderColor:stockWorkspaceTab===tab.id?"#16C79A":darkMode?"#29466F":"#DCE5EC"}}>
      <Text style={{fontSize:10,fontWeight:"900",color:stockWorkspaceTab===tab.id?"#FFFFFF":darkMode?"#DCE8F5":"#334155"}}>{tab.label}</Text>
     </Pressable>)}
    </View>
   </View>
   {stockWorkspaceTab==="overview"&&<View style={{padding:14,borderRadius:14,backgroundColor:darkMode?"#10213D":"#FFFFFF",borderWidth:1,borderColor:darkMode?"#29466F":"#DCE5EC",gap:8}}>
    <Text style={{fontSize:15,fontWeight:"900",color:darkMode?"#F4F7FA":"#142D42"}}>Hali ya stock ya tawi</Text>
    <Text style={{fontSize:12,lineHeight:18,color:darkMode?"#B8C7D5":"#526477"}}>Bidhaa {products.filter(p=>p.active).length} · Stock ndogo {products.filter(p=>p.active&&p.reorderLevel>0&&p.stockQuantity<=p.reorderLevel).length} · Stock imeisha {products.filter(p=>p.active&&p.stockQuantity<=0).length}</Text>
    <Text style={{fontSize:11,lineHeight:17,color:darkMode?"#B8C7D5":"#526477"}}>Chagua sehemu hapo juu ili kupokea mzigo, kuhamisha kwenda matawi, kurekodi stock out au kukagua arifa na historia.</Text>
   </View>}
   {(effectiveRole==="owner"||(effectiveRole==="manager"&&managerPermissions.includes("products.manage")))&&stockWorkspaceTab==="products"&&<ProductManagement darkMode={darkMode} language={language} shopId={shopId} branchId={activeBranchId} canManageOverride={effectiveRole==="owner"||(effectiveRole==="manager"&&managerPermissions.includes("products.manage"))} canReceiveMainStock={effectiveRole==="owner"||(effectiveRole==="manager"&&managerPermissions.includes("stock.manage"))} onProductsChanged={()=>{void refreshProductsFromCloud();}}/>}<View style={{display:stockWorkspaceTab==="warehouse"?"flex":"none"}}><MainWarehousePanel shopId={shopId} products={products} branches={availableBranches} unitOptions={productUnitOptions} darkMode={darkMode} canManageStock={effectiveRole==="owner"||effectiveRole==="stockkeeper"||(effectiveRole==="manager"&&managerPermissions.includes("stock.manage"))} onChanged={()=>{void refreshProductsFromCloud();}}/></View>{stockWorkspaceTab==="out"&&products.filter(p=>p.active).map(p=><View key={p.id} style={[s.panel,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}>
   <View style={{flexDirection:"row",alignItems:"center",gap:10}}>
    <View style={s.productThumb}>{p.imageUrl?<Image source={{uri:p.imageUrl}} style={s.productPhoto} resizeMode="cover"/>:<Text style={s.productPlaceholder}>▣</Text>}</View>
    <View style={s.flex}>
     <Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{p.name}</Text>
     <Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>SKU {p.sku} · Stock ya tawi: {p.stockQuantity} {p.unit}</Text>
    </View>
   </View>
   <Text style={[s.muted,{marginTop:8},!darkMode&&{color:"#526477"}]}>Kupokea mzigo mpya: tumia sehemu ya Stoo Kuu hapo juu, kisha hamisha bidhaa kwenda tawi hili.</Text>
   <View style={{marginTop:7}}>
    <Button label="− Stock out" disabled={stockOutBusy} onPress={()=>{setStockOutProductId(p.id);setStockOutQuantity("1");setStockOutType("damage");setStockOutReason("");setStockOutKey(null);}}/>
   </View>
  </View>)}<Modal visible={stockWorkspaceTab==="out"&&Boolean(stockOutProductId)} transparent animationType="slide" statusBarTranslucent onRequestClose={()=>{if(!stockOutBusy)setStockOutProductId(null);}}><View style={{flex:1,justifyContent:"flex-end",backgroundColor:"rgba(0,0,0,0.58)"}}><KeyboardAvoidingView style={{width:"100%",maxHeight:"92%"}} behavior={Platform.OS==="ios"?"padding":"height"} keyboardVerticalOffset={Platform.OS==="ios"?12:0}><ScrollView ref={stockOutScrollRef} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator contentContainerStyle={{padding:18,paddingBottom:Platform.OS==="ios"?56:72,borderTopLeftRadius:22,borderTopRightRadius:22,backgroundColor:darkMode?"#102438":"#FFFFFF",gap:10}}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Punguza / Rekebisha Stock</Text><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{products.find(item=>item.id===stockOutProductId)?.name??"Bidhaa"}</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Stock ya sasa: {products.find(item=>item.id===stockOutProductId)?.stockQuantity??0} {products.find(item=>item.id===stockOutProductId)?.unit??""}</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Bidhaa iliyorudishwa kutoka kwenye risiti itumie sehemu ya Marejesho ili stock na mauzo viunganishwe; tumia correction kwa marekebisho yasiyohusiana na risiti.</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:7}}>{([{id:"damage",label:"Imeharibika"},{id:"loss",label:"Imepotea"},{id:"correction",label:"Correction ±"},{id:"count",label:"Hesabu halisi"}] as const).map(option=><Pressable key={option.id} disabled={stockOutBusy} onPress={()=>{setStockOutType(option.id);setStockOutKey(null);}} style={{paddingHorizontal:10,paddingVertical:9,borderRadius:9,borderWidth:1,borderColor:stockOutType===option.id?"#159A70":darkMode?"#456178":"#CBD5E1",backgroundColor:stockOutType===option.id?(darkMode?"#174A40":"#D1FAE5"):"transparent"}}><Text style={{color:stockOutType===option.id?(darkMode?"#A7F3D0":"#065F46"):darkMode?"#E2E8F0":"#334155",fontWeight:"800",fontSize:13}}>{option.label}</Text></Pressable>)}</View><TextInput value={stockOutQuantity} onChangeText={value=>{setStockOutQuantity(value);setStockOutKey(null);}} placeholder={stockOutType==="count"?"Idadi iliyohesabiwa":stockOutType==="correction"?"Kiasi (+ kuongeza / - kupunguza)":"Idadi ya kupunguza"} placeholderTextColor="#8194A5" keyboardType="decimal-pad" editable={!stockOutBusy} style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Stock itakayobaki: {(()=>{const current=products.find(item=>item.id===stockOutProductId)?.stockQuantity??0;const amount=Number(stockOutQuantity);return !Number.isFinite(amount)?"—":stockOutType==="count"?amount:stockOutType==="correction"?current+amount:current-amount;})()} {products.find(item=>item.id===stockOutProductId)?.unit??""}</Text><TextInput value={stockOutReason} onChangeText={value=>{setStockOutReason(value);setStockOutKey(null);}} onFocus={()=>{setTimeout(()=>stockOutScrollRef.current?.scrollToEnd({animated:true}),250);}} placeholder="Sababu / maelezo (mfano: bidhaa imevunjika)" placeholderTextColor="#8194A5" editable={!stockOutBusy} multiline style={[s.field,{minHeight:76,textAlignVertical:"top"},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/><Button label={stockOutBusy?"Inahifadhi...":"Thibitisha mabadiliko ya stock"} onPress={()=>void submitStockOut()}/><Button quiet label="Funga" onPress={()=>{if(!stockOutBusy)setStockOutProductId(null);}}/></ScrollView></KeyboardAvoidingView></View></Modal><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Stock in na Stock out huhifadhiwa kupitia RPC salama na audit ledger. Stock haiwezi kushuka chini ya sifuri. {effectiveRole==="stockkeeper"?"Mabadiliko ya katalogi yanasimamiwa na mmiliki au meneja.":""}</Text>{stockWorkspaceTab==="alerts"&&<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Arifa za stock ndogo</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Tawi: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Tawi"}</Text>{branchStockAlerts.filter(alert=>alert.branch_id===activeBranchId&&alert.status==="active").length===0?<Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Hakuna arifa hai za stock ndogo kwenye tawi hili.</Text>:branchStockAlerts.filter(alert=>alert.branch_id===activeBranchId&&alert.status==="active").map(alert=><View key={alert.alert_id} style={{paddingVertical:9,borderBottomWidth:1,borderBottomColor:darkMode?"#29475D":"#DCE5EC"}}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{alert.product_name}</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Stock sasa: {products.find(item=>item.id===alert.product_id)?.stockQuantity??"—"} · Kiwango cha chini: {alert.reorder_level}</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Wakati wa arifa: {alert.quantity_at_alert}</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>{new Date(alert.triggered_at).toLocaleString("sw-TZ")} · {alert.read_at?"Imesomwa":"Haijasomwa"}</Text>{!alert.read_at&&<Button label="Weka kuwa imesomwa" quiet onPress={()=>void markBranchStockAlertRead(alert.alert_id)}/>}</View>)}</View>}{stockWorkspaceTab==="history"&&<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Historia ya stock adjustments</Text>{(stockPanelBranchId===activeBranchId?stockAdjustmentHistory:[]).length===0?<Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Hakuna marekebisho yaliyorekodiwa kwenye tawi hili.</Text>:(stockPanelBranchId===activeBranchId?stockAdjustmentHistory:[]).map(row=><View key={row.id} style={{paddingVertical:9,borderBottomWidth:1,borderBottomColor:darkMode?"#29475D":"#DCE5EC"}}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{products.find(item=>item.id===row.product_id)?.name??"Bidhaa"} · {row.adjustment_type}</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Kabla {row.quantity_before} → Baada {row.quantity_after} · Δ {row.quantity_change}</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>{row.reason} · {new Date(row.created_at).toLocaleString("sw-TZ")}</Text></View>)}</View>}</>}
   {screen==="Debts"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Kitabu cha Madeni</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Tawi: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)||Object.keys(pendingStockReceipts).length>0||Boolean(pharmacyReceiptKey)||Boolean(pharmacyOpeningKey)||Boolean(pharmacyAdjustmentKey)} onPress={()=>setActiveBranchId(branch.id)} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Rekodi madeni ya wateja na malipo wanayorejesha.</Text><Metric darkMode={darkMode} label="💳 JUMLA YA MADENI YALIYOBAKI" value={formatTZS(outstandingDebt)}/><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Ongeza deni jipya</Text><TextInput value={debtorName} onChangeText={setDebtorName} placeholder="Jina la mteja" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={debtAmount} onChangeText={setDebtAmount} placeholder="Kiasi cha deni (TZS)" placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Button label={supabaseConfigured ? "Hifadhi deni" : "Hifadhi deni (demo)"} onPress={addDebt}/></View><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Orodha ya Hivi Karibuni</Text>{visibleDebts.length===0?<Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Hakuna deni lililorekodiwa bado. Madeni mapya yataonekana hapa.</Text>:visibleDebts.map(d=><View key={d.id} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{d.customerName}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Deni la awali: {formatTZS(d.originalAmount)} · Amelipa: {formatTZS(d.amountPaid)}</Text><Text style={s.total}>Baki: {formatTZS(d.balance)}</Text>{d.balance>0&&<><TextInput value={repaymentAmount} onChangeText={setRepaymentAmount} placeholder="Kiasi cha kurejesha (TZS)" placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Button label="Rekodi marejesho" quiet onPress={()=>repayDebt(d.id)}/></>}</View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? "Madeni na marejesho huhifadhiwa kwenye database ya duka." : "Data hii ni ya majaribio kwenye kumbukumbu ya muda ya app; bado haisawazishwi na database."}</Text></>}
   {screen==="Expenses"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Gharama za Biashara</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Tawi: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)} onPress={()=>setActiveBranchId(branch.id)} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Cashier anaweza kurekodi gharama za tawi lake na kughairi gharama aliyoingiza kabla ripoti haijafungwa. Historia haitafutwa.</Text><Metric darkMode={darkMode} label="💰 JUMLA YA GHARAMA" value={formatTZS(expenses.filter(x=>!x.voidedAt).reduce((a,x)=>a+x.amount,0))}/><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Ongeza gharama</Text><TextInput value={expenseName} onChangeText={setExpenseName} placeholder="Mfano: Usafiri, kodi, umeme" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={expenseAmount} onChangeText={setExpenseAmount} placeholder="Kiasi (TZS)" placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Njia ya malipo ya gharama</Text><View style={{flexDirection:"row",gap:8,flexWrap:"wrap"}}>{(["cash","mobile_money","bank"] as const).map(method=><Pressable key={method} onPress={()=>setExpensePaymentMethod(method)} style={{padding:9,borderRadius:10,borderWidth:1,borderColor:expensePaymentMethod===method?"#159A70":"#64748B",backgroundColor:expensePaymentMethod===method?"#D1FAE5":"transparent"}}><Text style={{color:expensePaymentMethod===method?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{method==="cash"?"Cash":method==="mobile_money"?"Mobile Money":"Bank"}</Text></Pressable>)}</View><Button label={supabaseConfigured ? "Hifadhi gharama" : "Hifadhi gharama (demo)"} onPress={addExpense}/></View><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Orodha ya Hivi Karibuni</Text>{expenses.length===0?<Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Hakuna gharama iliyorekodiwa bado. Gharama mpya zitaonekana hapa.</Text>:expenses.map(e=><View key={e.id} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={{flexDirection:"row",alignItems:"center",gap:10}}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"},e.voidedAt&&{textDecorationLine:"line-through",opacity:0.65}]}>{e.description}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date((e.expenseDate??e.createdAt).slice(0,10)+"T00:00:00").toLocaleDateString("sw-TZ")} · {formatTZS(e.amount)}</Text>{e.voidedAt&&<Text style={{color:"#DC6B45",fontWeight:"800",marginTop:4}}>IMEGHAIRISHWA · {e.voidReason??"Sababu haijaainishwa"}</Text>}</View>{!e.voidedAt&&(effectiveRole==="owner"||(effectiveRole==="cashier"&&e.createdBy===userId))&&<Button quiet label="Ghairi" onPress={()=>{setVoidExpenseId(e.id);setVoidExpenseReason("");}}/>}</View>{voidExpenseId===e.id&&<View style={{marginTop:10}}><TextInput value={voidExpenseReason} onChangeText={setVoidExpenseReason} placeholder="Sababu ya kughairi gharama" placeholderTextColor="#8194A5" style={s.field}/><Button label="Thibitisha kughairi" onPress={()=>voidExpense(e.id)}/><Button quiet label="Rudi" onPress={()=>{setVoidExpenseId(null);setVoidExpenseReason("");}}/></View>}</View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? "Gharama hizi zimehifadhiwa kwenye database ya duka." : "Gharama zinawekwa kwenye demo tu; data haitadumu baada ya app kufungwa."}</Text></>}
   {screen==="Returns"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Marejesho na Rejesho la Fedha":"Returns & Refunds"}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Chagua bidhaa na kiasi kinachorejeshwa. Mfumo huzuia kurejesha idadi iliyokwisha rudishwa na husasisha stock baada ya uthibitisho.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Sababu ya kurejesha</Text><TextInput value={refundReason} onChangeText={setRefundReason} placeholder="Mfano: Bidhaa imeharibika / mteja amerejesha" placeholderTextColor="#8194A5" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Kwa sasa marejesho yanaruhusiwa kwa mauzo yaliyolipwa kikamilifu. Njia ya refund inayotumika ni cash.</Text></View><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Mauzo Yanayoweza Kurejeshwa</Text>{sales.filter(sale=>sale.status==="completed"&&sale.amountPaid>=sale.total&&sale.lines.some(line=>line.quantity-returnedQuantity(sale,line)>0)).length===0?<View style={[s.emptyState,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.emptyIcon}>↩</Text><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>Hakuna mauzo yanayosubiri marejesho</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Risiti za mauzo yaliyolipwa kikamilifu zitaonekana hapa endapo bidhaa zitastahili kurejeshwa.</Text></View>:sales.filter(sale=>sale.status==="completed"&&sale.amountPaid>=sale.total&&sale.lines.some(line=>line.quantity-returnedQuantity(sale,line)>0)).map(sale=><View key={sale.id} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>Risiti {sale.receiptNumber}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date(sale.createdAt).toLocaleString("sw-TZ")} · {sale.lines.length} bidhaa</Text>{sale.lines.map((line,index)=>{const key=sale.id+":"+(line.id??line.productId+":"+index);const returned=returnedQuantity(sale,line);const remaining=Math.max(0,line.quantity-returned);return <View key={key} style={{marginTop:10,padding:10,borderWidth:1,borderColor:darkMode?"#2B4B61":"#CBD5E1",borderRadius:10}}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{line.productName}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Iliuzwa: {line.quantity} · Zilizorejeshwa: {returned} · Zilizobaki: {remaining}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Bei ya kipande: {formatTZS(line.unitPrice)}</Text>{remaining>0&&<TextInput value={refundQuantities[key]??""} onChangeText={value=>setRefundQuantities(v=>({...v,[key]:value.replace(/[^0-9.]/g,"")}))} placeholder={"Idadi ya kurejesha (max "+remaining+")"} placeholderTextColor="#8194A5" keyboardType="decimal-pad" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/>}</View>})}<Text style={s.total}>Thamani ya risiti: {formatTZS(sale.total)}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Makadirio ya kiasi cha kurejeshwa: {estimateSelectedRefund(sale)===null?"—":formatTZS(estimateSelectedRefund(sale)!)}</Text><Button label={supabaseConfigured?"Thibitisha marejesho yaliyochaguliwa":"Rejesha bidhaa zilizochaguliwa (demo)"} quiet onPress={()=>refundSale(sale)}/></View>)}{sales.filter(sale=>sale.status==="refunded").length>0&&<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Risiti zilizorejeshwa kikamilifu: {sales.filter(sale=>sale.status==="refunded").length}</Text>}</>}
   {screen==="Sync"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Ukaguzi wa Usawazishaji":"Offline Sync Review"}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Mauzo yaliyohifadhiwa kwenye simu lakini bado hayajathibitishwa na server. Usifute rekodi hizi kama fedha tayari zimepokelewa.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Metric darkMode={darkMode} label="MAUZO YANAYOSUBIRI" value={String(pendingOutbox.length)}/><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Hali ya mtandao: {isConnected===true?"ONLINE":isConnected===false?"OFFLINE":"INAKAGUA"}</Text></View>{pendingOutbox.length===0?<View style={[s.emptyState,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.emptyIcon}>✓</Text><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>Hakuna mauzo yanayosubiri</Text><Text style={[s.muted,!darkMode&&{color:"#526477"}]}>Mauzo yote yaliyohifadhiwa kwenye simu yamesawazishwa au hakuna mauzo ya offline kwa sasa.</Text></View>:pendingOutbox.map(item=><View key={item.idempotencyKey} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{item.sale.receiptNumber}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date(item.queuedAt).toLocaleString("sw-TZ")} · {item.items.length} bidhaa</Text>{item.sale.lines.map((line,index)=><Text key={line.productId+index} style={[s.muted,!darkMode&&{color:"#142D42"}]}>{line.productName} × {line.quantity} · {formatTZS(line.lineTotal)}</Text>)}<Text style={s.total}>{formatTZS(item.sale.total)}</Text><Text style={s.notice}>{item.syncIssue==="PRICE_CHANGED"?"Bei ya server imebadilika. Muamala umefungwa kwa ukaguzi wa mmiliki; thibitisha bei na mteja kabla ya kuamua hatua inayofuata.":item.syncIssue==="STOCK_CHANGED"?"Stock ya server haitoshi. Kagua stock na uthibitishe kama mauzo yalifanyika kabla ya kuendelea.":item.syncIssue==="SYNC_FAILED"?"Server haikupokea muamala. Jaribu tena baada ya kuthibitisha intaneti na hali ya database.":"Inasubiri kusawazishwa; bado si mauzo yaliyothibitishwa."}</Text>{(!item.syncIssue||item.syncIssue==="SYNC_FAILED")&&<Button label="Jaribu kusawazisha tena" quiet onPress={()=>retryPendingSale(item.idempotencyKey)}/>}</View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Bei au stock ikibadilika, app haibadilishi bei kimyakimya wala haifuti mauzo. Mmiliki anapaswa kulinganisha risiti ya mteja na rekodi za server kabla ya kuchukua hatua.</Text></>}
   {screen==="Payments"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Payment Instructions</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Manual payment details supplied by the business owner. Confirm the recipient and amount before sending.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.eyebrow}>HALOPESA</Text><Text style={s.paymentNumber}>0621665181</Text><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>REORNADA BINARY RHESPICIOUS</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Use this number for HaloPesa payments.</Text></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.eyebrow}>M-PESA</Text><Text style={s.paymentNumber}>0797665181</Text><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>ELIAS PAUL MARWA</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Use this number for M-Pesa payments.</Text></View><Text style={s.notice}>IMPORTANT: These are manual payment instructions only. App payment verification, automatic Pro activation and provider API callbacks are not connected yet. Never mark a payment as successful based only on a screenshot or customer message.</Text></>}
   {screen==="Reports"&&<>
      <Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Ripoti za Biashara</Text>
      <View style={[s.panel,!darkMode&&{backgroundColor:"#F8FAFC",borderColor:"#D8E2EA"}]}>
        <Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Ripoti ya Tawi</Text>
        <Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>Tawi: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text>
        <View style={{flexDirection:"row",flexWrap:"wrap",gap:8,marginTop:10,marginBottom:14}}>
          {availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)} onPress={()=>{setActiveBranchId(branch.id);setDailyCloseSummary(null);setDailyCloseKey(null);}} style={{paddingHorizontal:14,paddingVertical:10,borderRadius:10,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":darkMode?"#456178":"#CBD5E1",backgroundColor:activeBranchId===branch.id?(darkMode?"#174A40":"#D1FAE5"):(darkMode?"#13283B":"#FFFFFF")}}><Text style={{color:activeBranchId===branch.id?(darkMode?"#A7F3D0":"#065F46"):darkMode?"#E2E8F0":"#334155",fontWeight:"800",fontSize:12}}>{branch.name}</Text></Pressable>)}
        </View>
        <View style={{flexDirection:"row",flexWrap:"wrap",gap:9}}>
          {[
            {label:"Mauzo",value:formatTZS(Number(dailyCloseSummary?.gross_sales??0))},
            {label:"Refunds",value:formatTZS(Number(dailyCloseSummary?.refund_total??0))},
            {label:"Cash",value:formatTZS(Number(dailyCloseSummary?.cash_received??0))},
            {label:"Mobile",value:formatTZS(Number(dailyCloseSummary?.mobile_money_received??0))},
            {label:"Bank",value:formatTZS(Number(dailyCloseSummary?.bank_received??0))},
            {label:"Gharama",value:formatTZS(Number(dailyCloseSummary?.expense_total??0))},
            {label:"Credit balance",value:formatTZS(Number(dailyCloseSummary?.credit_outstanding??0))}
          ].map(item=><View key={item.label} style={{width:"48%",minWidth:125,flexGrow:1,padding:12,borderRadius:11,borderWidth:1,borderColor:darkMode?"#29475D":"#DCE5EC",backgroundColor:darkMode?"#0B1B2A":"#FFFFFF"}}><Text style={{color:darkMode?"#AFC0CF":"#64748B",fontSize:12,fontWeight:"800",letterSpacing:0.45}}>{item.label}</Text><Text style={{color:darkMode?"#F4F7FA":"#142D42",fontSize:14,fontWeight:"900",marginTop:7}}>{item.value}</Text></View>)}
        </View>
        <Text style={[s.heading,!darkMode&&{color:"#142D42"},{marginTop:20}]}>Mchanganuo wa malipo kwa mtoa huduma</Text>
        {paymentProviderBreakdown.length===0?<Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>Hakuna malipo yaliyorekodiwa kwa leo kwenye tawi hili.</Text>:paymentProviderBreakdown.map((row:any,index:number)=>{
          const providerLabels:Record<string,string>={mpesa:"M-Pesa",halopesa:"HaloPesa",mixx_by_yas:"Mixx by Yas",airtel_money:"Airtel Money",nmb:"NMB",crdb:"CRDB",nbc:"NBC"};
          const methodLabel=row.method==="cash"?"Cash":row.method==="mobile_money"?"Mobile Money":"Benki";
          const providerLabel=row.provider?providerLabels[row.provider]??row.provider:methodLabel;
          return <View key={row.method+":"+row.provider+":"+row.verification_status+":"+index} style={[s.list,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}>
            <View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{providerLabel}</Text><Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>{methodLabel} · {row.payment_count} {language==="sw"?"malipo":"payments"} · {row.verification_status==="unverified"?"Haijathibitishwa":row.verification_status==="cash_received"?"Cash iliyopokelewa":row.verification_status}</Text></View>
            <Text style={s.stock}>{formatTZS(Number(row.total_amount))}</Text>
          </View>;
        })}
        <Text style={[s.heading,!darkMode&&{color:"#142D42"},{marginTop:22}]}>Historia ya daily close</Text>
        {branchCloseHistory.length===0?<Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>Hakuna siku zilizofungwa kwenye tawi hili bado.</Text>:branchCloseHistory.map((row:any)=><View key={row.business_date} style={[s.list,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{row.business_date} · Mauzo {formatTZS(Number(row.gross_sales))}</Text><Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>Net {formatTZS(Number(row.net_sales))} · Sales {row.sale_count}</Text></View><Text style={s.stock}>Δ {formatTZS(Number(row.cash_difference))}</Text></View>)}
        {dailyCloseSummary?.is_closed?<Text style={[s.notice,{marginTop:14}]}>Siku imefungwa. Expected cash: {formatTZS(Number(dailyCloseSummary.expected_cash))} · Counted: {formatTZS(Number(dailyCloseSummary.counted_cash))} · Tofauti: {formatTZS(Number(dailyCloseSummary.cash_difference))}</Text>:<>
          <Text style={[s.heading,!darkMode&&{color:"#142D42"},{marginTop:22}]}>Funga siku ya biashara</Text>
          <View style={{marginTop:8,gap:6}}>
            <Text style={{color:darkMode?"#D7E2EC":"#475569",fontSize:13,fontWeight:"800"}}>Opening cash (TZS)</Text>
            <TextInput value={openingCash} onChangeText={setOpeningCash} placeholder="0" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#8194A5":"#64748B"} style={[s.field,{marginTop:0},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/>
          </View>
          <View style={{marginTop:12,gap:6}}>
            <Text style={{color:darkMode?"#D7E2EC":"#475569",fontSize:13,fontWeight:"800"}}>Cash iliyohesabiwa (TZS)</Text>
            <TextInput value={countedCash} onChangeText={setCountedCash} placeholder="0" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#8194A5":"#64748B"} style={[s.field,{marginTop:0},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/>
          </View>
          <Button label={dailyCloseBusy?"Inafunga siku...":"Thibitisha Daily Close"} onPress={()=>void closeBranchDay()}/>
        </>}
      </View>
      <Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477",marginTop:10}]}>{supabaseConfigured ? "Muhtasari wa miamala iliyopakiwa kutoka database ya duka." : "Muhtasari wa data ya majaribio pekee."}</Text>
      <View style={[s.panel,!darkMode&&{backgroundColor:"#F8FAFC",borderColor:"#D8E2EA"}]}>
        <Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Chagua kipindi</Text>
        <View style={{flexDirection:"row",flexWrap:"wrap",gap:8,marginTop:8}}>
          {([{id:"today",label:"Leo"},{id:"7d",label:"Siku 7"},{id:"30d",label:"Siku 30"},{id:"year",label:"Mwaka huu"},{id:"all",label:"Tangu mwanzo"}] as const).map(option=><Pressable key={option.id} onPress={()=>setReportRange(option.id)} style={{width:"31%",minWidth:94,minHeight:42,flexGrow:1,alignItems:"center",justifyContent:"center",paddingHorizontal:8,paddingVertical:10,borderRadius:10,borderWidth:1,borderColor:reportRange===option.id?"#159A70":darkMode?"#36546A":"#CBD5E1",backgroundColor:reportRange===option.id?(darkMode?"#174A40":"#D1FAE5"):(darkMode?"#13283B":"#FFFFFF")}}><Text style={{color:reportRange===option.id?(darkMode?"#A7F3D0":"#065F46"):darkMode?"#DCE8F5":"#475569",fontSize:13,fontWeight:"900",textAlign:"center"}}>{option.label}</Text></Pressable>)}
        </View>
      </View>
      <View style={[s.panel,!darkMode&&{backgroundColor:"#F8FAFC",borderColor:"#D8E2EA"}]}>
        <Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Pakua / Shiriki Ripoti</Text>
        <Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>PDF kwa ripoti rasmi, au CSV inayofunguka kwenye Microsoft Excel na programu nyingine za spreadsheet.</Text>
        <View style={{flexDirection:"row",flexWrap:"wrap",gap:10,marginTop:8}}>
          <View style={{flex:1,minWidth:145}}><Button label="Tengeneza PDF" onPress={()=>exportReport("pdf")}/></View>
          <View style={{flex:1,minWidth:145}}><Button label="Export Excel (CSV)" quiet onPress={()=>exportReport("csv")}/></View>
        </View>
      </View>
      <View style={{flexDirection:"row",flexWrap:"wrap",gap:10,marginTop:6}}>
        <ReportKpi darkMode={darkMode} label="MAUZO BAADA YA REFUNDS" value={reportRefundTotal===null?"Haijapatikana":formatTZS(reportSalesValue)}/>
        <ReportKpi darkMode={darkMode} label="IDADI YA MAUZO" value={String(countSales(reportSales))}/>
        <ReportKpi darkMode={darkMode} label="REFUNDS ZA KIPINDI" value={reportRefundTotal===null?"Haijapatikana":formatTZS(reportRefundTotal)}/>
        <ReportKpi darkMode={darkMode} label="GHARAMA ZA KIPINDI" value={formatTZS(reportExpenseValue)}/>
        <ReportKpi darkMode={darkMode} label="FAIDA HALISI YA MAKADIRIO" value={reportProfit===null?"Haijapatikana":formatTZS(reportProfit)}/>
      </View>
      <View style={{marginTop:12,padding:14,borderRadius:12,borderWidth:1,borderColor:darkMode?"#36546A":"#D8E2EA",backgroundColor:darkMode?"#102438":"#F1F5F9"}}>
        <Text style={{color:darkMode?"#CBD5E1":"#475569",fontSize:13,lineHeight:18}}>Ripoti inachuja mauzo kwa tarehe ya muamala, gharama kwa tarehe ya gharama, na refunds kwa tarehe ya kurejesha. Mauzo yanayosubiri sync hayahesabiwi. Faida ni makadirio kabla ya kodi na gharama ambazo hazijaingizwa.</Text>
      </View>
    </>}
     {screen==="Settings"&&<>
      <Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Mipangilio":"Settings"}</Text>
      <View style={{flexDirection:"row",alignItems:"center",gap:13,padding:16,marginTop:10,marginBottom:8,borderRadius:18,backgroundColor:darkMode?"#102438":"#FFFFFF",borderWidth:1,borderColor:darkMode?"#29475D":"#DCE5EC"}}>
       <View style={{width:58,height:58,borderRadius:29,backgroundColor:darkMode?"#174A40":"#DDF7ED",borderWidth:1.5,borderColor:"#159A70",alignItems:"center",justifyContent:"center",overflow:"hidden"}}>{businessBrand.logo?<Image source={{uri:businessBrand.logo}} style={{width:58,height:58}} resizeMode="cover"/>:<Text style={{fontSize:24,fontWeight:"900",color:darkMode?"#75E0B8":"#087451"}}>{(accountEmail||businessBrand.name||"G").slice(0,1).toUpperCase()}</Text>}</View>
       <View style={{flex:1}}><Text style={{fontSize:16,fontWeight:"900",color:darkMode?"#F4F7FA":"#142D42"}}>{businessBrand.name||"GUNX SMART BUSINESS"}</Text><Text style={{fontSize:12,color:darkMode?"#AFC0CF":"#64748B",marginTop:4}}>{accountEmail||accountPhone||(language==="sw"?"Akaunti yako":"Your account")}</Text><Text style={{fontSize:12,color:"#159A70",fontWeight:"800",marginTop:4}}>{isPlatformAdmin?"Super Admin":effectiveRole==="owner"?(language==="sw"?"Mmiliki":"Owner"):effectiveRole==="manager"?(language==="sw"?"Meneja":"Manager"):effectiveRole==="cashier"?(language==="sw"?"Muuza bidhaa":"Cashier"):(language==="sw"?"Msimamizi wa Stock":"Stockkeeper")}</Text></View>
      </View>
      <View style={[s.panel,{padding:0,overflow:"hidden",marginTop:10},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}>
       <Text style={[s.eyebrow,{paddingHorizontal:14,paddingTop:14}]}>{language==="sw"?"BIASHARA":"BUSINESS"}</Text>
       <View style={{minHeight:56,paddingHorizontal:13,justifyContent:"center",borderBottomWidth:1,borderBottomColor:darkMode?"#29475D":"#E2E8F0"}}><Text style={{fontSize:14,fontWeight:"800",color:darkMode?"#F4F7FA":"#142D42"}}>{language==="sw"?"Jina la biashara":"Business name"}</Text><Text style={{fontSize:13,color:darkMode?"#AFC0CF":"#64748B",marginTop:3}}>{businessBrand.name}</Text></View>
       {effectiveRole==="owner"&&!isPlatformAdmin&&<><SettingsRow darkMode={darkMode} title={language==="sw"?"Badilisha picha ya mmiliki":"Change owner photo"} subtitle={language==="sw"?"Chagua picha kutoka kwenye simu":"Choose a photo from your phone"} onPress={()=>void changeBusinessLogo("owner_photo")}/><SettingsRow darkMode={darkMode} title={language==="sw"?"Badilisha nembo":"Change business logo"} onPress={()=>void changeBusinessLogo("business_logo")}/></>}
       {!!logoNotice&&<Text style={[s.notice,{margin:12}]}>{logoNotice}</Text>}
      </View>
      <View style={[s.panel,{padding:0,overflow:"hidden",marginTop:12},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}>
       <Text style={[s.eyebrow,{paddingHorizontal:14,paddingTop:14}]}>{language==="sw"?"MUONEKANO":"APPEARANCE"}</Text>
       <View style={{minHeight:56,paddingHorizontal:13,paddingVertical:9,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderBottomWidth:1,borderBottomColor:darkMode?"#29475D":"#E2E8F0"}}><Text style={{fontSize:14,fontWeight:"800",color:darkMode?"#F4F7FA":"#142D42"}}>{language==="sw"?"Lugha":"Language"}</Text><View style={{flexDirection:"row",gap:6}}>{(["sw","en"] as const).map(lang=><Pressable key={lang} onPress={()=>void setLanguage(lang).catch(()=>setNotice(language==="sw"?"Lugha haikuweza kuhifadhiwa.":"Language could not be saved."))} style={{minWidth:54,minHeight:36,alignItems:"center",justifyContent:"center",borderRadius:10,borderWidth:1,borderColor:language===lang?"#159A70":darkMode?"#405467":"#CBD5E1",backgroundColor:language===lang?(darkMode?"#174A40":"#DDF7ED"):"transparent"}}><Text style={{fontSize:12,fontWeight:"900",color:language===lang?"#159A70":darkMode?"#F4F7FA":"#334155"}}>{lang==="sw"?"SW":"EN"}</Text></Pressable>)}</View></View>
       <View style={{minHeight:56,paddingHorizontal:13,paddingVertical:9,flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}><Text style={{fontSize:14,fontWeight:"800",color:darkMode?"#F4F7FA":"#142D42"}}>{language==="sw"?"Mandhari":"Theme"}</Text><View style={{flexDirection:"row",gap:5}}>{(["dark","light","system"] as const).map(mode=><Pressable key={mode} onPress={()=>setThemeMode(mode)} style={{paddingHorizontal:9,minHeight:34,alignItems:"center",justifyContent:"center",borderRadius:9,borderWidth:1,borderColor:themeMode===mode?"#159A70":darkMode?"#405467":"#CBD5E1",backgroundColor:themeMode===mode?(darkMode?"#174A40":"#DDF7ED"):"transparent"}}><Text style={{fontSize:12,fontWeight:"800",color:themeMode===mode?"#159A70":darkMode?"#F4F7FA":"#334155"}}>{mode==="dark"?(language==="sw"?"Giza":"Dark"):mode==="light"?(language==="sw"?"Nuru":"Light"):(language==="sw"?"Mfumo":"System")}</Text></Pressable>)}</View></View>
      </View>
      <View style={[s.panel,{padding:0,overflow:"hidden",marginTop:12},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}>
       <Text style={[s.eyebrow,{paddingHorizontal:14,paddingTop:14}]}>{language==="sw"?"USALAMA":"SECURITY"}</Text>
       <SettingsRow darkMode={darkMode} title={language==="sw"?"Badilisha password":"Change password"} subtitle={language==="sw"?"Sasisha nenosiri la akaunti yako":"Update your account password"} onPress={()=>{setPasswordModalOpen(true);setAccountNotice("");}}/>
       <AppLockSettingsPanel darkMode={darkMode} language={language}/>
       {!isPlatformAdmin&&visibleScreens.includes("Stock")&&<View style={{minHeight:56,paddingHorizontal:13,flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}><View style={{flex:1}}><Text style={{fontSize:14,fontWeight:"800",color:darkMode?"#F4F7FA":"#142D42"}}>{language==="sw"?"Sauti ya tahadhari ya stock":"Stock alert sound"}</Text><Text style={{fontSize:13,color:darkMode?"#AFC0CF":"#64748B",marginTop:3}}>{language==="sw"?"Arifa ya sauti kwa stock ndogo":"Sound alert for low stock"}</Text></View><SettingsToggle enabled={stockAlertSoundEnabled} onToggle={toggleStockAlertSound} darkMode={darkMode}/></View>}
      </View>
      <View style={[s.panel,{padding:0,overflow:"hidden",marginTop:12},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}>
       <Text style={[s.eyebrow,{paddingHorizontal:14,paddingTop:14}]}>{language==="sw"?"ZANA":"TOOLS"}</Text>
       <SettingsRow darkMode={darkMode} title={language==="sw"?"Calculator":"Calculator"} subtitle={language==="sw"?"Hesabu za haraka bila kubadili mauzo au stock":"Quick calculations, separate from sales and stock"} onPress={()=>navigateTo("Calculator")}/>
      </View>
      <View style={[s.panel,{padding:0,overflow:"hidden",marginTop:12},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}>
       <Text style={[s.eyebrow,{paddingHorizontal:14,paddingTop:14}]}>{language==="sw"?"MSAADA":"HELP"}</Text>
       <SettingsRow darkMode={darkMode} title={language==="sw"?"Sera ya faragha":"Privacy policy"} subtitle={language==="sw"?"Jinsi taarifa zako zinavyolindwa":"How your information is protected"} onPress={()=>setPrivacyModalOpen(true)}/>
       <SettingsRow darkMode={darkMode} title={language==="sw"?"Wasiliana na msaada":"Contact support"} subtitle={language==="sw"?"Fungua ukurasa wa msaada wa GUNX":"Open GUNX support"} onPress={()=>void Linking.openURL("https://github.com/Dendenzopa/GUNX-SMART-BUSSINES/issues/new")}/>
      </View>
      <View style={{marginTop:20,marginBottom:4,paddingVertical:18,paddingHorizontal:14,borderRadius:18,borderWidth:1,borderColor:darkMode?"#315A63":"#B8DCCF",backgroundColor:darkMode?"#102D2C":"#EAF8F1",alignItems:"center"}}><Text style={{fontSize:21,fontWeight:"900",letterSpacing:1.1,lineHeight:28,textAlign:"center",color:darkMode?"#8BE2C1":"#087451"}}>YOUR BUSINESS.{"\n"}YOUR DATA.{"\n"}YOUR PRIVACY.</Text></View><Text style={{fontSize:13,color:darkMode?"#AFC0CF":"#64748B",textAlign:"center",marginTop:12}}>GUNX SMART BUSINESS • v0.1.0</Text>
      <Pressable onPress={()=>void signOut()} style={{minHeight:52,marginTop:18,marginBottom:10,borderRadius:13,borderWidth:1.5,borderColor:"#DC5555",alignItems:"center",justifyContent:"center",backgroundColor:"transparent"}}><Text style={{fontSize:14,fontWeight:"900",color:"#DC5555"}}>{language==="sw"?"Toka kwenye akaunti":"Log out"}</Text></Pressable>
      {!!accountNotice&&<Text style={[s.notice,{marginTop:12}]}>{accountNotice}</Text>}
      <Modal visible={passwordModalOpen} transparent animationType="fade" onRequestClose={()=>setPasswordModalOpen(false)}><View style={{flex:1,backgroundColor:"#0009",justifyContent:"center",padding:18}}><View style={{borderRadius:18,padding:18,backgroundColor:darkMode?"#102438":"#FFFFFF",borderWidth:1,borderColor:darkMode?"#29475D":"#DCE5EC"}}><Text style={{fontSize:18,fontWeight:"900",color:darkMode?"#F4F7FA":"#142D42"}}>{language==="sw"?"Badilisha password":"Change password"}</Text><TextInput value={accountPassword} onChangeText={setAccountPassword} secureTextEntry placeholder={language==="sw"?"Password mpya":"New password"} placeholderTextColor="#8194A5" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/><TextInput value={accountPasswordConfirm} onChangeText={setAccountPasswordConfirm} secureTextEntry placeholder={language==="sw"?"Rudia password mpya":"Confirm new password"} placeholderTextColor="#8194A5" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/>{!!accountNotice&&<Text style={[s.notice,{marginTop:10}]}>{accountNotice}</Text>}<Button label={accountBusy?(language==="sw"?"Inahifadhi...":"Saving..."):(language==="sw"?"Hifadhi password":"Save password")} disabled={accountBusy} onPress={()=>void updateAccountPassword()}/><Pressable onPress={()=>setPasswordModalOpen(false)} style={{minHeight:44,borderWidth:1,borderColor:darkMode?"#8FA6B8":"#64748B",borderRadius:12,alignItems:"center",justifyContent:"center",marginTop:9}}><Text style={{fontSize:13,fontWeight:"800",color:darkMode?"#F4F7FA":"#334155"}}>{language==="sw"?"Ghairi":"Cancel"}</Text></Pressable>{!!accountEmail&&<Pressable onPress={()=>void sendBossRecoveryEmail()} style={{minHeight:44,borderWidth:1,borderColor:darkMode?"#8FA6B8":"#64748B",borderRadius:12,alignItems:"center",justifyContent:"center",marginTop:9}}><Text style={{fontSize:12,fontWeight:"800",color:darkMode?"#F4F7FA":"#334155"}}>{language==="sw"?"Tuma link ya kurejesha password":"Send password reset link"}</Text></Pressable>}</View></View></Modal>
      <Modal visible={privacyModalOpen} transparent animationType="fade" onRequestClose={()=>setPrivacyModalOpen(false)}><View style={{flex:1,backgroundColor:"#0009",justifyContent:"center",padding:18}}><View style={{borderRadius:18,padding:18,backgroundColor:darkMode?"#102438":"#FFFFFF",borderWidth:1,borderColor:darkMode?"#29475D":"#DCE5EC"}}><Text style={{fontSize:20,fontWeight:"900",color:darkMode?"#F4F7FA":"#142D42"}}>{language==="sw"?"Sera ya Faragha":"Privacy Policy"}</Text><Text style={{fontSize:17,fontWeight:"900",letterSpacing:0.6,lineHeight:23,color:darkMode?"#8BE2C1":"#087451",marginTop:12}}>YOUR BUSINESS. YOUR DATA. YOUR PRIVACY.</Text><Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>{language==="sw"?"Biashara yako, data zako, faragha yako. Taarifa za akaunti na biashara hupatikana kwa watumiaji wenye ruhusa tu. Mmiliki hudhibiti ufikiaji wa wafanyakazi; sera za ruhusa na utenganishaji wa biashara hulinda taarifa za kila biashara. Super Admin haoni mauzo, faida, wateja au miamala ya biashara kwa matumizi ya kawaida; ufikiaji wa uchunguzi wa msaada unahitaji idhini na kumbukumbu ya ukaguzi. Kwa ombi au swali la faragha, wasiliana na msaada wa GUNX.":"Your Business, Your Data, Your Privacy. Account and business information is available only to authorized users. Owners control employee access, and business-level permissions keep each business data separate. Super Admin does not routinely view business sales, profits, customers or transactions; support-investigation access requires approval and an audit record. Contact GUNX support with privacy questions or requests."}</Text><Button label={language==="sw"?"Nimeelewa":"Close"} onPress={()=>setPrivacyModalOpen(false)}/></View></View></Modal>
     </>}{screen==="Calculator"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Calculator":"Calculator"}</Text><BusinessCalculator darkMode={darkMode} language={language}/></>}{screen==="Owner"&&isPlatformAdmin&&<PlatformOwnerDashboard darkMode={darkMode} onToggleTheme={toggleTheme}/>}
     {screen==="Staff"&&effectiveRole==="owner"&&<StaffManagement darkMode={darkMode}/>}
     {screen==="Subscription"&&effectiveRole==="owner"&&<SubscriptionManagement darkMode={darkMode}/>}
  </ScrollView></View>
  {!isDesktop&&<View style={[s.bottomNav,{backgroundColor:theme.surface,borderTopColor:theme.border}]}>{[["⌂","Home"],["▣","POS"],["▤","Stock"],["⚙","Settings"],["▦","Calculator"],["☰","More"]].filter(([icon,label])=>label==="More"||label==="Settings"||visibleScreens.includes(label as Screen)).map(([icon,label])=><Pressable key={label} onPress={()=>{if(label==="More")setShowMore(v=>!v);else navigateTo(label as Screen);}} style={s.bottomItem}><Text style={[s.bottomIcon,((label==="More"&&showMore)||screen===label)&&s.bottomActive]}>{icon}</Text><Text style={[s.bottomLabel,((label==="More"&&showMore)||screen===label)&&s.bottomActive]}>{label==="Settings"?(language==="sw"?"Mipangilio":"Settings"):label==="Calculator"?(language==="sw"?"Hesabu":"Calc"):label}</Text></Pressable>)}</View>}
  {effectiveRole==="owner"&&!isPlatformAdmin&&!!shopId&&<GunxAIChat shopId={shopId} darkMode={darkMode}/>}
 </SafeAreaView>;
}
const s=StyleSheet.create({
 desktopSidebar:{width:252,flexShrink:0,borderRightWidth:1},desktopBrand:{paddingHorizontal:20,paddingTop:22,paddingBottom:18,borderBottomWidth:1},desktopBrandName:{fontSize:25,fontWeight:"900",letterSpacing:2},desktopBrandCaption:{fontSize:10,fontWeight:"900",letterSpacing:2,marginTop:1},desktopBusinessName:{fontSize:13,fontWeight:"800",marginTop:18},desktopNavItem:{minHeight:48,marginHorizontal:12,marginVertical:3,paddingHorizontal:13,borderRadius:11,borderWidth:1,borderColor:"transparent",flexDirection:"row",alignItems:"center",gap:12},desktopNavIcon:{fontSize:19,width:22,textAlign:"center",fontWeight:"900"},desktopNavLabel:{fontSize:13,fontWeight:"800",flex:1},desktopNavIndicator:{width:5,height:22,borderRadius:4},desktopSidebarFooter:{borderTopWidth:1,padding:16},desktopFooterText:{fontSize:11,fontWeight:"700"},adminSafe:{flex:1,width:"100%",backgroundColor:"#FFFFFF"},adminScroll:{flex:1,width:"100%",backgroundColor:"#FFFFFF"},adminScrollContent:{flexGrow:1,width:"100%",backgroundColor:"#FFFFFF"}, safe:{flex:1,backgroundColor:"#081522"},profileHero:{padding:18,backgroundColor:"#102438",borderRadius:17,borderWidth:1,borderColor:"#1D3A50",marginBottom:12,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},profileCopy:{flex:1},rolePill:{alignSelf:"flex-start",overflow:"hidden",color:"#75E0B8",backgroundColor:"#173D36",paddingHorizontal:10,paddingVertical:5,borderRadius:20,fontSize:9,fontWeight:"900",marginTop:8},profileAvatar:{width:54,height:54,borderRadius:27,backgroundColor:"#174A40",borderWidth:2,borderColor:"#D7B56D",alignItems:"center",justifyContent:"center"},avatarLetter:{color:"#F2D99F",fontSize:22,fontWeight:"900"},actionGrid:{flexDirection:"row",flexWrap:"wrap",gap:10,marginTop:8},actionTile:{width:"47.8%",minHeight:112,backgroundColor:"#102438",borderWidth:1,borderColor:"#29475D",borderRadius:16,padding:13,justifyContent:"center"},actionIcon:{fontSize:34,color:"#D7B56D",fontWeight:"900",marginBottom:8},actionLabel:{color:"#F4F7FA",fontWeight:"800",fontSize:16},morePanel:{marginHorizontal:12,marginTop:8,padding:13,backgroundColor:"#102438",borderColor:"#31536A",borderWidth:1,borderRadius:16,flexDirection:"row",flexWrap:"wrap",gap:10},moreItem:{backgroundColor:"#173247",minWidth:"46%",flexGrow:1,paddingHorizontal:14,paddingVertical:14,borderRadius:12,borderWidth:1,borderColor:"#29475D"},moreText:{color:"#F4F7FA",fontSize:13,fontWeight:"800"},backHeader:{flex:1,flexDirection:"row",alignItems:"center",gap:12},backArrow:{fontSize:34,color:"#75E0B8",fontWeight:"700",lineHeight:38},backTitle:{fontSize:18,color:"#F4F7FA",fontWeight:"900"},bottomNav:{flexDirection:"row",justifyContent:"space-around",alignItems:"center",backgroundColor:"#0D2030",borderTopWidth:1,borderTopColor:"#24445A",paddingTop:9,paddingBottom:10,minHeight:66},bottomItem:{flex:1,minHeight:50,alignItems:"center",justifyContent:"center",gap:4},bottomIcon:{fontSize:27,color:"#C1CED8",fontWeight:"800"},bottomLabel:{fontSize:13,color:"#C1CED8",fontWeight:"800",letterSpacing:0.3},bottomActive:{color:"#75E0B8"},header:{paddingTop:8,paddingBottom:8,paddingHorizontal:14,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,minHeight:92},headerControls:{flexDirection:"row",alignItems:"center",gap:7,flexShrink:0},headerControl:{width:42,height:42,minWidth:42,minHeight:42,borderRadius:13,alignItems:"center",justifyContent:"center",backgroundColor:"#173247",borderWidth:1,borderColor:"#29475D"},headerControlLight:{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"},headerControlText:{color:"#75E0B8",fontSize:12,fontWeight:"900",letterSpacing:.4},headerThemeIcon:{color:"#F2D99F",fontSize:20,fontWeight:"900"},businessBrandPlaceholder:{width:"100%",minHeight:116,borderWidth:1.5,borderStyle:"dashed",borderColor:"#64748B",borderRadius:14,alignItems:"center",justifyContent:"center",backgroundColor:"#EAF0F5",padding:14},businessBrandAdd:{fontSize:13,color:"#0B1F4A",fontWeight:"900",letterSpacing:1},eyebrow:{color:"#43C99A",fontSize:12,fontWeight:"800",letterSpacing:1.5},brand:{color:"#F4F7FA",fontSize:19,fontWeight:"900"},gold:{color:"#D7B56D"},logoImage:{width:400,height:250,alignSelf:"center",marginBottom:5,backgroundColor:"transparent"},logoutButton:{flexShrink:0,marginLeft:8,backgroundColor:"#173D36",borderWidth:1,borderColor:"#43C99A",paddingHorizontal:13,paddingVertical:9,borderRadius:10},logoutText:{color:"#75E0B8",fontSize:12,fontWeight:"900"},headerText:{alignItems:"center"},dashboardGrid:{flexDirection:"row",flexWrap:"wrap",gap:9,paddingHorizontal:14,paddingTop:10,paddingBottom:6,maxWidth:900,width:"100%",alignSelf:"center"},dashboardTile:{width:"31.5%",minHeight:112,backgroundColor:"#102438",borderColor:"#29475D",borderWidth:1,borderRadius:16,padding:11,justifyContent:"center"},dashboardTileOn:{backgroundColor:"#153B36",borderColor:"#D7B56D",borderWidth:1.5},tileIcon:{color:"#D7B56D",fontSize:36,fontWeight:"900",marginBottom:7},tileIconOn:{color:"#75E0B8"},tileLabel:{color:"#F4F7FA",fontSize:15,fontWeight:"900"},tileLabelOn:{color:"#FFFFFF"},tileHint:{color:"#91A4B5",fontSize:13,marginTop:3},navItem:{paddingHorizontal:16,paddingVertical:11,alignItems:"center",backgroundColor:"#102438",borderRadius:11},field:{backgroundColor:"#0B1B2A",borderWidth:1,borderColor:"#29475D",borderRadius:12,color:"#F4F7FA",paddingHorizontal:14,paddingVertical:14,marginTop:10,fontSize:13},paymentNumber:{color:"#F2D99F",fontSize:25,fontWeight:"900",letterSpacing:1,marginTop:9,marginBottom:6},navOn:{backgroundColor:"#174A40",borderWidth:1,borderColor:"#43C99A"},navText:{color:"#C1CED8",fontSize:13,fontWeight:"800"},navTextOn:{color:"#75E0B8"},content:{padding:18,paddingBottom:44,maxWidth:GUNX_LAYOUT.contentMaxWidth,width:"100%",alignSelf:"center"},hero:{padding:20,backgroundColor:"#102438",borderRadius:17,borderWidth:1,borderColor:"#1D3A50",marginBottom:12},heroTitle:{color:"#FFF",fontSize:25,fontWeight:"900",marginTop:8},muted:{color:"#C1CED8",fontSize:14,lineHeight:21,marginTop:6},row:{flexDirection:"row",gap:10,marginBottom:10},flex:{flex:1},metric:{flex:1,minHeight:84,padding:14,backgroundColor:"#102438",borderRadius:17,borderWidth:1,borderColor:"#29475D",marginBottom:10,justifyContent:"center"},label:{color:"#C1CED8",fontSize:12,fontWeight:"900",letterSpacing:0.7},value:{color:"#F4F7FA",fontSize:21,fontWeight:"900",marginTop:8},heading:{color:"#FFF",fontSize:17,fontWeight:"800",marginTop:12,marginBottom:8},pageTitle:{color:"#FFF",fontSize:26,fontWeight:"900",letterSpacing:-0.4,marginBottom:4},button:{backgroundColor:"#16785C",padding:15,borderRadius:13,alignItems:"center",justifyContent:"center",marginTop:9,borderWidth:1,borderColor:"#258D6C"},quiet:{backgroundColor:"#173247",borderWidth:1,borderColor:"#2B4B61"},buttonText:{color:"#F5FFFA",fontSize:14,fontWeight:"800"},notice:{color:"#75E0B8",backgroundColor:"#102D2C",padding:12,borderRadius:10,fontSize:14,marginTop:14},foot:{color:"#B7C5D0",fontSize:13,lineHeight:20,marginTop:16},list:{flexDirection:"row",alignItems:"center",gap:11,padding:13,backgroundColor:"#102438",borderWidth:1,borderColor:"#29475D",borderRadius:16,marginTop:10},item:{color:"#F4F7FA",fontSize:15,fontWeight:"800"},stock:{color:"#75E0B8",fontWeight:"900",backgroundColor:"#173D36",padding:7,borderRadius:8,fontSize:13},panel:{backgroundColor:"#102438",borderWidth:1,borderColor:"#29475D",padding:16,borderRadius:18,marginTop:16},productThumb:{width:58,height:58,borderRadius:13,backgroundColor:"#173247",borderWidth:1,borderColor:"#29475D",alignItems:"center",justifyContent:"center",overflow:"hidden"},productPhoto:{width:"100%",height:"100%"},productPlaceholder:{color:"#D7B56D",fontSize:24,fontWeight:"900"},total:{color:"#F2D99F",fontSize:18,fontWeight:"900",marginTop:14},emptyState:{marginTop:14,padding:20,borderRadius:16,borderWidth:1,borderColor:"#29475D",backgroundColor:"#102438",alignItems:"center",justifyContent:"center",minHeight:150},emptyIcon:{fontSize:34,color:"#75E0B8",fontWeight:"900",marginBottom:8}
});


export default function App() { return <LanguageProvider><AuthGate><AppLockGate><Dashboard /></AppLockGate></AuthGate></LanguageProvider>; }