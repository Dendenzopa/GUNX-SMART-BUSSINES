import React, { useEffect, useMemo, useRef, useState } from "react";
import NetInfo from "@react-native-community/netinfo";
import { SafeAreaView, ScrollView, StatusBar, StyleSheet, View, Pressable as NativePressable, TextInput as NativeTextInput, Image, BackHandler } from "react-native";
import LocalizedPressable from "./src/components/LocalizedPressable";
const Pressable = LocalizedPressable;
import LocalizedTextInput from "./src/components/LocalizedTextInput";
const TextInput = LocalizedTextInput;
import LocalizedText from "./src/components/LocalizedText";
const Text = LocalizedText;
import * as ImagePicker from "expo-image-picker";
import { demoProducts, demoSales, demoExpenses } from "./src/data/demoData";
import type { RefundRecord } from "./src/domain/money";
import { countSales, formatTZS, netProfit, totalSales } from "./src/domain/money";
import { allocateDiscountedLineAmounts, calculateCumulativeLineRefund } from "./src/domain/refundAllocation";
import type { Product, Sale, Expense, DebtEntry } from "./src/domain/types";
import AuthGate, { useShopContext } from "./src/components/AuthGate";
import { supabase, supabaseConfigured } from "./src/lib/supabase";
import { submitCheckout, submitPharmacyCheckout } from "./src/services/checkout";
import { readPendingSales, writePendingSales, readCachedProducts, writeCachedProducts, readCachedBusinessSnapshot, writeCachedBusinessSnapshot, type PendingSale } from "./src/services/offlineSales";
import { exportBusinessReportPdf, exportBusinessReportCsv } from "./src/services/reportExports";
import StaffManagement from "./src/components/StaffManagement";
import SubscriptionManagement from "./src/components/SubscriptionManagement";
import ProductManagement from "./src/components/ProductManagement";
import PlatformOwnerDashboard from "./src/components/PlatformOwnerDashboard";
import OwnerBusinessDashboard from "./src/components/OwnerBusinessDashboard";
import BusinessBrandBlock from "./src/components/BusinessBrandBlock";
import GunxAIChat from "./src/components/GunxAIChat";
import { useInterfaceLanguage } from "./src/services/interfaceLanguage";
type Screen = "Home" | "POS" | "Stock" | "Debts" | "Expenses" | "Returns" | "Sync" | "Payments" | "Reports" | "Staff" | "Subscription" | "Settings" | "Owner";
type CartLine = { productId: string; quantity: number; unit?: string; unitMultiplier?: number };
function Button({label,onPress,quiet=false,large=false}:{label:string;onPress:()=>void;quiet?:boolean;large?:boolean}) { return <Pressable onPress={onPress} style={[s.button,quiet&&s.quiet]}><Text style={[s.buttonText,large&&{fontSize:14}]}>{label}</Text></Pressable>; }
function Metric({label,value,darkMode=true}:{label:string;value:string;darkMode?:boolean}) { return <View style={[s.metric,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.label,!darkMode&&{color:"#334155"}]}>{label}</Text><Text style={[s.value,!darkMode&&{color:"#142D42"}]}>{value}</Text></View>; }
function ReportKpi({label,value,darkMode}:{label:string;value:string;darkMode:boolean}) { const unavailable=value==="Haijapatikana"; return <View style={{width:"48%",minWidth:145,flexGrow:1,minHeight:112,padding:15,marginBottom:2,borderRadius:15,borderWidth:1,borderColor:unavailable?(darkMode?"#80612B":"#F0D59A"):(darkMode?"#29475D":"#D8E2EA"),backgroundColor:unavailable?(darkMode?"#332A1B":"#FFFBEB"):(darkMode?"#102438":"#FFFFFF"),justifyContent:"space-between"}}><Text style={{color:darkMode?"#C5D2DE":"#526477",fontSize:10,fontWeight:"900",letterSpacing:0.65,lineHeight:15}}>{label}</Text>{unavailable?<View style={{alignSelf:"flex-start",marginTop:12,paddingHorizontal:10,paddingVertical:6,borderRadius:8,backgroundColor:darkMode?"#57421F":"#FEF3C7"}}><Text style={{color:darkMode?"#FDE68A":"#92400E",fontSize:12,fontWeight:"900"}}>Haijapatikana</Text></View>:<Text style={{color:darkMode?"#F4F7FA":"#142D42",fontSize:18,fontWeight:"900",marginTop:13}} numberOfLines={2}>{value}</Text>}</View>; }
function localDateKey(date:Date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`; }
function makeIdempotencyKey() { return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, ch => { const r = Math.floor(Math.random()*16); return (ch==="x"?r:(r&3)|8).toString(16); }); }
function Dashboard() {
 const { shopId, isPlatformAdmin, shopRole, userId, signOut, darkMode, toggleTheme, businessMode } = useShopContext();
 const { language, setLanguage } = useInterfaceLanguage();
 const effectiveRole = shopRole ?? "owner";
 const allowedScreens: Record<"owner"|"manager"|"cashier"|"stockkeeper", Screen[]> = {
  owner: ["Home","POS","Stock","Debts","Expenses","Returns","Sync","Payments","Reports","Staff","Subscription"],
  manager: ["Home"],
  cashier: ["Home","POS","Debts","Sync"],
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
    if(assignmentError){setAvailableBranches([]);setActiveBranchId(null);setNotice("Ruhusa za matawi hazijathibitishwa: "+assignmentError.message);return;}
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
 const visibleScreens: Screen[] = isPlatformAdmin ? ["Owner","Settings"] : [...(effectiveRole==="manager" ? (managerPermissionsLoaded?managerScreens:["Home" as Screen]) : allowedScreens[effectiveRole]),"Settings"];
 const [screen,setScreen]=useState<Screen>("Home");
 const [showMore,setShowMore]=useState(false);
 const [accountEmail,setAccountEmail]=useState("");
 const [accountPhone,setAccountPhone]=useState("");
 const [accountPassword,setAccountPassword]=useState("");
 const [accountPasswordConfirm,setAccountPasswordConfirm]=useState("");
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
 useEffect(()=>{if(screen!=="Settings"||!supabase)return;let active=true;supabase.auth.getUser().then(({data,error})=>{if(!active)return;if(error){setAccountNotice("Imeshindikana kusoma taarifa za akaunti: "+error.message);return;}setAccountEmail(data.user?.email??"");setAccountPhone(data.user?.phone??"");});return()=>{active=false;};},[screen,userId]);
 async function updateAccountPassword(){if(!supabase)return;if(accountPassword.length<8){setAccountNotice("Password iwe na angalau herufi 8.");return;}if(accountPassword!==accountPasswordConfirm){setAccountNotice("Password mbili hazifanani.");return;}setAccountBusy(true);setAccountNotice("");const {error}=await supabase.auth.updateUser({password:accountPassword});setAccountBusy(false);if(error){setAccountNotice("Password haikubadilishwa: "+error.message);return;}setAccountPassword("");setAccountPasswordConfirm("");setAccountNotice("Password imebadilishwa kwa mafanikio.");}
 async function sendBossRecoveryEmail(){if(!supabase||!accountEmail){setAccountNotice("Akaunti hii haina email iliyounganishwa. Tumia njia ya kuingia ya simu au wasiliana na msaada.");return;}setAccountBusy(true);setAccountNotice("");const {error}=await supabase.auth.resetPasswordForEmail(accountEmail,{redirectTo:"https://gunx-smart-bussines.vercel.app"});setAccountBusy(false);setAccountNotice(error?"Link haikutumwa: "+error.message:"Ikiwa email hii imesajiliwa, link ya kurejesha password imetumwa. Angalia Inbox na Spam.");}
 async function removeStoredBrandAsset(url:string|null){if(!supabase||!url)return;const marker="/object/public/";const markerIndex=url.indexOf(marker);if(markerIndex<0)return;const remainder=url.slice(markerIndex+marker.length);const slashIndex=remainder.indexOf("/");if(slashIndex<1)return;const bucket=remainder.slice(0,slashIndex);const path=decodeURIComponent(remainder.slice(slashIndex+1));if(bucket==="shop-branding"||bucket==="business-assets"){await supabase.storage.from(bucket).remove([path]);}}
 async function changeBusinessLogo(type:"business_logo"|"owner_photo"="business_logo"){if(effectiveRole!=="owner"||isPlatformAdmin)return;setLogoNotice("");const permission=await ImagePicker.requestMediaLibraryPermissionsAsync();if(!permission.granted){setLogoNotice("Ruhusu GUNX kufikia picha ili kuchagua logo.");return;}const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:["images"],allowsEditing:true,aspect:[1,1],quality:0.85});if(result.canceled||!result.assets?.[0])return;const asset=result.assets[0];if(asset.fileSize&&asset.fileSize>5*1024*1024){setLogoNotice("Picha imezidi 5 MB. Chagua picha ndogo.");return;}setLogoBusy(true);try{let publicUrl=asset.uri;if(supabase&&shopId){const {data:userResult,error:userError}=await supabase.auth.getUser();if(userError||!userResult.user)throw new Error("Akaunti haijathibitishwa. Ingia tena.");const response=await fetch(asset.uri);const blob=await response.blob();const extension=(asset.mimeType?.split("/")[1]??"jpg").replace("jpeg","jpg");const uploadedPath=shopId+"/"+userResult.user.id+"/branding/"+type+"-"+Date.now()+"."+extension;const {error:uploadError}=await supabase.storage.from("shop-branding").upload(uploadedPath,blob,{contentType:asset.mimeType??"image/jpeg",cacheControl:"3600",upsert:false});if(uploadError)throw uploadError;publicUrl=supabase.storage.from("shop-branding").getPublicUrl(uploadedPath).data.publicUrl;const {error:updateError}=await supabase.from("shops").update({hero_media_type:type,hero_media_url:publicUrl}).eq("id",shopId);if(updateError){await supabase.storage.from("shop-branding").remove([uploadedPath]);throw updateError;}await removeStoredBrandAsset(businessBrand.logo);}setBusinessBrand(current=>({...current,logo:publicUrl,mediaType:type}));setConfirmRemoveLogo(false);setLogoNotice(supabase&&shopId?(type==="business_logo"?"Logo ya biashara imehifadhiwa.":"Picha ya mmiliki imehifadhiwa."):"Picha imewekwa kwenye Demo Mode; haitahifadhiwa baada ya kufunga app.");}catch(error){setLogoNotice("Logo haikuhifadhiwa: "+(error instanceof Error?error.message:"Jaribu tena."));}finally{setLogoBusy(false);}}
 async function removeBusinessLogo(){if(effectiveRole!=="owner"||isPlatformAdmin||!businessBrand.logo)return;setLogoBusy(true);setLogoNotice("");try{const previousLogo=businessBrand.logo;if(supabase&&shopId){const {error}=await supabase.from("shops").update({hero_media_type:null,hero_media_url:null}).eq("id",shopId);if(error)throw error;await removeStoredBrandAsset(previousLogo);}setBusinessBrand(current=>({...current,logo:null,mediaType:null}));setConfirmRemoveLogo(false);setLogoNotice("Logo imeondolewa kwenye biashara.");}catch(error){setLogoNotice("Logo haikuondolewa: "+(error instanceof Error?error.message:"Jaribu tena."));}finally{setLogoBusy(false);}}


 const [products,setProducts]=useState<Product[]>(supabaseConfigured ? [] : demoProducts);
 const [sales,setSales]=useState<Sale[]>(supabaseConfigured ? [] : demoSales);
 const [refundTotal,setRefundTotal]=useState(0);
 const [refunds,setRefunds]=useState<RefundRecord[]>([]);
 const [refundsLoaded,setRefundsLoaded]=useState(!supabaseConfigured);
 const [reportRange,setReportRange]=useState<"today"|"7d"|"30d"|"year"|"all">("30d");
 const [expenses,setExpenses]=useState<Expense[]>(supabaseConfigured ? [] : demoExpenses);
 const [debts,setDebts]=useState<DebtEntry[]>(supabaseConfigured ? [] : [{id:"d1",customerId:"c1",customerName:"Asha M.",saleId:"s-debt-1",originalAmount:12000,amountPaid:2000,balance:10000,createdAt:new Date().toISOString()}]);
 const [expenseName,setExpenseName]=useState("");
 const [expenseAmount,setExpenseAmount]=useState("");
 const [expensePaymentMethod,setExpensePaymentMethod]=useState<"cash"|"mobile_money"|"bank">("cash");
 const [debtorName,setDebtorName]=useState("");
 const [debtAmount,setDebtAmount]=useState("");
 const [repaymentAmount,setRepaymentAmount]=useState("");
 const [stockInAmount,setStockInAmount]=useState("1");
 const [pendingStockReceipts,setPendingStockReceipts]=useState<Record<string,{key:string;quantity:number;branchId:string}>>({});
 const [openingCash,setOpeningCash]=useState("0");
 const [countedCash,setCountedCash]=useState("");
 const [dailyCloseSummary,setDailyCloseSummary]=useState<any>(null);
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
  setProducts([]);
  setSales([]);
  setExpenses([]);
  setDebts([]);
  setRefundTotal(0);
  setRefunds([]);
  setRefundsLoaded(false);
  setPendingOutbox([]);
  setHasShopProductCache(false);
 },[shopId,userId,isPlatformAdmin]);
 const syncingOutboxRef=useRef(false);
 const cartTotal=useMemo(()=>cart.reduce((sum,line)=>sum+(products.find(p=>p.id===line.productId)?.sellingPrice||0)*line.quantity*(line.unitMultiplier??1),0),[cart,products]);
 const lowStock=products.filter(p=>p.stockQuantity<=p.reorderLevel).length;
 const outstandingDebt=debts.reduce((sum,d)=>sum+d.balance,0);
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
      lines:(confirmedSale.sale_items??[]).map((line:any)=>({id:line.id,productId:line.product_id??"",productName:line.product_name_snapshot,quantity:Number(line.quantity),unitPrice:Number(line.unit_price),unitCost:Number(line.unit_cost_snapshot),lineTotal:Number(line.line_total)})),
      subtotal:Number(confirmedSale.subtotal),discount:Number(confirmedSale.discount),total:Number(confirmedSale.total),amountPaid:Number(confirmedSale.amount_paid),balance:Math.max(0,Number(confirmedSale.total)-Number(confirmedSale.amount_paid)),paymentMethod:confirmedSale.payments?.[0]?.method??"cash",status:"completed"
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
    if (productsResult.error||stockResult.error) setNotice("Imeshindikana kupakia stock ya tawi: "+(productsResult.error?.message??stockResult.error?.message));
    else { const stockMap=new Map((stockResult.data??[]).map((row:any)=>[row.product_id,row]));const mapped=(productsResult.data ?? []).map((p:any) => {const stock:any=stockMap.get(p.id);return {id:p.id,name:p.name,sku:p.sku ?? "",imageUrl:p.image_url??null,unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(stock?.quantity??0),reorderLevel:Number(stock?.reorder_level??p.reorder_level),active:p.active};});setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"",activeBranchId); }
    setCloudLoading(false);
   });
  Promise.all([
   supabase.rpc("get_branch_sales",{p_shop_id:shopId,p_branch_id:activeBranchId}),
   supabase.from("expenses").select("id,description,category,amount,expense_date,created_at").eq("shop_id",shopId).eq("branch_id",activeBranchId).order("created_at",{ascending:false}),
   supabase.from("debts").select("id,customer_id,description,original_amount,balance,created_at,customers(name)").eq("shop_id",shopId).eq("branch_id",activeBranchId).order("created_at",{ascending:false}),
   supabase.from("sale_refunds").select("sale_id,refund_total,created_at,sale_refund_items(sale_item_id,quantity),sales!inner(branch_id)").eq("shop_id",shopId).eq("sales.branch_id",activeBranchId)
  ]).then(async([salesResult,expensesResult,debtsResult,refundsResult]) => {
   if(!active) return;
   const mappedSales:Sale[]|null=!salesResult.error&&salesResult.data?salesResult.data.map((r:any):Sale=>({id:r.id,receiptNumber:r.receipt_number,createdAt:r.created_at,lines:(r.sale_items??[]).map((x:any)=>({id:x.id,productId:x.product_id??"",productName:x.product_name_snapshot,quantity:Number(x.quantity),unitPrice:Number(x.unit_price),unitCost:x.unit_cost_snapshot==null?Number.NaN:Number(x.unit_cost_snapshot),lineTotal:Number(x.line_total)})),subtotal:Number(r.subtotal),discount:Number(r.discount),total:Number(r.total),amountPaid:Number(r.amount_paid),balance:Math.max(0,Number(r.total)-Number(r.amount_paid)),paymentMethod:r.payments?.[0]?.method??"cash",status:r.status==="refunded"?"refunded":r.status==="partially_paid"?"partially_paid":r.status==="voided"?"voided":"completed"})):null;
   const mappedExpenses=!expensesResult.error&&expensesResult.data?expensesResult.data.map((e:any)=>({id:e.id,description:e.description,category:e.category,amount:Number(e.amount),expenseDate:e.expense_date,createdAt:e.created_at})):null;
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
  if(isPlatformAdmin||!supabaseConfigured||!supabase||!shopId||!activeBranchId||(effectiveRole!=="cashier"&&effectiveRole!=="stockkeeper"))return;
  let active=true;
  Promise.all([supabase.rpc("get_shop_products",{p_shop_id:shopId}),supabase.rpc("get_branch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId})]).then(([productsResult,stockResult])=>{
   if(!active)return;
   if(productsResult.error||stockResult.error){setNotice("Bidhaa/stock ya tawi haijapakiwa: "+(productsResult.error?.message??stockResult.error?.message));return;}
   const stockMap=new Map((stockResult.data??[]).map((row:any)=>[row.product_id,row]));
   const mapped=(productsResult.data??[]).map((p:any)=>{const stock:any=stockMap.get(p.id);return {id:p.id,name:p.name,sku:p.sku??"",imageUrl:p.image_url??null,unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(stock?.quantity??0),reorderLevel:Number(stock?.reorder_level??p.reorder_level),active:p.active};});
   setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,"",activeBranchId);
  });
  return()=>{active=false;};
 },[shopId,userId,effectiveRole,isPlatformAdmin,activeBranchId]);

  async function refreshProductsFromCloud() {
   if(!supabase||!shopId||!activeBranchId)return;
   const [{data,error},{data:branchRows,error:branchError}]=await Promise.all([supabase.rpc("get_shop_products",{p_shop_id:shopId}),supabase.rpc("get_branch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId})]);
   if(!error&&!branchError&&data){const stockMap=new Map((branchRows??[]).map((row:any)=>[row.product_id,row]));const mapped=data.map((p:any)=>{const stock:any=stockMap.get(p.id);return {id:p.id,name:p.name,sku:p.sku??"",imageUrl:p.image_url??null,unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(stock?.quantity??0),reorderLevel:Number(stock?.reorder_level??p.reorder_level),active:p.active};});setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"",activeBranchId);}
  }
 function add(p:Product,unit?:string,unitMultiplier=1) { if(pendingCheckoutKey){setNotice("Malizia au thibitisha mauzo yaliyosubiri kabla ya kubadilisha cart.");return;} setCart(current=>{const existing=current.find(x=>x.productId===p.id&&(x.unit??"")===(unit??""));const q=(existing?.quantity||0)+1;const totalForProduct=current.filter(x=>x.productId===p.id).reduce((sum,x)=>sum+x.quantity*(x.unitMultiplier??1),0)+unitMultiplier;if(totalForProduct>p.stockQuantity){setNotice("Stock limit reached for "+p.name);return current;}return existing?current.map(x=>x.productId===p.id&&(x.unit??"")===(unit??"")?{...x,quantity:q,unitMultiplier}:x):[...current,{productId:p.id,quantity:1,unit,unitMultiplier}];});setNotice(p.name+" added to cart."); }
 async function loadBranchDailySummary(){
  if(!supabase||!shopId||!activeBranchId){setDailyCloseSummary(null);return;}
  const [summary,history]=await Promise.all([
   supabase.rpc("get_branch_daily_summary",{p_shop_id:shopId,p_branch_id:activeBranchId,p_business_date:null}),
   supabase.from("branch_daily_closings").select("business_date,gross_sales,refund_total,net_sales,expected_cash,counted_cash,cash_difference,sale_count").eq("shop_id",shopId).eq("branch_id",activeBranchId).order("business_date",{ascending:false}).limit(14)
  ]);
  if(summary.error){setDailyCloseSummary(null);setNotice("Muhtasari wa tawi haujapakiwa: "+summary.error.message);return;}
  setDailyCloseSummary(summary.data);if(!history.error)setBranchCloseHistory(history.data??[]);
 }
 useEffect(()=>{if(screen==="Reports"&&supabaseConfigured&&supabase&&shopId&&activeBranchId)void loadBranchDailySummary();},[screen,shopId,activeBranchId]);
 useEffect(()=>{setDailyCloseKey(null);setDailyCloseSummary(null);setBranchCloseHistory([]);},[activeBranchId]);
 async function closeBranchDay(){
  if(!supabase||!shopId||!activeBranchId){setNotice("Chagua tawi kabla ya kufunga siku.");return;}
  const opening=Number(openingCash),counted=Number(countedCash);
  if(!Number.isFinite(opening)||opening<0||!Number.isFinite(counted)||counted<0){setNotice("Weka opening cash na counted cash sahihi.");return;}
  if(dailyCloseSummary?.is_closed){setNotice("Tawi hili tayari limefungwa kwa leo.");return;}
  const key=dailyCloseKey??makeIdempotencyKey();if(!dailyCloseKey)setDailyCloseKey(key);
  setDailyCloseBusy(true);
  const {data,error}=await supabase.rpc("close_branch_day",{p_shop_id:shopId,p_branch_id:activeBranchId,p_opening_cash:opening,p_counted_cash:counted,p_idempotency_key:key});
  setDailyCloseBusy(false);
  if(error){setNotice("Daily close haijakamilika: "+error.message);return;}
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
  if(error){setNotice("Batch adjustment haijakamilika: "+error.message);return;}
  setPharmacyAdjustmentKey(null);setSelectedPharmacyBatchId(null);setPharmacyAdjustmentReason("");setPharmacyAdjustment("-1");
  setNotice("Batch adjustment imehifadhiwa na kuingia kwenye audit ledger. Rejea: "+String(data).slice(0,8));
  await Promise.all([loadPharmacyData(),refreshProductsFromCloud()]);
 }
 async function savePharmacyProductDetails(){
  if(cart.length>0){setNotice("Maliza au futa cart kabla ya kubadilisha unit conversion ya dawa.");return;}
  if(!supabase||!shopId||!pharmacyProductId){setNotice("Chagua dawa kabla ya kuhifadhi taarifa zake.");return;}
  const units=Number(pharmacyUnitsPerPack);if(!pharmacyGenericName.trim()||!pharmacyDosageForm.trim()||!pharmacyBaseUnit.trim()||!Number.isFinite(units)||units<=0){setNotice("Jaza generic name, dosage form, base unit na conversion sahihi.");return;}  const {data,error}=await supabase.rpc("upsert_pharmacy_product_details",{p_shop_id:shopId,p_product_id:pharmacyProductId,p_generic_name:pharmacyGenericName,p_brand_name:pharmacyBrandName||null,p_strength:pharmacyStrength||null,p_dosage_form:pharmacyDosageForm,p_base_unit:pharmacyBaseUnit,p_pack_unit:pharmacyPackUnit||null,p_units_per_pack:units,p_requires_prescription:pharmacyRequiresPrescription,p_notes:null});
  if(error){setNotice("Taarifa za dawa hazijahifadhiwa: "+error.message);return;}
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
  if(error){setNotice("Batch haijahifadhiwa: "+error.message);return;}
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
  }catch(error){setNotice("Imeshindikana kutoa ripoti: "+(error instanceof Error?error.message:"Hitilafu isiyojulikana"));}
 }
 async function receiveStock(productId:string) {
  if(businessMode==="pharmacy"){setNotice("Pharmacy Mode: pokea dawa kupitia batch receiving yenye batch number na expiry date.");return;}
  const quantity=Number(stockInAmount);
  if(!Number.isFinite(quantity)||quantity<=0){setNotice("Weka kiasi cha stock kinachoingia.");return;}
  if(supabaseConfigured&&isConnected===false){setNotice("Stock-in haiwezi kuthibitishwa bila mtandao. Hakuna mabadiliko yaliyofanywa.");return;}
  if(supabaseConfigured){
   if(!supabase||!shopId){setNotice("Hakuna duka lililounganishwa.");return;}
   if(!activeBranchId){setNotice("Chagua tawi kabla ya kupokea stock.");return;}
   const pending=pendingStockReceipts[productId];
   if(pending&&(pending.quantity!==quantity||pending.branchId!==activeBranchId)){setNotice("Ombi la awali linaweza kuwa limepokelewa. Rudia kwenye tawi na kiasi kilekile kabla ya kuanza ombi jingine.");return;}
   const key=pending?.key??makeIdempotencyKey();
   if(!pending)setPendingStockReceipts(v=>({...v,[productId]:{key,quantity,branchId:activeBranchId}}));
   setCloudLoading(true);
   try{
    const {data,error}=await supabase.rpc("receive_branch_stock",{p_shop_id:shopId,p_branch_id:activeBranchId,p_items:[{product_id:productId,quantity}],p_idempotency_key:key,p_note:"Stock received from app"});
    setCloudLoading(false);
    if(error){setNotice("Stock haijaongezwa: "+error.message+" Jaribu tena kwa kiasi kilekile.");return;}
    setPendingStockReceipts(v=>{const n={...v};delete n[productId];return n;});
    setProducts(v=>v.map(p=>p.id===productId?{...p,stockQuantity:p.stockQuantity+quantity}:p));
    setNotice("Stock imepokelewa kwenye tawi hili. Rejea: "+String(data).slice(0,8));return;
   }catch(error){setCloudLoading(false);setNotice("Majibu ya stock-in hayajathibitishwa. Jaribu tena kwa kiasi kilekile ili kuzuia kurudia stock.");return;}
  }
  setProducts(v=>v.map(p=>p.id===productId?{...p,stockQuantity:p.stockQuantity+quantity}:p));
  setNotice("Stock imeongezwa kwenye demo.");
 }
 async function addExpense() {
  const amount=Number(expenseAmount);
  if(!expenseName.trim()||!Number.isFinite(amount)||amount<=0){setNotice("Weka jina la gharama na kiasi sahihi.");return;}
  if(supabaseConfigured&&isConnected===false){setNotice("Gharama haijahifadhiwa. Unganisha mtandao ili iandikwe kwenye database.");return;}
  if(supabaseConfigured){
   if(!supabase||!shopId){setNotice("Hakuna duka lililounganishwa.");return;}
   setCloudLoading(true);
   if(!activeBranchId){setNotice("Chagua tawi kabla ya kurekodi gharama.");setCloudLoading(false);return;}
   const {data,error}=await supabase.rpc("create_branch_expense",{p_shop_id:shopId,p_branch_id:activeBranchId,p_description:expenseName.trim(),p_category:"General",p_amount:amount,p_payment_method:expensePaymentMethod,p_note:null,p_expense_date:null});
   setCloudLoading(false);
   if(error){setNotice("Gharama haijahifadhiwa: "+error.message);return;}
   const {data:row,error:loadError}=await supabase.from("expenses").select("id,description,category,amount,expense_date,created_at").eq("id",data).maybeSingle();
   if(loadError||!row){setNotice("Gharama imehifadhiwa lakini haikuweza kupakiwa kwenye orodha.");return;}
   setExpenses(v=>[{id:row.id,description:row.description,category:row.category,amount:Number(row.amount),expenseDate:row.expense_date,createdAt:row.created_at},...v]);
   setExpenseName("");setExpenseAmount("");setNotice("Gharama imehifadhiwa kwenye database.");return;
  }
  const createdAt=new Date().toISOString();setExpenses(v=>[{id:"local-exp-"+Date.now(),description:expenseName.trim(),category:"General",amount,expenseDate:localDateKey(new Date()),createdAt},...v]);
  setExpenseName("");setExpenseAmount("");setNotice("Gharama imeongezwa kwenye demo.");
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
  const debt=debts.find(d=>d.id===id);
  if(!debt||amount>debt.balance){setNotice("Marejesho hayawezi kuzidi deni lililobaki.");return;}
  if(supabaseConfigured&&isConnected===false){setNotice("Marejesho hayajahifadhiwa. Unganisha mtandao kabla ya kurekodi malipo ya deni.");return;}
  if(supabaseConfigured){
   if(!supabase){setNotice("Database haijaunganishwa.");return;}
   setCloudLoading(true);
   const {data,error}=await supabase.rpc("record_branch_debt_payment",{p_debt_id:id,p_amount:amount,p_method:"cash",p_note:null});
   setCloudLoading(false);
   if(error){setNotice("Marejesho hayajahifadhiwa: "+error.message);return;}
   setDebts(v=>v.map(d=>d.id===id?{...d,amountPaid:d.originalAmount-Number(data),balance:Number(data)}:d));
   setRepaymentAmount("");setNotice("Marejesho yamehifadhiwa kwenye database. Salio: "+formatTZS(Number(data)));return;
  }
  setDebts(v=>v.map(d=>d.id===id?{...d,amountPaid:d.amountPaid+amount,balance:d.balance-amount}:d));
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
 async function checkout() {

  if(!cart.length){setNotice("Add a product before checkout.");return;}
  if (supabaseConfigured) {
   if(isConnected===false){try{await queueOfflineCheckout(pendingCheckoutKey??makeIdempotencyKey());}catch(e){setNotice("Haikuweza kuhifadhi mauzo offline: "+(e instanceof Error?e.message:"hitilafu"));}return;}
   if (!shopId || !supabase) { setNotice("Akaunti haijaunganishwa na duka. Ingia tena au unda duka."); return; }
    if(!activeBranchId){setNotice("Akaunti hii haina tawi lililothibitishwa. Muombe Boss akupangie tawi.");return;}
   const key=pendingCheckoutKey ?? makeIdempotencyKey();
   if(!pendingCheckoutKey) setPendingCheckoutKey(key);
   setCloudLoading(true);setNotice("Inatuma mauzo salama kwenye database...");
   try {
     const submit=businessMode==="pharmacy"?submitPharmacyCheckout:submitCheckout;
     const result=await submit({shopId,branchId:activeBranchId,idempotencyKey:key,items:cart.map(x=>({product_id:x.productId,quantity:x.quantity,unit:x.unit})),paymentMethod:"cash"});
    setCart([]);setPendingCheckoutKey(null);
    await refreshProductsFromCloud();
    if(businessMode==="pharmacy")await loadPharmacyData();
    setNotice("Mauzo yamehifadhiwa: "+result.receiptNumber+" · "+formatTZS(result.total));
    resetToHome();
   } catch(e) { const network=await NetInfo.fetch();if(!network.isConnected){if(businessMode==="pharmacy"){setNotice("Mtandao umekatika. Pharmacy sale haijawekwa offline; tumia Retry ukiwa online kwa idempotency key ileile.");}else{try{await queueOfflineCheckout(key);}catch(queueError){setNotice("Mtandao umekatika na mauzo hayajahifadhiwa offline: "+(queueError instanceof Error?queueError.message:"hitilafu"));}}}else{setPendingCheckoutKey(null);setNotice("Mauzo hayajakamilika: "+(e instanceof Error?e.message:"Hitilafu isiyojulikana")+". Unaweza kurekebisha cart na kujaribu tena.");} }
   finally { setCloudLoading(false); }
   return;
  }
  if(!cart.length){setNotice("Add a product before checkout.");return;}
  const lines=cart.map(x=>{const p=products.find(y=>y.id===x.productId)!;const multiplier=x.unitMultiplier??1;return {productId:p.id,productName:p.name,quantity:x.quantity*multiplier,unitPrice:p.sellingPrice,unitCost:p.costPrice,lineTotal:p.sellingPrice*x.quantity*multiplier};});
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
 return <SafeAreaView style={[s.safe,ownerHome&&{backgroundColor:"#FFFFFF"},darkMode&&{backgroundColor:"#081522"}]}><StatusBar barStyle={darkMode?"light-content":"dark-content"} backgroundColor={darkMode?"#081522":"#FFFFFF"}/>
  <View style={[s.header,ownerHome&&{backgroundColor:"#FFFFFF",paddingTop:6,paddingBottom:6,minHeight:44,justifyContent:"flex-end"},darkMode&&{backgroundColor:"#081522"}]}>{!ownerHome&&<BusinessBrandBlock name={businessBrand.name} logoUrl={businessBrand.logo} darkMode={darkMode}/>}<Pressable accessibilityRole="button" accessibilityLabel="Toka kwenye akaunti" onPress={()=>void signOut()} style={s.logoutButton}><Text style={s.logoutText}>Toka</Text></Pressable></View>
{showMore&&<View style={[s.morePanel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}>{[...new Set<Screen>([...visibleScreens,"Settings"])].filter(x=>!["Home","POS","Stock"].includes(x)).map(x=><Pressable key={x} onPress={()=>navigateTo(x)} style={[s.moreItem,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.moreText,!darkMode&&{color:"#142D42"}]}>{({Debts:"Madeni",Expenses:"Gharama",Returns:"Marejesho",Sync:"Offline Sync",Payments:"Malipo",Reports:"Ripoti",Staff:"Wafanyakazi",Subscription:"Subscription",Settings:"Mipangilio",Owner:"Super Admin"} as Partial<Record<Screen,string>>)[x]??x}</Text></Pressable>)}</View>}
  <ScrollView contentContainerStyle={[s.content,darkMode&&{backgroundColor:"#081522"}]}>
    {screen==="Home"&&effectiveRole==="owner"&&<OwnerBusinessDashboard darkMode={darkMode} shopId={shopId} sales={sales} products={products} expenses={expenses} debts={debts} refunds={refunds} refundsLoaded={refundsLoaded} pendingSales={pendingOutbox} notice={notice} online={isConnected} onNavigate={navigateTo}/>}
    {screen==="Home"&&effectiveRole!=="owner"&&<> 
     <View style={[s.profileHero,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.profileCopy}><Text style={s.eyebrow}>WELCOME BACK</Text><Text style={[s.heroTitle,!darkMode&&{color:"#142D42"}]}>{effectiveRole==="manager"?"Business Manager":effectiveRole==="cashier"?"Cashier":"Stockkeeper"}</Text><Text style={s.rolePill}>{effectiveRole.toUpperCase()}</Text></View><View style={s.profileAvatar}><Text style={s.avatarLetter}>{effectiveRole==="manager"?"M":effectiveRole==="cashier"?"C":"S"}</Text></View></View>
     {effectiveRole==="manager"&&<><View style={s.row}><Metric darkMode={darkMode} label="NET SALES" value={refundsLoaded?formatTZS(totalSales(sales,refundTotal)):"Inapakia"}/><Metric darkMode={darkMode} label="EST. NET PROFIT*" value={refundsLoaded?(managerProfit===null?"Haijapatikana":formatTZS(managerProfit)):"Inapakia"}/></View><View style={s.row}><Metric darkMode={darkMode} label="LOW STOCK" value={lowStock+" items"}/><Metric darkMode={darkMode} label="SALES COUNT" value={String(countSales(sales))}/></View><View style={s.row}><Metric darkMode={darkMode} label="MADENI YALIYOBAKI" value={formatTZS(outstandingDebt)}/><Metric darkMode={darkMode} label="GHARAMA" value={formatTZS(expenses.reduce((a,x)=>a+x.amount,0))}/></View></>}
     {effectiveRole==="cashier"&&<><View style={s.row}><Metric darkMode={darkMode} label="MAUZO YAKO" value={formatTZS(totalSales(sales.filter(sale=>sale.status!=="refunded")))}/><Metric darkMode={darkMode} label="IDADI YA RISITI" value={String(countSales(sales.filter(sale=>sale.status!=="refunded")))}/></View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Takwimu hizi zinahusu mauzo yaliyohusishwa na akaunti yako pekee.</Text></>}
     {effectiveRole==="stockkeeper"&&<><View style={s.row}><Metric darkMode={darkMode} label="BIDHAA ZINAZOFUATILIWA" value={String(products.filter(p=>p.active).length)}/><Metric darkMode={darkMode} label="LOW STOCK" value={lowStock+" items"}/></View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Una ruhusa ya kuona bidhaa na kupokea stock; taarifa za fedha hazionyeshwi.</Text></>}
     <Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Management Tools</Text><View style={s.actionGrid}>{(effectiveRole==="cashier"?[["＋","New Sale","POS"],["▤","My Debts","Debts"],["⇄","Sync Status","Sync"]]:effectiveRole==="stockkeeper"?[["▤","Stock Check","Stock"],["⇄","Sync Status","Sync"]]:[["▣","Sales & POS","POS"],["▤","Stock Inventory","Stock"],["♙","Employees","Staff"],["▥","Business Reports","Reports"]]).filter(item=>visibleScreens.includes(item[2] as Screen)).map(([icon,label,target])=><Pressable key={target} onPress={()=>navigateTo(target as Screen)} style={[s.actionTile,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.actionIcon}>{icon}</Text><Text style={[s.actionLabel,!darkMode&&{color:"#142D42"}]}>{label}</Text></Pressable>)}</View>
     <Text style={s.notice}>{isConnected===false?"OFFLINE · ":isConnected===true?"ONLINE · ":""}{pendingOutbox.length>0?pendingOutbox.length+" mauzo yanasubiri kusawazishwa. ":""}{notice}</Text>
    </>}
   {screen==="POS"&&<>
    <View style={{backgroundColor:"#0A1622",borderRadius:22,padding:18,marginBottom:14,borderWidth:1,borderColor:"#20384B"}}>
     <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginBottom:15}}>
      <View style={{flex:1}}><Text style={{color:"#F1F5F9",fontSize:26,fontWeight:"900",marginTop:5}}>Muhtasari wa Mauzo</Text><Text style={{color:"#D5E0E8",fontSize:15,fontWeight:"700",marginTop:5}}>Leo · {availableBranches.find(b=>b.id===activeBranchId)?.name??"Chagua tawi"}</Text></View>
      <View style={{backgroundColor:"#173D36",paddingHorizontal:12,paddingVertical:9,borderRadius:12}}><Text style={{color:"#75E0B8",fontSize:13,fontWeight:"900"}}>{isConnected===false?"MTANDAO UMEKATIKA":"MTANDAO UPO"}</Text></View>
     </View>
     <Text style={{color:"#D5E0E8",fontSize:14,fontWeight:"900",letterSpacing:0.5}}>MAUZO YA LEO</Text>
     <Text style={{color:"#F2C879",fontSize:35,fontWeight:"900",marginTop:6}}>{formatTZS(totalSales(posTodaySales))}</Text>
     
    </View>
    <View style={{flexDirection:"row",flexWrap:"wrap",gap:9,marginBottom:13}}>
     <View style={{width:"48.5%",backgroundColor:"#112233",borderColor:"#29475D",borderWidth:1,borderRadius:16,padding:13}}><Text style={{color:"#D5E0E8",fontSize:13,fontWeight:"900"}}>IDADI YA MAUZO</Text><Text style={{color:"#F1F5F9",fontSize:22,fontWeight:"900",marginTop:7}}>{countSales(posTodaySales)}</Text></View>
     <View style={{width:"48.5%",backgroundColor:"#112233",borderColor:"#29475D",borderWidth:1,borderRadius:16,padding:13}}><Text style={{color:"#AFC0CE",fontSize:13,fontWeight:"900"}}>STOCK NDOGO</Text><Text style={{color:"#F2C879",fontSize:22,fontWeight:"900",marginTop:7}}>{lowStock}</Text></View>
     <View style={{width:"48.5%",backgroundColor:"#112233",borderColor:"#29475D",borderWidth:1,borderRadius:16,padding:13}}><Text style={{color:"#AFC0CE",fontSize:13,fontWeight:"900"}}>MADENI YALIYOBAKI</Text><Text style={{color:"#F1F5F9",fontSize:18,fontWeight:"900",marginTop:7}}>{formatTZS(outstandingDebt)}</Text></View>
     {effectiveRole==="owner"&&<View style={{width:"48.5%",backgroundColor:"#112233",borderColor:"#29475D",borderWidth:1,borderRadius:16,padding:13}}><Text style={{color:"#AFC0CE",fontSize:13,fontWeight:"900"}}>FAIDA ILIYOKADIRIWA</Text><Text style={{color:"#75E0B8",fontSize:18,fontWeight:"900",marginTop:7}}>{managerProfit===null?"—":formatTZS(managerProfit)}</Text></View>}
    </View>
    <View style={{backgroundColor:"#112233",borderColor:"#29475D",borderWidth:1,borderRadius:17,padding:15,marginBottom:13}}>
     <Text style={{color:"#F1F5F9",fontSize:17,fontWeight:"900",marginBottom:14}}>Mwenendo wa Mauzo · Siku 7</Text>
     {posWeek.map((day,index)=><View key={day.label+index} style={{flexDirection:"row",alignItems:"center",gap:9,marginBottom:9}}><Text style={{color:"#AFC0CE",width:42,fontSize:13,fontWeight:"800"}}>{day.label}</Text><View style={{flex:1,height:9,backgroundColor:"#20384B",borderRadius:8,overflow:"hidden"}}><View style={{width:((day.amount/posWeekMax*100)+"%") as any,height:9,backgroundColor:"#1E9E6A",borderRadius:8}}/></View><Text style={{color:"#F2C879",fontSize:13,width:96,textAlign:"right",fontWeight:"700"}}>{formatTZS(day.amount)}</Text></View>)}
    </View>
    <View style={{flexDirection:"row",flexWrap:"wrap",gap:8,marginBottom:13}}>
     <Pressable onPress={()=>setNotice("Chagua bidhaa hapa chini ili kuanza kuuza.")} style={{backgroundColor:"#1E9E6A",paddingVertical:13,paddingHorizontal:16,borderRadius:12}}><Text style={{color:"#FFFFFF",fontWeight:"900",fontSize:14}}>ANZA KUUZA</Text></Pressable>
     {visibleScreens.includes("Stock")&&<Pressable onPress={()=>navigateTo("Stock")} style={{backgroundColor:"#112233",paddingVertical:13,paddingHorizontal:14,borderRadius:12,borderWidth:1,borderColor:"#29475D"}}><Text style={{color:"#F1F5F9",fontWeight:"800",fontSize:14}}>Ongeza Bidhaa</Text></Pressable>}
     {visibleScreens.includes("Expenses")&&<Pressable onPress={()=>navigateTo("Expenses")} style={{backgroundColor:"#112233",paddingVertical:13,paddingHorizontal:14,borderRadius:12,borderWidth:1,borderColor:"#29475D"}}><Text style={{color:"#F1F5F9",fontWeight:"800",fontSize:14}}>Gharama</Text></Pressable>}
     {visibleScreens.includes("Reports")&&<Pressable onPress={()=>navigateTo("Reports")} style={{backgroundColor:"#112233",paddingVertical:13,paddingHorizontal:14,borderRadius:12,borderWidth:1,borderColor:"#29475D"}}><Text style={{color:"#F1F5F9",fontWeight:"800",fontSize:14}}>Ripoti</Text></Pressable>}
    </View>
    <Text style={[s.pageTitle,{fontSize:24},!darkMode&&{color:"#142D42"}]}>Bidhaa za Kuuza</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Tawi: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8,marginBottom:12}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)||Object.keys(pendingStockReceipts).length>0||Boolean(pharmacyReceiptKey)||Boolean(pharmacyOpeningKey)||Boolean(pharmacyAdjustmentKey)} onPress={()=>{setActiveBranchId(branch.id);setCart([]);setPharmacyReceiptKey(null);setPharmacyOpeningKey(null);setSelectedPharmacyBatchId(null);setPharmacyAdjustmentKey(null);setNotice("Tawi limebadilishwa: "+branch.name);}} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? (cloudLoading ? "Inapakia bidhaa..." : "Bidhaa za biashara yako.") : "Chagua bidhaa ili kuiweka kwenye kikapu."}</Text>{products.filter(p=>p.active).map(p=><View key={p.id} style={[s.list,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.productThumb}>{p.imageUrl?<Image source={{uri:p.imageUrl}} style={s.productPhoto} resizeMode="cover"/>:<Text style={s.productPlaceholder}>▣</Text>}</View><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{p.name}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{formatTZS(p.sellingPrice)} · Hisa {p.stockQuantity}</Text></View><Button large label={businessMode==="pharmacy"?"Ongeza "+(pharmacyProductDetails.find((d:any)=>d.product_id===p.id)?.base_unit??p.unit):"Ongeza"} quiet onPress={()=>{const d=pharmacyProductDetails.find((x:any)=>x.product_id===p.id);add(p,businessMode==="pharmacy"?(d?.base_unit??p.unit):undefined,1);}}/>{businessMode==="pharmacy"&&pharmacyProductDetails.find((d:any)=>d.product_id===p.id)?.pack_unit&&<Button large label={"Ongeza "+(pharmacyProductDetails.find((d:any)=>d.product_id===p.id)?.pack_unit??"kifurushi")} quiet onPress={()=>{const d=pharmacyProductDetails.find((x:any)=>x.product_id===p.id);if(d)add(p,d.pack_unit??p.unit,Number(d.units_per_pack)||1);}}/>}</View>)}<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Kikapu ({cart.reduce((a,x)=>a+x.quantity,0)} bidhaa)</Text>{cart.map((x,index)=>{const p=products.find(y=>y.id===x.productId)!;const multiplier=x.unitMultiplier??1;return <Text key={x.productId+":"+(x.unit??"base")+index} style={[s.muted,!darkMode&&{color:"#142D42"}]}>{p.name} × {x.quantity} {x.unit??p.unit} — {formatTZS(p.sellingPrice*x.quantity*multiplier)}</Text>;})}<Text style={s.total}>Jumla: {formatTZS(cartTotal)}</Text><Button large label="Kamilisha Mauzo ya Taslimu" onPress={checkout}/><Button large label="Ondoa Bidhaa Zote" quiet onPress={()=>{if(!pendingCheckoutKey)setCart([]);}}/></View><Text style={s.notice}>{notice}</Text></>}
    {screen==="Stock"&&businessMode==="pharmacy"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Pharmacy Batch Management</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Stock ya Pharmacy inadhibitiwa kwa batch na expiry. Dispensing hutumia FEFO na hairuhusiwi offline.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Tawi la Pharmacy</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)} onPress={()=>{setActiveBranchId(branch.id);setPharmacyBatches([]);setPharmacyExpiryAlerts([]);setPharmacyReceiptKey(null);setPharmacyOpeningKey(null);setSelectedPharmacyBatchId(null);setPharmacyAdjustmentKey(null);}} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Chagua dawa</Text>{products.filter(p=>p.active).map(p=><Pressable key={p.id} onPress={()=>{setPharmacyProductId(p.id);setPharmacyReceiptKey(null);setPharmacyOpeningKey(null);}} style={{padding:11,marginTop:7,borderWidth:1,borderRadius:10,borderColor:pharmacyProductId===p.id?"#159A70":"#64748B",backgroundColor:pharmacyProductId===p.id?"#D1FAE5":"transparent"}}><Text style={{fontWeight:"800",color:pharmacyProductId===p.id?"#065F46":darkMode?"#F4F7FA":"#142D42"}}>{p.name} · Stock {p.stockQuantity} {p.unit}</Text></Pressable>)}<Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Taarifa za dawa</Text><TextInput value={pharmacyGenericName} onChangeText={setPharmacyGenericName} placeholder="Generic name" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBrandName} onChangeText={setPharmacyBrandName} placeholder="Brand name (optional)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyStrength} onChangeText={setPharmacyStrength} placeholder="Strength (mf. 500 mg)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyDosageForm} onChangeText={setPharmacyDosageForm} placeholder="Dosage form (Tablet, Syrup...)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBaseUnit} onChangeText={setPharmacyBaseUnit} placeholder="Base unit (tablet, ml...)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyPackUnit} onChangeText={setPharmacyPackUnit} placeholder="Pack unit (strip, bottle...)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyUnitsPerPack} onChangeText={setPharmacyUnitsPerPack} placeholder="Units per pack" keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={s.field}/><Button label="Hifadhi taarifa za dawa" onPress={()=>void savePharmacyProductDetails()}/></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Pokea batch mpya</Text><TextInput value={pharmacyBatchNumber} onChangeText={setPharmacyBatchNumber} placeholder="Batch / Lot number" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBatchExpiry} onChangeText={setPharmacyBatchExpiry} placeholder="Expiry date (YYYY-MM-DD)" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBatchQuantity} onChangeText={setPharmacyBatchQuantity} placeholder="Quantity (base units)" keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyBatchUnitCost} onChangeText={setPharmacyBatchUnitCost} placeholder="Unit cost (TZS)" keyboardType="decimal-pad" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacySupplier} onChangeText={setPharmacySupplier} placeholder="Supplier (optional)" placeholderTextColor="#8194A5" style={s.field}/><Button label="Pokea batch" onPress={()=>void receivePharmacyBatch(false)}/><Button quiet label="Rekodi batch ya opening stock iliyopo" onPress={()=>void receivePharmacyBatch(true)}/><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Opening batch hutenga stock ya zamani iliyopo bila kuongeza tena jumla ya stock. Usitumie kupokea mzigo mpya.</Text></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Batch na expiry alerts</Text>{pharmacyExpiryAlerts.length===0?<Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Hakuna alert iliyopatikana au akaunti haina ruhusa ya kuona expiry alerts.</Text>:pharmacyExpiryAlerts.map((a:any)=><View key={a.batch_id} style={s.list}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{a.product_name} · {a.batch_number}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{a.alert_status==="expired"?"IMEISHA MUDA":"Inakaribia kuisha"} · {a.expiry_date} · Siku {a.days_to_expiry}</Text></View><Text style={s.stock}>{a.quantity_remaining}</Text></View>)}{pharmacyBatches.map((b:any)=><View key={b.id} style={s.list}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{products.find(p=>p.id===b.product_id)?.name??"Dawa"} · {b.batch_number}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Expiry {b.expiry_date} · Unit cost {formatTZS(Number(b.unit_cost))}</Text></View><Text style={s.stock}>{b.quantity_remaining}</Text><Button label="Adjust" quiet onPress={()=>{setSelectedPharmacyBatchId(b.id);setPharmacyAdjustmentKey(null);}}/></View>)}{selectedPharmacyBatchId&&<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Rekebisha batch stock</Text><TextInput value={pharmacyAdjustment} onChangeText={v=>{setPharmacyAdjustment(v);setPharmacyAdjustmentKey(null);}} placeholder="Quantity change (+ kuongeza / - kupunguza)" keyboardType="numbers-and-punctuation" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={pharmacyAdjustmentReason} onChangeText={v=>{setPharmacyAdjustmentReason(v);setPharmacyAdjustmentKey(null);}} placeholder="Sababu ya adjustment (lazima)" placeholderTextColor="#8194A5" style={s.field}/><Button label="Thibitisha adjustment" onPress={()=>void adjustPharmacyBatch()}/><Button quiet label="Ghairi" onPress={()=>{setSelectedPharmacyBatchId(null);setPharmacyAdjustmentKey(null);}}/></View>}</View></>}
   {screen==="Stock"&&businessMode!=="pharmacy"&&<><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Tawi la stock: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8,marginTop:8}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)} onPress={()=>setActiveBranchId(branch.id)} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View>{(effectiveRole==="owner"||(effectiveRole==="manager"&&managerPermissions.includes("products.manage")))&&<ProductManagement darkMode={darkMode} shopId={shopId} onProductsChanged={()=>{void refreshProductsFromCloud();}}/>}<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Pokea stock</Text><TextInput value={stockInAmount} onChangeText={setStockInAmount} placeholder="Kiasi cha stock kinachoingia" placeholderTextColor="#8194A5" keyboardType="decimal-pad" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/></View>{products.filter(p=>p.active).map(p=><View key={p.id} style={[s.list,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.productThumb}>{p.imageUrl?<Image source={{uri:p.imageUrl}} style={s.productPhoto} resizeMode="cover"/>:<Text style={s.productPlaceholder}>▣</Text>}</View><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{p.name}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>SKU {p.sku} · Stock {p.stockQuantity} {p.unit}</Text></View><Button label="＋ Stock in" quiet onPress={()=>receiveStock(p.id)}/></View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Stock in huhifadhiwa kupitia RPC salama na historia ya stock movement. {effectiveRole==="stockkeeper"?"Mabadiliko ya katalogi yanasimamiwa na mmiliki au meneja.":""}</Text></>}
   {screen==="Debts"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Kitabu cha Madeni</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Tawi: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)||Object.keys(pendingStockReceipts).length>0||Boolean(pharmacyReceiptKey)||Boolean(pharmacyOpeningKey)||Boolean(pharmacyAdjustmentKey)} onPress={()=>setActiveBranchId(branch.id)} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Rekodi madeni ya wateja na malipo wanayorejesha.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Ongeza deni jipya</Text><TextInput value={debtorName} onChangeText={setDebtorName} placeholder="Jina la mteja" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={debtAmount} onChangeText={setDebtAmount} placeholder="Kiasi cha deni (TZS)" placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Button label={supabaseConfigured ? "Hifadhi deni" : "Hifadhi deni (demo)"} onPress={addDebt}/></View><Metric darkMode={darkMode} label="JUMLA YA MADENI YALIYOBAKI" value={formatTZS(outstandingDebt)}/>{debts.map(d=><View key={d.id} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{d.customerName}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Deni la awali: {formatTZS(d.originalAmount)} · Amelipa: {formatTZS(d.amountPaid)}</Text><Text style={s.total}>Baki: {formatTZS(d.balance)}</Text>{d.balance>0&&<><TextInput value={repaymentAmount} onChangeText={setRepaymentAmount} placeholder="Kiasi cha kurejesha (TZS)" placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Button label="Rekodi marejesho" quiet onPress={()=>repayDebt(d.id)}/></>}</View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? "Madeni na marejesho huhifadhiwa kwenye database ya duka." : "Data hii ni ya majaribio kwenye kumbukumbu ya muda ya app; bado haisawazishwi na database."}</Text></>}
   {screen==="Expenses"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Gharama za Biashara</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Tawi: {availableBranches.find(b=>b.id===activeBranchId)?.name??"Hakuna tawi"}</Text><View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>{availableBranches.map(branch=><Pressable key={branch.id} disabled={cart.length>0||Boolean(pendingCheckoutKey)} onPress={()=>setActiveBranchId(branch.id)} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,borderWidth:1,borderColor:activeBranchId===branch.id?"#159A70":"#64748B",backgroundColor:activeBranchId===branch.id?"#D1FAE5":"transparent"}}><Text style={{color:activeBranchId===branch.id?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{branch.name}</Text></Pressable>)}</View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Andika gharama ili ionekane kwenye makadirio ya faida.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Ongeza gharama</Text><TextInput value={expenseName} onChangeText={setExpenseName} placeholder="Mfano: Usafiri, kodi, umeme" placeholderTextColor="#8194A5" style={s.field}/><TextInput value={expenseAmount} onChangeText={setExpenseAmount} placeholder="Kiasi (TZS)" placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Njia ya malipo ya gharama</Text><View style={{flexDirection:"row",gap:8,flexWrap:"wrap"}}>{(["cash","mobile_money","bank"] as const).map(method=><Pressable key={method} onPress={()=>setExpensePaymentMethod(method)} style={{padding:9,borderRadius:10,borderWidth:1,borderColor:expensePaymentMethod===method?"#159A70":"#64748B",backgroundColor:expensePaymentMethod===method?"#D1FAE5":"transparent"}}><Text style={{color:expensePaymentMethod===method?"#065F46":darkMode?"#E2E8F0":"#142D42"}}>{method==="cash"?"Cash":method==="mobile_money"?"Mobile Money":"Bank"}</Text></Pressable>)}</View><Button label={supabaseConfigured ? "Hifadhi gharama" : "Hifadhi gharama (demo)"} onPress={addExpense}/></View><Metric darkMode={darkMode} label="JUMLA YA GHARAMA" value={formatTZS(expenses.reduce((a,x)=>a+x.amount,0))}/>{expenses.map(e=><View key={e.id} style={[s.list,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{e.description}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date((e.expenseDate??e.createdAt).slice(0,10)+"T00:00:00").toLocaleDateString("sw-TZ")}</Text></View><Text style={s.stock}>{formatTZS(e.amount)}</Text></View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? "Gharama hizi zimehifadhiwa kwenye database ya duka." : "Gharama zinawekwa kwenye demo tu; data haitadumu baada ya app kufungwa."}</Text></>}
   {screen==="Returns"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Returns & Refunds</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Chagua bidhaa na kiasi kinachorejeshwa. Mfumo huzuia kurejesha idadi iliyokwisha rudishwa na husasisha stock baada ya uthibitisho.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Sababu ya kurejesha</Text><TextInput value={refundReason} onChangeText={setRefundReason} placeholder="Mfano: Bidhaa imeharibika / mteja amerejesha" placeholderTextColor="#8194A5" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Kwa sasa marejesho yanaruhusiwa kwa mauzo yaliyolipwa kikamilifu. Njia ya refund inayotumika ni cash.</Text></View>{sales.filter(sale=>sale.status==="completed"&&sale.amountPaid>=sale.total&&sale.lines.some(line=>line.quantity-returnedQuantity(sale,line)>0)).map(sale=><View key={sale.id} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>Risiti {sale.receiptNumber}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date(sale.createdAt).toLocaleString("sw-TZ")} · {sale.lines.length} bidhaa</Text>{sale.lines.map((line,index)=>{const key=sale.id+":"+(line.id??line.productId+":"+index);const returned=returnedQuantity(sale,line);const remaining=Math.max(0,line.quantity-returned);return <View key={key} style={{marginTop:10,padding:10,borderWidth:1,borderColor:darkMode?"#2B4B61":"#CBD5E1",borderRadius:10}}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{line.productName}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Iliuzwa: {line.quantity} · Zilizorejeshwa: {returned} · Zilizobaki: {remaining}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Bei ya kipande: {formatTZS(line.unitPrice)}</Text>{remaining>0&&<TextInput value={refundQuantities[key]??""} onChangeText={value=>setRefundQuantities(v=>({...v,[key]:value.replace(/[^0-9.]/g,"")}))} placeholder={"Idadi ya kurejesha (max "+remaining+")"} placeholderTextColor="#8194A5" keyboardType="decimal-pad" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/>}</View>})}<Text style={s.total}>Thamani ya risiti: {formatTZS(sale.total)}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Makadirio ya kiasi cha kurejeshwa: {estimateSelectedRefund(sale)===null?"—":formatTZS(estimateSelectedRefund(sale)!)}</Text><Button label={supabaseConfigured?"Thibitisha marejesho yaliyochaguliwa":"Rejesha bidhaa zilizochaguliwa (demo)"} quiet onPress={()=>refundSale(sale)}/></View>)}{sales.filter(sale=>sale.status==="refunded").length>0&&<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Risiti zilizorejeshwa kikamilifu: {sales.filter(sale=>sale.status==="refunded").length}</Text>}</>}
   {screen==="Sync"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>Offline Sync Review</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Mauzo yaliyohifadhiwa kwenye simu lakini bado hayajathibitishwa na server. Usifute rekodi hizi kama fedha tayari zimepokelewa.</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Metric darkMode={darkMode} label="MAUZO YANAYOSUBIRI" value={String(pendingOutbox.length)}/><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Hali ya mtandao: {isConnected===true?"ONLINE":isConnected===false?"OFFLINE":"INAKAGUA"}</Text></View>{pendingOutbox.length===0?<Text style={s.notice}>Hakuna mauzo yanayosubiri kusawazishwa.</Text>:pendingOutbox.map(item=><View key={item.idempotencyKey} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{item.sale.receiptNumber}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date(item.queuedAt).toLocaleString("sw-TZ")} · {item.items.length} bidhaa</Text>{item.sale.lines.map((line,index)=><Text key={line.productId+index} style={[s.muted,!darkMode&&{color:"#142D42"}]}>{line.productName} × {line.quantity} · {formatTZS(line.lineTotal)}</Text>)}<Text style={s.total}>{formatTZS(item.sale.total)}</Text><Text style={s.notice}>{item.syncIssue==="PRICE_CHANGED"?"Bei ya server imebadilika. Muamala umefungwa kwa ukaguzi wa mmiliki; thibitisha bei na mteja kabla ya kuamua hatua inayofuata.":item.syncIssue==="STOCK_CHANGED"?"Stock ya server haitoshi. Kagua stock na uthibitishe kama mauzo yalifanyika kabla ya kuendelea.":item.syncIssue==="SYNC_FAILED"?"Server haikupokea muamala. Jaribu tena baada ya kuthibitisha intaneti na hali ya database.":"Inasubiri kusawazishwa; bado si mauzo yaliyothibitishwa."}</Text>{(!item.syncIssue||item.syncIssue==="SYNC_FAILED")&&<Button label="Jaribu kusawazisha tena" quiet onPress={()=>retryPendingSale(item.idempotencyKey)}/>}</View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Bei au stock ikibadilika, app haibadilishi bei kimyakimya wala haifuti mauzo. Mmiliki anapaswa kulinganisha risiti ya mteja na rekodi za server kabla ya kuchukua hatua.</Text></>}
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
          ].map(item=><View key={item.label} style={{width:"48%",minWidth:125,flexGrow:1,padding:12,borderRadius:11,borderWidth:1,borderColor:darkMode?"#29475D":"#DCE5EC",backgroundColor:darkMode?"#0B1B2A":"#FFFFFF"}}><Text style={{color:darkMode?"#AFC0CF":"#64748B",fontSize:10,fontWeight:"800",letterSpacing:0.45}}>{item.label}</Text><Text style={{color:darkMode?"#F4F7FA":"#142D42",fontSize:14,fontWeight:"900",marginTop:7}}>{item.value}</Text></View>)}
        </View>
        <Text style={[s.heading,!darkMode&&{color:"#142D42"},{marginTop:22}]}>Historia ya daily close</Text>
        {branchCloseHistory.length===0?<Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>Hakuna siku zilizofungwa kwenye tawi hili bado.</Text>:branchCloseHistory.map((row:any)=><View key={row.business_date} style={[s.list,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#DCE5EC"}]}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{row.business_date} · Mauzo {formatTZS(Number(row.gross_sales))}</Text><Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477"}]}>Net {formatTZS(Number(row.net_sales))} · Sales {row.sale_count}</Text></View><Text style={s.stock}>Δ {formatTZS(Number(row.cash_difference))}</Text></View>)}
        {dailyCloseSummary?.is_closed?<Text style={[s.notice,{marginTop:14}]}>Siku imefungwa. Expected cash: {formatTZS(Number(dailyCloseSummary.expected_cash))} · Counted: {formatTZS(Number(dailyCloseSummary.counted_cash))} · Tofauti: {formatTZS(Number(dailyCloseSummary.cash_difference))}</Text>:<>
          <Text style={[s.heading,!darkMode&&{color:"#142D42"},{marginTop:22}]}>Funga siku ya biashara</Text>
          <View style={{marginTop:8,gap:6}}>
            <Text style={{color:darkMode?"#D7E2EC":"#475569",fontSize:11,fontWeight:"800"}}>Opening cash (TZS)</Text>
            <TextInput value={openingCash} onChangeText={setOpeningCash} placeholder="0" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#8194A5":"#64748B"} style={[s.field,{marginTop:0},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/>
          </View>
          <View style={{marginTop:12,gap:6}}>
            <Text style={{color:darkMode?"#D7E2EC":"#475569",fontSize:11,fontWeight:"800"}}>Cash iliyohesabiwa (TZS)</Text>
            <TextInput value={countedCash} onChangeText={setCountedCash} placeholder="0" keyboardType="decimal-pad" placeholderTextColor={darkMode?"#8194A5":"#64748B"} style={[s.field,{marginTop:0},!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/>
          </View>
          <Button label={dailyCloseBusy?"Inafunga siku...":"Thibitisha Daily Close"} onPress={()=>void closeBranchDay()}/>
        </>}
      </View>
      <Text style={[s.muted,{color:darkMode?"#C1CED8":"#526477",marginTop:10}]}>{supabaseConfigured ? "Muhtasari wa miamala iliyopakiwa kutoka database ya duka." : "Muhtasari wa data ya majaribio pekee."}</Text>
      <View style={[s.panel,!darkMode&&{backgroundColor:"#F8FAFC",borderColor:"#D8E2EA"}]}>
        <Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Chagua kipindi</Text>
        <View style={{flexDirection:"row",flexWrap:"wrap",gap:8,marginTop:8}}>
          {([{id:"today",label:"Leo"},{id:"7d",label:"Siku 7"},{id:"30d",label:"Siku 30"},{id:"year",label:"Mwaka huu"},{id:"all",label:"Tangu mwanzo"}] as const).map(option=><Pressable key={option.id} onPress={()=>setReportRange(option.id)} style={{width:"31%",minWidth:94,minHeight:42,flexGrow:1,alignItems:"center",justifyContent:"center",paddingHorizontal:8,paddingVertical:10,borderRadius:10,borderWidth:1,borderColor:reportRange===option.id?"#159A70":darkMode?"#36546A":"#CBD5E1",backgroundColor:reportRange===option.id?(darkMode?"#174A40":"#D1FAE5"):(darkMode?"#13283B":"#FFFFFF")}}><Text style={{color:reportRange===option.id?(darkMode?"#A7F3D0":"#065F46"):darkMode?"#DCE8F5":"#475569",fontSize:11,fontWeight:"900",textAlign:"center"}}>{option.label}</Text></Pressable>)}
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
        <Text style={{color:darkMode?"#CBD5E1":"#475569",fontSize:11,lineHeight:18}}>Ripoti inachuja mauzo kwa tarehe ya muamala, gharama kwa tarehe ya gharama, na refunds kwa tarehe ya kurejesha. Mauzo yanayosubiri sync hayahesabiwi. Faida ni makadirio kabla ya kodi na gharama ambazo hazijaingizwa.</Text>
      </View>
    </>}
     {screen==="Settings"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Mipangilio":"Settings"}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Mipangilio yote ya akaunti na biashara inapatikana hapa.":"All account and business settings are available here."}</Text>
      <View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Lugha ya Mfumo":"System Language"}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Chagua lugha itakayotumika kwenye Super Admin, Owner na Employee.":"Choose the language used across Super Admin, Owner and Employee screens."}</Text><View style={s.row}><Pressable accessibilityRole="radio" accessibilityState={{selected:language==="sw"}} onPress={()=>void setLanguage("sw").catch(()=>setNotice("Lugha haikuweza kuhifadhiwa kwenye kifaa."))} style={[s.navItem,language==="sw"&&s.navOn,{flex:1}]}><Text style={[s.navText,language==="sw"&&s.navTextOn]}>🇹🇿 Kiswahili</Text></Pressable><Pressable accessibilityRole="radio" accessibilityState={{selected:language==="en"}} onPress={()=>void setLanguage("en").catch(()=>setNotice("Language could not be saved on this device."))} style={[s.navItem,language==="en"&&s.navOn,{flex:1}]}><Text style={[s.navText,language==="en"&&s.navTextOn]}>🇬🇧 English</Text></Pressable></View><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{language==="sw"?"Lugha imehifadhiwa kwenye kifaa na inatumika mara moja.":"Language is saved on this device and applies immediately."}</Text></View>
     <View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Mwonekano wa App</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Chagua mwonekano unaokufaa. Mabadiliko yanatumika kwenye app nzima.</Text><Button label={darkMode?"Washa Light Mode":"Washa Dark Mode"} onPress={toggleTheme}/><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>Ukubwa wa maandishi umeachwa kama ulivyo.</Text></View>
     {effectiveRole==="owner"&&!isPlatformAdmin&&<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Taarifa na Nembo ya Biashara</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Biashara: {businessBrand.name}</Text>{businessBrand.logo?<Image source={{uri:businessBrand.logo}} resizeMode="contain" style={{width:"100%",height:120,marginVertical:10}}/>:<View style={[s.businessBrandPlaceholder,{marginVertical:10}]}><Text style={s.businessBrandAdd}>HAKUNA LOGO</Text></View>}<Button label={logoBusy?"Inahifadhi...":businessBrand.mediaType==="business_logo"?"Badilisha Logo":"Weka Logo"} onPress={()=>void changeBusinessLogo("business_logo")}/><Button quiet label={logoBusy?"Inahifadhi...":businessBrand.mediaType==="owner_photo"?"Badilisha Picha ya Mmiliki":"Weka Picha ya Mmiliki"} onPress={()=>void changeBusinessLogo("owner_photo")}/>{!!businessBrand.logo&&!confirmRemoveLogo&&<Button quiet label={businessBrand.mediaType==="owner_photo"?"Ondoa Picha ya Mmiliki":"Remove Logo"} onPress={()=>setConfirmRemoveLogo(true)}/>}{!!businessBrand.logo&&confirmRemoveLogo&&<><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Una uhakika unataka kuondoa logo ya biashara?</Text><View style={s.row}><View style={s.flex}><Button label="Ndiyo, ondoa" onPress={()=>void removeBusinessLogo()}/></View><View style={s.flex}><Button quiet label="Ghairi" onPress={()=>setConfirmRemoveLogo(false)}/></View></View></>}{!!logoNotice&&<Text style={[s.notice,{marginTop:10}]}>{logoNotice}</Text>}</View>}
     <View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.eyebrow}>TAARIFA ZA AKAUNTI</Text><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{accountEmail||accountPhone||"Akaunti iliyothibitishwa"}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Jukumu: {isPlatformAdmin?"Super Admin":effectiveRole==="owner"?"Boss / Mmiliki":effectiveRole==="manager"?"Manager":effectiveRole==="cashier"?"Cashier":"Stockkeeper"}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Biashara: {isPlatformAdmin?"Hakuna tenant":businessBrand.name}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Njia ya kuingia: {accountPhone?"Namba ya simu":accountEmail?"Email / Google":"Haijabainishwa"}</Text></View>
     <View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>Usalama wa Akaunti</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Badili password yako. Tumia password yenye angalau herufi 8.</Text><TextInput value={accountPassword} onChangeText={setAccountPassword} secureTextEntry placeholder="Password mpya" placeholderTextColor="#8194A5" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/><TextInput value={accountPasswordConfirm} onChangeText={setAccountPasswordConfirm} secureTextEntry placeholder="Rudia password mpya" placeholderTextColor="#8194A5" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/><Button label={accountBusy?"Inahifadhi...":"Hifadhi password mpya"} onPress={()=>void updateAccountPassword()}/>{!!accountEmail&&<Button quiet label="Tuma link ya kurejesha password kwa email" onPress={()=>void sendBossRecoveryEmail()}/>}<Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>Kufunga vikao vya vifaa vyote bado hakujawashwa kwenye Production. Kitufe hakitaonyeshwa mpaka huduma salama ya server iwe tayari.</Text></View>
     {!!accountNotice&&<Text style={[s.notice,{marginTop:12}]}>{accountNotice}</Text>}<Button quiet label="Toka kwenye akaunti hii" onPress={()=>void signOut()}/></>}{screen==="Owner"&&isPlatformAdmin&&<PlatformOwnerDashboard darkMode={darkMode} onToggleTheme={toggleTheme}/>}
     {screen==="Staff"&&effectiveRole==="owner"&&<StaffManagement darkMode={darkMode}/>}
     {screen==="Subscription"&&effectiveRole==="owner"&&<SubscriptionManagement darkMode={darkMode}/>}
  </ScrollView>
  <View style={[s.bottomNav,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}>{[["⌂","Home"],["▣","POS"],["▤","Stock"],["☰","More"]].filter(([icon,label])=>label==="More"||visibleScreens.includes(label as Screen)).map(([icon,label])=><Pressable key={label} onPress={()=>label==="More"?setShowMore(v=>!v):navigateTo(label as Screen)} style={s.bottomItem}><Text style={[s.bottomIcon,(label==="More"?showMore:screen===label)&&s.bottomActive]}>{icon}</Text><Text style={[s.bottomLabel,(label==="More"?showMore:screen===label)&&s.bottomActive]}>{label}</Text></Pressable>)}</View>
  {effectiveRole==="owner"&&!isPlatformAdmin&&!!shopId&&<GunxAIChat shopId={shopId} darkMode={darkMode}/>}
 </SafeAreaView>;
}
const s=StyleSheet.create({
 adminSafe:{flex:1,width:"100%",backgroundColor:"#FFFFFF"},adminScroll:{flex:1,width:"100%",backgroundColor:"#FFFFFF"},adminScrollContent:{flexGrow:1,width:"100%",backgroundColor:"#FFFFFF"}, safe:{flex:1,backgroundColor:"#081522"},profileHero:{padding:18,backgroundColor:"#102438",borderRadius:17,borderWidth:1,borderColor:"#1D3A50",marginBottom:12,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},profileCopy:{flex:1},rolePill:{alignSelf:"flex-start",overflow:"hidden",color:"#75E0B8",backgroundColor:"#173D36",paddingHorizontal:10,paddingVertical:5,borderRadius:20,fontSize:9,fontWeight:"900",marginTop:8},profileAvatar:{width:54,height:54,borderRadius:27,backgroundColor:"#174A40",borderWidth:2,borderColor:"#D7B56D",alignItems:"center",justifyContent:"center"},avatarLetter:{color:"#F2D99F",fontSize:22,fontWeight:"900"},actionGrid:{flexDirection:"row",flexWrap:"wrap",gap:10,marginTop:8},actionTile:{width:"47.8%",minHeight:112,backgroundColor:"#102438",borderWidth:1,borderColor:"#29475D",borderRadius:16,padding:13,justifyContent:"center"},actionIcon:{fontSize:34,color:"#D7B56D",fontWeight:"900",marginBottom:8},actionLabel:{color:"#F4F7FA",fontWeight:"800",fontSize:16},morePanel:{marginHorizontal:14,marginTop:8,padding:10,backgroundColor:"#102438",borderColor:"#D7B56D",borderWidth:1,borderRadius:13,flexDirection:"row",flexWrap:"wrap",gap:8},moreItem:{backgroundColor:"#173247",paddingHorizontal:13,paddingVertical:10,borderRadius:9},moreText:{color:"#F4F7FA",fontSize:11,fontWeight:"800"},bottomNav:{flexDirection:"row",justifyContent:"space-around",alignItems:"center",backgroundColor:"#0D2030",borderTopWidth:1,borderTopColor:"#24445A",paddingTop:8,paddingBottom:8},bottomItem:{flex:1,alignItems:"center",gap:3},bottomIcon:{fontSize:24,color:"#C1CED8",fontWeight:"800"},bottomLabel:{fontSize:10,color:"#C1CED8",fontWeight:"800",letterSpacing:0.3},bottomActive:{color:"#75E0B8"},header:{paddingTop:8,paddingBottom:8,paddingHorizontal:14,flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10,minHeight:92},businessBrandPlaceholder:{width:"100%",height:78,borderWidth:1.5,borderStyle:"dashed",borderColor:"#64748B",borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:"#F8FAFC"},businessBrandAdd:{fontSize:11,color:"#0B1F4A",fontWeight:"900",letterSpacing:1},eyebrow:{color:"#43C99A",fontSize:10,fontWeight:"800",letterSpacing:1.5},brand:{color:"#F4F7FA",fontSize:19,fontWeight:"900"},gold:{color:"#D7B56D"},logoImage:{width:400,height:250,alignSelf:"center",marginBottom:5,backgroundColor:"transparent"},logoutButton:{flexShrink:0,marginLeft:8,backgroundColor:"#173D36",borderWidth:1,borderColor:"#43C99A",paddingHorizontal:13,paddingVertical:9,borderRadius:10},logoutText:{color:"#75E0B8",fontSize:12,fontWeight:"900"},headerText:{alignItems:"center"},dashboardGrid:{flexDirection:"row",flexWrap:"wrap",gap:9,paddingHorizontal:14,paddingTop:10,paddingBottom:6,maxWidth:900,width:"100%",alignSelf:"center"},dashboardTile:{width:"31.5%",minHeight:112,backgroundColor:"#102438",borderColor:"#29475D",borderWidth:1,borderRadius:16,padding:11,justifyContent:"center"},dashboardTileOn:{backgroundColor:"#153B36",borderColor:"#D7B56D",borderWidth:1.5},tileIcon:{color:"#D7B56D",fontSize:36,fontWeight:"900",marginBottom:7},tileIconOn:{color:"#75E0B8"},tileLabel:{color:"#F4F7FA",fontSize:15,fontWeight:"900"},tileLabelOn:{color:"#FFFFFF"},tileHint:{color:"#91A4B5",fontSize:11,marginTop:3},navItem:{paddingHorizontal:16,paddingVertical:11,alignItems:"center",backgroundColor:"#102438",borderRadius:11},field:{backgroundColor:"#0B1B2A",borderWidth:1,borderColor:"#29475D",borderRadius:12,color:"#F4F7FA",paddingHorizontal:14,paddingVertical:14,marginTop:10,fontSize:13},paymentNumber:{color:"#F2D99F",fontSize:25,fontWeight:"900",letterSpacing:1,marginTop:9,marginBottom:6},navOn:{backgroundColor:"#174A40",borderWidth:1,borderColor:"#43C99A"},navText:{color:"#C1CED8",fontSize:13,fontWeight:"800"},navTextOn:{color:"#75E0B8"},content:{padding:18,paddingBottom:44,maxWidth:980,width:"100%",alignSelf:"center"},hero:{padding:20,backgroundColor:"#102438",borderRadius:17,borderWidth:1,borderColor:"#1D3A50",marginBottom:12},heroTitle:{color:"#FFF",fontSize:25,fontWeight:"900",marginTop:8},muted:{color:"#C1CED8",fontSize:14,lineHeight:21,marginTop:6},row:{flexDirection:"row",gap:10,marginBottom:10},flex:{flex:1},metric:{flex:1,minHeight:84,padding:14,backgroundColor:"#102438",borderRadius:17,borderWidth:1,borderColor:"#29475D",marginBottom:10,justifyContent:"center"},label:{color:"#C1CED8",fontSize:10,fontWeight:"900",letterSpacing:0.7},value:{color:"#F4F7FA",fontSize:21,fontWeight:"900",marginTop:8},heading:{color:"#FFF",fontSize:17,fontWeight:"800",marginTop:12,marginBottom:8},pageTitle:{color:"#FFF",fontSize:26,fontWeight:"900",letterSpacing:-0.4,marginBottom:4},button:{backgroundColor:"#16785C",padding:15,borderRadius:13,alignItems:"center",justifyContent:"center",marginTop:9,borderWidth:1,borderColor:"#258D6C"},quiet:{backgroundColor:"#173247",borderWidth:1,borderColor:"#2B4B61"},buttonText:{color:"#F5FFFA",fontSize:14,fontWeight:"800"},notice:{color:"#75E0B8",backgroundColor:"#102D2C",padding:12,borderRadius:10,fontSize:14,marginTop:14},foot:{color:"#B7C5D0",fontSize:13,lineHeight:20,marginTop:16},list:{flexDirection:"row",alignItems:"center",gap:11,padding:13,backgroundColor:"#102438",borderWidth:1,borderColor:"#29475D",borderRadius:16,marginTop:10},item:{color:"#F4F7FA",fontSize:15,fontWeight:"800"},stock:{color:"#75E0B8",fontWeight:"900",backgroundColor:"#173D36",padding:7,borderRadius:8,fontSize:13},panel:{backgroundColor:"#102438",borderWidth:1,borderColor:"#29475D",padding:16,borderRadius:18,marginTop:16},productThumb:{width:58,height:58,borderRadius:13,backgroundColor:"#173247",borderWidth:1,borderColor:"#29475D",alignItems:"center",justifyContent:"center",overflow:"hidden"},productPhoto:{width:"100%",height:"100%"},productPlaceholder:{color:"#D7B56D",fontSize:24,fontWeight:"900"},total:{color:"#F2D99F",fontSize:18,fontWeight:"900",marginTop:14}
});


export default function App() { return <AuthGate><Dashboard /></AuthGate>; }