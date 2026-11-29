import React, { useEffect, useMemo, useRef, useState } from "react";
import NetInfo from "@react-native-community/netinfo";
import { SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, View, Pressable, TextInput, Image, BackHandler } from "react-native";
import type { RefundRecord } from "./src/domain/money";
import { countSales, formatTZS, netProfit, totalSales } from "./src/domain/money";
import { allocateDiscountedLineAmounts, calculateCumulativeLineRefund } from "./src/domain/refundAllocation";
import type { Product, Sale, Expense, DebtEntry } from "./src/domain/types";
import AuthGate, { useShopContext } from "./src/components/AuthGate";
import { supabase, supabaseConfigured } from "./src/lib/supabase";
import { submitCheckout } from "./src/services/checkout";
import { readPendingSales, writePendingSales, readCachedProducts, writeCachedProducts, readCachedBusinessSnapshot, writeCachedBusinessSnapshot, type PendingSale } from "./src/services/offlineSales";
import { exportBusinessReportPdf, exportBusinessReportCsv } from "./src/services/reportExports";
import StaffManagement from "./src/components/StaffManagement";
import SubscriptionManagement from "./src/components/SubscriptionManagement";
import ProductManagement from "./src/components/ProductManagement";
import PlatformOwnerDashboard from "./src/components/PlatformOwnerDashboard";
import OwnerBusinessDashboard from "./src/components/OwnerBusinessDashboard";
import { LanguageProvider, useAppLanguage } from "./src/i18n/LanguageContext";
type Screen = "Home" | "POS" | "Stock" | "Debts" | "Expenses" | "Returns" | "Sync" | "Payments" | "Reports" | "Staff" | "Subscription" | "Owner" | "Settings";
type CartLine = { productId: string; quantity: number };
function Button({label,onPress,quiet=false}:{label:string;onPress:()=>void;quiet?:boolean}) { return <Pressable onPress={onPress} style={[s.button,quiet&&s.quiet]}><Text style={s.buttonText}>{label}</Text></Pressable>; }
function Metric({label,value,darkMode=true}:{label:string;value:string;darkMode?:boolean}) { return <View style={[s.metric,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.label,!darkMode&&{color:"#334155"}]}>{label}</Text><Text style={[s.value,!darkMode&&{color:"#142D42"}]}>{value}</Text></View>; }
function localDateKey(date:Date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`; }
function makeIdempotencyKey() { return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, ch => { const r = Math.floor(Math.random()*16); return (ch==="x"?r:(r&3)|8).toString(16); }); }
function Dashboard() {
 const { shopId, isPlatformAdmin, shopRole, userId, signOut, darkMode, toggleTheme } = useShopContext();
 const { language: appLanguage, setLanguage: setAppLanguage, tr } = useAppLanguage();
 const effectiveRole = shopRole ?? "owner";
 const allowedScreens: Record<"owner"|"manager"|"cashier"|"stockkeeper", Screen[]> = {
  owner: ["Home","POS","Stock","Debts","Expenses","Returns","Sync","Payments","Reports","Staff","Subscription","Settings"],
  manager: ["Home","Settings"],
  cashier: ["Home","POS","Debts","Sync","Settings"],
  stockkeeper: ["Home","Stock","Settings"]
 };
 const [businessBrand,setBusinessBrand]=useState<{name:string;logo:string|null}>({name:"Biashara Yangu",logo:null});
 useEffect(()=>{if(!shopId||!supabase||isPlatformAdmin)return;let active=true;supabase.from("shops").select("name,hero_media_type,hero_media_url").eq("id",shopId).maybeSingle().then(({data,error})=>{if(!active||error||!data)return;setBusinessBrand({name:data.name||"Biashara Yangu",logo:(data.hero_media_type==="business_logo"||data.hero_media_type==="owner_photo")&&typeof data.hero_media_url==="string"?data.hero_media_url:null});});const channel=supabase.channel("business-brand-"+shopId).on("postgres_changes",{event:"UPDATE",schema:"public",table:"shops",filter:"id=eq."+shopId},payload=>{const row=payload.new as any;setBusinessBrand({name:row.name||"Biashara Yangu",logo:(row.hero_media_type==="business_logo"||row.hero_media_type==="owner_photo")&&typeof row.hero_media_url==="string"?row.hero_media_url:null});}).subscribe();return()=>{active=false;void supabase!.removeChannel(channel);};},[shopId,isPlatformAdmin]);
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
 managerScreens.push("Settings");
 const visibleScreens: Screen[] = isPlatformAdmin ? ["Owner","Settings"] : effectiveRole==="manager" ? (managerPermissionsLoaded?managerScreens:["Home","Settings"]) : allowedScreens[effectiveRole];
 const [screen,setScreen]=useState<Screen>("Home");
 const [showMore,setShowMore]=useState(false);
 const screenRef=useRef<Screen>("Home");
 const screenHistory=useRef<Screen[]>([]);
 const navigateTo=(next:Screen)=>{const current=screenRef.current;if(next===current)return;screenHistory.current.push(current);screenRef.current=next;setScreen(next);setShowMore(false);};
 const resetToHome=()=>{screenHistory.current=[];screenRef.current="Home";setScreen("Home");setShowMore(false);};
 const goBack=()=>{if(showMore){setShowMore(false);return true;}const current=screenRef.current;let previous:Screen|undefined;while(screenHistory.current.length){const candidate=screenHistory.current.pop()!;if(visibleScreens.includes(candidate)){previous=candidate;break;}}if(previous){screenRef.current=previous;setScreen(previous);return true;}if(current!=="Home"){screenRef.current="Home";setScreen("Home");return true;}return false;};
 useEffect(()=>{const subscription=BackHandler.addEventListener("hardwareBackPress",()=>goBack());return ()=>subscription.remove();},[showMore,isPlatformAdmin,visibleScreens.join("|")]);
 useEffect(()=>{if(!visibleScreens.includes(screen)){screenHistory.current=[];screenRef.current="Home";resetToHome();}},[screen,shopRole,isPlatformAdmin,visibleScreens.join("|")]);
 useEffect(()=>{if(isPlatformAdmin){screenHistory.current=[];screenRef.current="Owner";setScreen("Owner");}},[isPlatformAdmin]);
 const [products,setProducts]=useState<Product[]>([]);
 const [sales,setSales]=useState<Sale[]>([]);
 const [refundTotal,setRefundTotal]=useState(0);
 const [refunds,setRefunds]=useState<RefundRecord[]>([]);
 const [refundsLoaded,setRefundsLoaded]=useState(false);
 const [reportRange,setReportRange]=useState<"today"|"7d"|"30d"|"year"|"all">("30d");
 const [expenses,setExpenses]=useState<Expense[]>([]);
 const [debts,setDebts]=useState<DebtEntry[]>([]);
 const [expenseName,setExpenseName]=useState("");
 const [expenseAmount,setExpenseAmount]=useState("");
 const [debtorName,setDebtorName]=useState("");
 const [debtAmount,setDebtAmount]=useState("");
 const [repaymentAmount,setRepaymentAmount]=useState("");
 const [stockInAmount,setStockInAmount]=useState("1");
 const [refundReason,setRefundReason]=useState("");
 const [refundKeys,setRefundKeys]=useState<Record<string,string>>({});
 const [refundQuantities,setRefundQuantities]=useState<Record<string,string>>({});
 const [cart,setCart]=useState<CartLine[]>([]);
 const [notice,setNotice]=useState(supabaseConfigured ? "Imeunganishwa na huduma za duka; data hupakiwa kutoka Supabase." : "Huduma za Supabase hazijaunganishwa. Taarifa za biashara hazitaonyeshwa mpaka muunganisho uthibitishwe.");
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
 const cartTotal=useMemo(()=>cart.reduce((sum,line)=>sum+(products.find(p=>p.id===line.productId)?.sellingPrice||0)*line.quantity,0),[cart,products]);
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
  return refunds.filter(refund=>!reportStart || (new Date(refund.createdAt)>=reportStart && new Date(refund.createdAt)<=new Date()))
   .reduce((sum,refund)=>sum+refund.amount,0);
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
  if(isPlatformAdmin||!shopId)return;
  let active=true;
  Promise.all([readPendingSales(shopId,userId,effectiveRole),readCachedProducts(shopId,userId,effectiveRole,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"")]).then(([items,cached])=>{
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
 },[shopId,userId,effectiveRole,managerPermissions.join(","),isPlatformAdmin]);
 useEffect(() => {
  const client=supabase;
  if(isPlatformAdmin||!supabaseConfigured||!client||!shopId||isConnected!==true||pendingOutbox.length===0||syncingOutboxRef.current)return;
  syncingOutboxRef.current=true;
  const sync=async()=>{
   let remaining=[...pendingOutbox];
   for(const item of pendingOutbox){
    if(item.syncIssue)continue;
    try{
     const result=await submitCheckout({shopId:item.shopId,idempotencyKey:item.idempotencyKey,items:item.items,paymentMethod:"cash",expectedTotal:item.sale.total});
     const {data:confirmedSales}=await client.rpc("get_shop_sales",{p_shop_id:shopId,p_sale_id:result.saleId});
     const confirmedSale=confirmedSales?.[0] ?? null;
     setSales(current=>current.map(sale=>sale.id===item.sale.id?(confirmedSale?{
      id:confirmedSale.id,receiptNumber:confirmedSale.receipt_number,createdAt:confirmedSale.created_at,
      lines:(confirmedSale.sale_items??[]).map((line:any)=>({id:line.id,productId:line.product_id??"",productName:line.product_name_snapshot,quantity:Number(line.quantity),unitPrice:Number(line.unit_price),unitCost:Number(line.unit_cost_snapshot),lineTotal:Number(line.line_total)})),
      subtotal:Number(confirmedSale.subtotal),discount:Number(confirmedSale.discount),total:Number(confirmedSale.total),amountPaid:Number(confirmedSale.amount_paid),balance:Math.max(0,Number(confirmedSale.total)-Number(confirmedSale.amount_paid)),paymentMethod:confirmedSale.payments?.[0]?.method??"cash",status:"completed"
     }:{...sale,id:result.saleId,receiptNumber:result.receiptNumber,total:result.total,subtotal:result.total,amountPaid:result.total,balance:0,status:"completed"}):sale));
     remaining=remaining.filter(entry=>entry.idempotencyKey!==item.idempotencyKey);
     setPendingOutbox([...remaining]);
     await writePendingSales(shopId,userId,effectiveRole,remaining);
     setNotice(tr("Mauzo ya offline yamesawazishwa: ", "Offline sale synced: ")+result.receiptNumber);
    }catch(error){
     const message=error instanceof Error?error.message:"";
     const issue=message.includes("PRICE_CHANGED")?"PRICE_CHANGED":message.includes("Insufficient stock")?"STOCK_CHANGED":"SYNC_FAILED";
     remaining=remaining.map(entry=>entry.idempotencyKey===item.idempotencyKey?{...entry,syncIssue:issue}:entry);
     setPendingOutbox([...remaining]);
     await writePendingSales(shopId,userId,effectiveRole,remaining);
     setNotice(issue==="PRICE_CHANGED"?tr("Bei imebadilika. Mauzo yamesimamishwa kwa ukaguzi wa mmiliki; hakuna bei mpya iliyokubaliwa.","Price changed. Sale paused for owner review; no new price was accepted."):issue==="STOCK_CHANGED"?tr("Stock ya server haitoshi. Mauzo yamesimamishwa kwa ukaguzi wa mmiliki.","Server stock is insufficient. Sale paused for owner review.") :tr("Mauzo ","Sale ")+item.sale.receiptNumber+tr(" bado yanasubiri mtandao/server. Hayajatumwa mara mbili."," is still waiting for network/server. It has not been submitted twice."));
     break;
    }
   }
   const {data:latestProducts,error:productsError}=await client.rpc("get_shop_products",{p_shop_id:shopId});
   if(!productsError&&latestProducts){const mapped=latestProducts.map((p:any)=>({id:p.id,name:p.name,sku:p.sku??"",unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(p.stock_quantity),reorderLevel:Number(p.reorder_level),active:p.active}));setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"");}
   syncingOutboxRef.current=false;
  };
  void sync();
 },[shopId,userId,effectiveRole,isConnected,pendingOutbox,isPlatformAdmin]);
 useEffect(() => {
  if (isPlatformAdmin || !supabaseConfigured || !supabase || !shopId || (effectiveRole !== "owner" && effectiveRole !== "manager")) return;
  let active = true;
  setCloudLoading(true);
  Promise.all([readCachedBusinessSnapshot(shopId,userId,effectiveRole,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):""),readPendingSales(shopId,userId,effectiveRole)]).then(([snapshot,pending])=>{
   if(!active||!snapshot)return;
   setSales([...pending.map(item=>({...item.sale})),...snapshot.sales.filter(sale=>!pending.some(item=>item.sale.id===sale.id))]);
   setExpenses(snapshot.expenses);
   setDebts(snapshot.debts);
   setRefundTotal(snapshot.refundTotal);
   setNotice(tr("Data ya mwisho iliyohifadhiwa kwenye simu inaonyeshwa. Inatafuta taarifa mpya mtandaoni.","Showing the latest data saved on this device. Checking online for updates."));
  });
  supabase.rpc("get_shop_products",{p_shop_id:shopId})
   .then(({data,error}) => {
    if (!active) return;
    if (error) setNotice(tr("Imeshindikana kupakia bidhaa: ","Could not load products: ")+error.message);
    else { const mapped=(data ?? []).map((p:any) => ({id:p.id,name:p.name,sku:p.sku ?? "",unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(p.stock_quantity),reorderLevel:Number(p.reorder_level),active:p.active}));setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):""); }
    setCloudLoading(false);
   });
  Promise.all([
   supabase.rpc("get_shop_sales",{p_shop_id:shopId}),
   supabase.from("expenses").select("id,description,category,amount,expense_date,created_at").eq("shop_id",shopId).order("created_at",{ascending:false}),
   supabase.from("debts").select("id,customer_id,description,original_amount,balance,created_at,customers(name)").eq("shop_id",shopId).order("created_at",{ascending:false}),
   supabase.from("sale_refunds").select("sale_id,refund_total,created_at,sale_refund_items(sale_item_id,quantity)").eq("shop_id",shopId)
  ]).then(async([salesResult,expensesResult,debtsResult,refundsResult]) => {
   if(!active) return;
   const mappedSales:Sale[]|null=!salesResult.error&&salesResult.data?salesResult.data.map((r:any):Sale=>({id:r.id,receiptNumber:r.receipt_number,createdAt:r.created_at,lines:(r.sale_items??[]).map((x:any)=>({id:x.id,productId:x.product_id??"",productName:x.product_name_snapshot,quantity:Number(x.quantity),unitPrice:Number(x.unit_price),unitCost:x.unit_cost_snapshot==null?Number.NaN:Number(x.unit_cost_snapshot),lineTotal:Number(x.line_total)})),subtotal:Number(r.subtotal),discount:Number(r.discount),total:Number(r.total),amountPaid:Number(r.amount_paid),balance:Math.max(0,Number(r.total)-Number(r.amount_paid)),paymentMethod:r.payments?.[0]?.method??"cash",status:r.status==="refunded"?"refunded":r.status==="partially_paid"?"partially_paid":r.status==="voided"?"voided":"completed"})):null;
   const mappedExpenses=!expensesResult.error&&expensesResult.data?expensesResult.data.map((e:any)=>({id:e.id,description:e.description,category:e.category,amount:Number(e.amount),expenseDate:e.expense_date,createdAt:e.created_at})):null;
   const mappedDebts=!debtsResult.error&&debtsResult.data?debtsResult.data.map((d:any)=>({id:d.id,customerId:d.customer_id,customerName:d.customers?.[0]?.name??"Mteja",saleId:"manual",originalAmount:Number(d.original_amount),amountPaid:Number(d.original_amount)-Number(d.balance),balance:Number(d.balance),createdAt:d.created_at})):null;
   const mappedRefunds=!refundsResult.error&&refundsResult.data?refundsResult.data.reduce((sum:number,row:any)=>sum+Number(row.refund_total),0):null;
   // Read cost snapshots only through get_shop_sales, whose SECURITY DEFINER contract applies the business-role gate.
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
   if(mappedSales)setSales([...pending.map(item=>({...item.sale})),...mappedSales.filter(sale=>!pending.some(item=>item.sale.id===sale.id))]);
   if(mappedExpenses)setExpenses(mappedExpenses);
   if(mappedDebts)setDebts(mappedDebts);
   if(mappedRefunds!==null)setRefundTotal(mappedRefunds);
   if(mappedRefundRecords!==null){setRefunds(mappedRefundRecords);setRefundsLoaded(true);}else setRefundsLoaded(false);
   if(mappedSales&&mappedExpenses&&mappedDebts&&mappedRefunds!==null){
    await writeCachedBusinessSnapshot(shopId,userId,effectiveRole,{sales:mappedSales,expenses:mappedExpenses,debts:mappedDebts,refundTotal:mappedRefunds,cachedAt:new Date().toISOString()},effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"");
   }
  });
  return () => { active = false; };
 },[shopId,userId,effectiveRole,managerPermissions.join(","),isPlatformAdmin]);
 async function refreshProductsFromCloud() {
  if(!supabase||!shopId)return;
  const {data,error}=await supabase.rpc("get_shop_products",{p_shop_id:shopId});
  if(!error&&data){const mapped=data.map((p:any)=>({id:p.id,name:p.name,sku:p.sku??"",unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(p.stock_quantity),reorderLevel:Number(p.reorder_level),active:p.active}));setProducts(mapped);setHasShopProductCache(true);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"");}
 }
 function add(p:Product) { if(pendingCheckoutKey){setNotice(tr("Malizia au thibitisha mauzo yaliyosubiri kabla ya kubadilisha cart.","Complete or confirm the pending sale before changing the cart."));return;} setCart(current=>{const q=(current.find(x=>x.productId===p.id)?.quantity||0)+1;if(q>p.stockQuantity){setNotice(tr("Umefikia kikomo cha stock.","Stock limit reached."));return current;}return current.some(x=>x.productId===p.id)?current.map(x=>x.productId===p.id?{...x,quantity:q}:x):[...current,{productId:p.id,quantity:1}];});setNotice(p.name+tr(" imeongezwa kwenye kikapu."," added to cart.")); }
 async function exportReport(kind:"pdf"|"csv") {
  try {
   const labels={today:tr("Leo", "Today"), "7d":tr("Siku 7", "7 Days"), "30d":tr("Siku 30", "30 Days"), year:tr("Mwaka huu", "This Year"), all:tr("Tangu mwanzo", "All Time")};
   if(!refundsLoaded||reportRefundTotal===null){setNotice(tr("Historia kamili ya refunds haijapakiwa. Unganisha mtandao kisha ujaribu tena; sitatoa ripoti ya fedha isiyokamilika.","Complete refund history has not loaded. Connect to the internet and try again; an incomplete financial report will not be generated."));return;}
   const input={businessName:businessBrand.name?.trim()||"GUNX SMART BUSINESS",periodLabel:labels[reportRange],sales:reportSales,expenses:reportExpenses,refundTotal:reportRefundTotal,refunds:reportRefundRecords};
   if(kind==="pdf")await exportBusinessReportPdf(input);else await exportBusinessReportCsv(input);
   setNotice(kind==="pdf"?tr("Ripoti ya PDF imeandaliwa kwa kushirikishwa.","PDF report is ready to share."):tr("Ripoti ya CSV inayofunguka kwenye Excel imeandaliwa.","CSV report for Excel is ready."));
  }catch(error){setNotice(tr("Imeshindikana kutoa ripoti: ","Could not generate report: ")+(error instanceof Error?error.message:tr("Hitilafu isiyojulikana","Unknown error")));}
 }
 async function receiveStock(productId:string) {
  const quantity=Number(stockInAmount);
  if(!Number.isFinite(quantity)||quantity<=0){setNotice(tr("Weka kiasi cha stock kinachoingia.","Enter the incoming stock quantity."));return;}
  if(supabaseConfigured&&isConnected===false){setNotice(tr("Stock-in haiwezi kuthibitishwa bila mtandao. Hakuna mabadiliko yaliyofanywa.","Stock intake cannot be confirmed offline. No changes were made."));return;}
  if(supabaseConfigured){
   if(!supabase||!shopId){setNotice(tr("Hakuna duka lililounganishwa.","No business is connected."));return;}
   setCloudLoading(true);
   const {data,error}=await supabase.rpc("receive_stock",{p_shop_id:shopId,p_product_id:productId,p_quantity:quantity,p_note:"Stock received from app"});
   setCloudLoading(false);
   if(error){setNotice(tr("Stock haijaongezwa: ","Stock was not added: ")+error.message);return;}
   setProducts(v=>v.map(p=>p.id===productId?{...p,stockQuantity:Number(data)}:p));
   setNotice(tr("Stock imeongezwa. Salio jipya: ","Stock added. New balance: ")+data);return;
  }
  setProducts(v=>v.map(p=>p.id===productId?{...p,stockQuantity:p.stockQuantity+quantity}:p));
  setNotice(tr("Stock imeongezwa kwenye demo.","Stock added to demo data."));
 }
 async function addExpense() {
  const amount=Number(expenseAmount);
  if(!expenseName.trim()||!Number.isFinite(amount)||amount<=0){setNotice(tr("Weka jina la gharama na kiasi sahihi.","Enter an expense name and a valid amount."));return;}
  if(supabaseConfigured&&isConnected===false){setNotice(tr("Gharama haijahifadhiwa. Unganisha mtandao ili iandikwe kwenye database.","Expense was not saved. Connect to the internet to save it to the database."));return;}
  if(supabaseConfigured){
   if(!supabase||!shopId){setNotice(tr("Hakuna duka lililounganishwa.","No business is connected."));return;}
   setCloudLoading(true);
   const {data,error}=await supabase.from("expenses").insert({shop_id:shopId,description:expenseName.trim(),category:"General",amount}).select("id,description,category,amount,expense_date,created_at").single();
   setCloudLoading(false);
   if(error){setNotice(tr("Gharama haijahifadhiwa: ","Expense was not saved: ")+error.message);return;}
   setExpenses(v=>[{id:data.id,description:data.description,category:data.category,amount:Number(data.amount),expenseDate:data.expense_date,createdAt:data.created_at},...v]);
   setExpenseName("");setExpenseAmount("");setNotice(tr("Gharama imehifadhiwa kwenye database.","Expense saved to the database."));return;
  }
  const createdAt=new Date().toISOString();setExpenses(v=>[{id:"local-exp-"+Date.now(),description:expenseName.trim(),category:"General",amount,expenseDate:localDateKey(new Date()),createdAt},...v]);
  setExpenseName("");setExpenseAmount("");setNotice(tr("Gharama imeongezwa kwenye demo.","Expense added to demo data."));
 }
 async function addDebt() {
  const amount=Number(debtAmount);
  if(!debtorName.trim()||!Number.isFinite(amount)||amount<=0){setNotice(tr("Weka jina la mteja na deni sahihi.","Enter a customer name and a valid debt amount."));return;}
  if(supabaseConfigured&&isConnected===false){setNotice(tr("Deni halijahifadhiwa. Unganisha mtandao ili kuepuka deni kurudiwa.","Debt was not saved. Connect to the internet to avoid duplicate records."));return;}
  if(supabaseConfigured){
   if(!supabase||!shopId){setNotice(tr("Hakuna duka lililounganishwa.","No business is connected."));return;}
   setCloudLoading(true);
   const {data,error}=await supabase.rpc("create_manual_debt",{p_shop_id:shopId,p_customer_name:debtorName.trim(),p_amount:amount,p_description:null});
   setCloudLoading(false);
   if(error){setNotice(tr("Deni halijahifadhiwa: ","Debt was not saved: ")+error.message);return;}
   const {data:rows,error:loadError}=await supabase.from("debts").select("id,customer_id,description,original_amount,balance,created_at,customers(name)").eq("id",data).single();
   if(loadError||!rows){setNotice(tr("Deni limeundwa, lakini halikuweza kuonyeshwa. Fungua tena ukurasa.","Debt was created but could not be displayed. Reload the page."));return;}
   setDebts(v=>[{id:rows.id,customerId:rows.customer_id,customerName:rows.customers?.[0]?.name??debtorName.trim(),saleId:"manual",originalAmount:Number(rows.original_amount),amountPaid:0,balance:Number(rows.balance),createdAt:rows.created_at},...v]);
   setDebtorName("");setDebtAmount("");setNotice(tr("Deni limehifadhiwa kwenye database.","Debt saved to the database."));return;
  }
  setDebts(v=>[{id:"local-debt-"+Date.now(),customerId:"local-customer",customerName:debtorName.trim(),saleId:"manual",originalAmount:amount,amountPaid:0,balance:amount,createdAt:new Date().toISOString()},...v]);
  setDebtorName("");setDebtAmount("");setNotice(tr("Deni limehifadhiwa kwenye demo.","Debt saved to demo data."));
 }
 async function repayDebt(id:string) {
  const amount=Number(repaymentAmount);
  if(!Number.isFinite(amount)||amount<=0){setNotice(tr("Weka kiasi cha marejesho sahihi.","Enter a valid repayment amount."));return;}
  const debt=debts.find(d=>d.id===id);
  if(!debt||amount>debt.balance){setNotice(tr("Marejesho hayawezi kuzidi deni lililobaki.","Repayment cannot exceed the outstanding debt."));return;}
  if(supabaseConfigured&&isConnected===false){setNotice(tr("Marejesho hayajahifadhiwa. Unganisha mtandao kabla ya kurekodi malipo ya deni.","Repayment was not saved. Connect to the internet before recording the payment."));return;}
  if(supabaseConfigured){
   if(!supabase){setNotice(tr("Database haijaunganishwa.","Database is not connected."));return;}
   setCloudLoading(true);
   const {data,error}=await supabase.rpc("record_debt_payment",{p_debt_id:id,p_amount:amount,p_method:"cash",p_note:null});
   setCloudLoading(false);
   if(error){setNotice(tr("Marejesho hayajahifadhiwa: ","Repayment was not saved: ")+error.message);return;}
   setDebts(v=>v.map(d=>d.id===id?{...d,amountPaid:d.originalAmount-Number(data),balance:Number(data)}:d));
   setRepaymentAmount("");setNotice(tr("Marejesho yamehifadhiwa kwenye database. Salio: ","Repayment saved to database. Balance: ")+formatTZS(Number(data)));return;
  }
  setDebts(v=>v.map(d=>d.id===id?{...d,amountPaid:d.amountPaid+amount,balance:d.balance-amount}:d));
  setRepaymentAmount("");setNotice(tr("Marejesho yameandikwa kwenye demo.","Repayment recorded in demo data."));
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
  if(reason.length<3){setNotice(tr("Andika sababu ya kurejesha bidhaa (angalau herufi 3).","Enter a return reason (at least 3 characters)."));return;}
  if(sale.status!=="completed"||sale.amountPaid<sale.total){setNotice(tr("Marejesho yanaruhusiwa kwa mauzo yaliyolipwa kikamilifu pekee.","Returns are allowed only for fully paid sales."));return;}
  if(!sale.lines.length){setNotice(tr("Risiti haina bidhaa za kurejesha.","This receipt has no products eligible for return."));return;}
  const selected=sale.lines.map((line,index)=>({line,quantity:Number(refundQuantities[sale.id+":"+(line.id??line.productId+":"+index)]??"0")}))
   .filter(item=>Number.isFinite(item.quantity)&&item.quantity>0);
  if(!selected.length){setNotice(tr("Chagua bidhaa na kiasi cha kurejesha kwanza.","Select products and return quantities first."));return;}
  for(const item of selected){
   const remaining=item.line.quantity-returnedQuantity(sale,item.line);
   if(item.quantity>remaining){setNotice(tr("Kiasi cha ","The quantity for ")+item.line.productName+tr(" kinazidi kilichobaki kurejeshwa ("," exceeds the remaining returnable quantity (")+remaining+").");return;}
  }
  if(supabaseConfigured&&isConnected===false){setNotice(tr("Refund haijafanyika. Unganisha mtandao ili kuthibitisha marejesho na stock.","Refund was not processed. Connect to the internet to confirm the return and stock update."));return;}
  if(supabaseConfigured){
   if(selected.some(item=>!item.line.id)){setNotice(tr("Taarifa za bidhaa za risiti hazijakamilika; refund salama haiwezekani.","Receipt line details are incomplete; a safe refund cannot be processed."));return;}
   if(!supabase||!shopId){setNotice(tr("Hakuna duka lililounganishwa.","No business is connected."));return;}
   const key=refundKeys[sale.id]??makeIdempotencyKey();
   if(!refundKeys[sale.id])setRefundKeys(v=>({...v,[sale.id]:key}));
   setCloudLoading(true);setNotice(tr("Inathibitisha marejesho kwenye database...","Confirming returns in the database..."));
   const {data,error}=await supabase.rpc("refund_sale",{
    p_shop_id:shopId,p_sale_id:sale.id,p_idempotency_key:key,p_reason:reason,p_refund_method:"cash",
    p_items:selected.map(item=>({sale_item_id:item.line.id,quantity:item.quantity}))
   });
   setCloudLoading(false);
   if(error){setNotice(tr("Refund haijakamilika: ","Refund was not completed: ")+error.message);return;}
   const refunded=Array.isArray(data)?Number(data[0]?.refund_total):Number(data?.refund_total);
   const record:RefundRecord={saleId:sale.id,amount:refunded,createdAt:new Date().toISOString(),returnedCost:selected.reduce((sum,item)=>sum+item.line.unitCost*item.quantity,0),items:selected.map(item=>({saleItemId:item.line.id!,quantity:item.quantity,returnedCost:item.line.unitCost*item.quantity}))};
   setRefunds(v=>[...v,record]);setRefundTotal(v=>v+refunded);
   const fullyReturned=sale.lines.every(line=>returnedQuantity(sale,line)+selected.filter(item=>item.line.id===line.id).reduce((sum,item)=>sum+item.quantity,0)>=line.quantity);
   setSales(v=>v.map(item=>item.id===sale.id?{...item,status:fullyReturned?"refunded":"completed"}:item));
   setRefundKeys(v=>{const next={...v};delete next[sale.id];return next;});
   setRefundQuantities(v=>{const next={...v};sale.lines.forEach((line,index)=>delete next[sale.id+":"+(line.id??line.productId+":"+index)]);return next;});
   setRefundReason("");void refreshProductsFromCloud();
   setNotice(tr("Refund ya ","Refund for ")+selected.length+tr(" aina ya bidhaa imehifadhiwa. Kiasi: "," product types saved. Amount: ")+formatTZS(refunded||0)+tr(". Stock imesasishwa.",". Stock updated."));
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
  setRefundReason("");setNotice(tr("Demo refund imehifadhiwa. Kiasi: ","Demo refund saved. Amount: ")+formatTZS(amount)+tr(". Stock imesasishwa.",". Stock updated."));
 }
 async function retryPendingSale(key:string) {
  if(!shopId){setNotice(tr("Hakuna duka lililochaguliwa.","No business is selected."));return;}
  if(isConnected!==true){setNotice(tr("Unganisha intaneti kabla ya kujaribu tena.","Connect to the internet before retrying."));return;}
  const item=pendingOutbox.find(entry=>entry.idempotencyKey===key);
  if(!item||item.syncIssue==="PRICE_CHANGED"||item.syncIssue==="STOCK_CHANGED"){setNotice(tr("Mauzo haya yanahitaji ukaguzi wa mmiliki; retry ya moja kwa moja imezuiwa.","This sale requires owner review; automatic retry is blocked."));return;}
  const next=pendingOutbox.map(entry=>entry.idempotencyKey===key?{...entry,syncIssue:undefined}:entry);
  await writePendingSales(shopId,userId,effectiveRole,next);
  setPendingOutbox(next);
  setNotice(tr("Jaribio la kusawazisha limeanzishwa.","Sync retry has started."));
 }
 async function queueOfflineCheckout(key:string) {
  if(!shopId){setNotice(tr("Shop ID haipo; haiwezekani kuweka mauzo kwenye foleni.","Shop ID is missing; the sale cannot be queued."));return;}
  if(!hasShopProductCache){setNotice(tr("Hatujahifadhi orodha ya bidhaa ya duka hili kwenye simu. Unganisha intaneti kwanza ili kupakua bidhaa kabla ya kutumia POS offline.","This business product list is not saved on this device. Connect to the internet to download products before using offline POS."));return;}
  const lines=cart.map(line=>{const p=products.find(item=>item.id===line.productId);if(!p)throw new Error("Bidhaa haipo kwenye orodha ya ndani.");if(line.quantity>p.stockQuantity)throw new Error("Stock ya "+p.name+" haitoshi kulingana na cache ya mwisho.");return {productId:p.id,productName:p.name,quantity:line.quantity,unitPrice:p.sellingPrice,unitCost:p.costPrice,lineTotal:p.sellingPrice*line.quantity};});
  const total=lines.reduce((sum,line)=>sum+line.lineTotal,0);
  const sale:Sale={id:"pending-"+key,receiptNumber:"PENDING-"+key.slice(0,8).toUpperCase(),createdAt:new Date().toISOString(),lines,subtotal:total,discount:0,total,amountPaid:total,balance:0,paymentMethod:"cash",status:"pending_sync"};
  const item:PendingSale={shopId,idempotencyKey:key,items:cart.map(line=>({product_id:line.productId,quantity:line.quantity})),sale,queuedAt:new Date().toISOString()};
  const next=[...pendingOutbox.filter(entry=>entry.idempotencyKey!==key),item];
  await writePendingSales(shopId,userId,effectiveRole,next);
  setPendingOutbox(next);setSales(current=>[sale,...current]);
  setProducts(current=>current.map(p=>{const line=cart.find(x=>x.productId===p.id);return line?{...p,stockQuantity:Math.max(0,p.stockQuantity-line.quantity)}:p;}));
  setCart([]);setPendingCheckoutKey(null);
  setNotice(tr("Mauzo yamehifadhiwa kwenye simu bila mtandao. Yatasawazishwa mtandao utakaporudi; bado hayajathibitishwa na server.","Sale saved on this device while offline. It will sync when the connection returns; it is not yet confirmed by the server."));
  resetToHome();
 }
 async function checkout() {
  if(!cart.length){setNotice(tr("Ongeza bidhaa kabla ya kulipia.","Add a product before checkout."));return;}
  if (supabaseConfigured) {
   if(isConnected===false){try{await queueOfflineCheckout(pendingCheckoutKey??makeIdempotencyKey());}catch(e){setNotice(tr("Haikuweza kuhifadhi mauzo offline: ","Could not save sale offline: ")+(e instanceof Error?e.message:tr("hitilafu","error")));}return;}
   if (!shopId || !supabase) { setNotice(tr("Akaunti haijaunganishwa na duka. Ingia tena au unda duka.","Account is not linked to a business. Sign in again or create a business.")); return; }
   const key=pendingCheckoutKey ?? makeIdempotencyKey();
   if(!pendingCheckoutKey) setPendingCheckoutKey(key);
   setCloudLoading(true);setNotice(tr("Inatuma mauzo salama kwenye database...","Submitting sale securely to the database..."));
   try {
    const result=await submitCheckout({shopId,idempotencyKey:key,items:cart.map(x=>({product_id:x.productId,quantity:x.quantity})),paymentMethod:"cash"});
    setCart([]);setPendingCheckoutKey(null);
    const {data,error}=await supabase.rpc("get_shop_products",{p_shop_id:shopId});
    if(!error&&data){const mapped=data.map((p:any)=>({id:p.id,name:p.name,sku:p.sku??"",unit:p.unit,costPrice:Number(p.cost_price),sellingPrice:Number(p.selling_price),stockQuantity:Number(p.stock_quantity),reorderLevel:Number(p.reorder_level),active:p.active}));setProducts(mapped);void writeCachedProducts(shopId,userId,effectiveRole,mapped,effectiveRole==="manager"?managerPermissions.slice().sort().join(","):"");}
    setNotice(tr("Mauzo yamehifadhiwa: ","Sale saved: ")+result.receiptNumber+" · "+formatTZS(result.total));
    resetToHome();
   } catch(e) { const network=await NetInfo.fetch();if(!network.isConnected){try{await queueOfflineCheckout(key);}catch(queueError){setNotice(tr("Mtandao umekatika na mauzo hayajahifadhiwa offline: ","Connection lost and sale could not be saved offline: ")+(queueError instanceof Error?queueError.message:tr("hitilafu","error")));}}else{setNotice(tr("Mauzo hayajakamilika: ","Sale was not completed: ")+(e instanceof Error?e.message:tr("Hitilafu isiyojulikana","Unknown error"))+tr(". Hakikisha muamala haujakamilika kabla ya kujaribu tena.",". Verify that the transaction did not complete before retrying."));} }
   finally { setCloudLoading(false); }
   return;
  }
  if(!cart.length){setNotice(tr("Ongeza bidhaa kabla ya kulipia.","Add a product before checkout."));return;}
  const lines=cart.map(x=>{const p=products.find(y=>y.id===x.productId)!;return {productId:p.id,productName:p.name,quantity:x.quantity,unitPrice:p.sellingPrice,unitCost:p.costPrice,lineTotal:p.sellingPrice*x.quantity};});
  const total=lines.reduce((a,x)=>a+x.lineTotal,0);
  const sale:Sale={id:"local-"+Date.now(),receiptNumber:"DEMO-"+String(sales.length+1).padStart(4,"0"),createdAt:new Date().toISOString(),lines,subtotal:total,discount:0,total,amountPaid:total,balance:0,paymentMethod:"cash",status:"completed"};
  setSales(v=>[sale,...v]);setProducts(v=>v.map(p=>{const line=cart.find(x=>x.productId===p.id);return line?{...p,stockQuantity:p.stockQuantity-line.quantity}:p;}));setCart([]);setNotice(tr("Mauzo ya demo yamekamilika: ","Demo checkout completed: ")+sale.receiptNumber);resetToHome();
 }
 if (screen === "Owner" && isPlatformAdmin) {
  return (
   <SafeAreaView style={[s.adminSafe,darkMode&&{backgroundColor:"#081522"}]}>
    <StatusBar barStyle={darkMode?"light-content":"dark-content"} backgroundColor={darkMode?"#081522":"#FFFFFF"}/>
    <ScrollView style={[s.adminScroll,darkMode&&{backgroundColor:"#081522"}]} contentContainerStyle={[s.adminScrollContent,darkMode&&{backgroundColor:"#081522"}]}>
     <PlatformOwnerDashboard language={appLanguage} darkMode={darkMode} onToggleTheme={toggleTheme}/>
    </ScrollView>
   </SafeAreaView>
  );
 }
 const managerProfit=netProfit(sales,expenses,refunds);
 const ownerHome=screen==="Home"&&effectiveRole==="owner";
 return <SafeAreaView style={[s.safe,ownerHome&&{backgroundColor:"#FFFFFF"},darkMode&&{backgroundColor:"#081522"}]}><StatusBar barStyle={darkMode?"light-content":"dark-content"} backgroundColor={darkMode?"#081522":"#FFFFFF"}/>
  <View style={[s.header,ownerHome&&{backgroundColor:"#FFFFFF",paddingTop:6,paddingBottom:6,minHeight:44},darkMode&&{backgroundColor:"#081522"}]}>{!ownerHome&&<View style={s.businessBrandHeader}>{businessBrand.logo?<Image source={{uri:businessBrand.logo}} style={s.businessBrandLogo} resizeMode="contain"/>:<View style={s.businessBrandPlaceholder}><Text style={s.businessBrandCamera}>▣</Text><Text style={s.businessBrandAdd}>{tr("WEKA NEMBO YAKO","ADD YOUR LOGO")}</Text></View>}<Text numberOfLines={1} style={[s.businessBrandName,!darkMode&&{color:"#142D42"}]}>{businessBrand.name}</Text></View>}<Pressable accessibilityRole="button" accessibilityLabel={tr("Fungua mipangilio","Open settings")} onPress={()=>navigateTo("Settings")} style={[s.logoutButton,{right:142,backgroundColor:darkMode?"#173247":"#E8EEF5"}]}><Text style={[s.logoutText,{color:darkMode?"#F4F7FA":"#173247"}]}>⚙</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={darkMode?tr("Washa Light Mode", "Enable Light Mode"):tr("Washa Dark Mode", "Enable Dark Mode")} onPress={toggleTheme} style={[s.logoutButton,{right:76,backgroundColor:darkMode?"#173D36":"#E8EEF5"}]}><Text style={[s.logoutText,{color:darkMode?"#75E0B8":"#173247"}]}>{darkMode?"☀":"☾"}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={tr("Toka kwenye akaunti", "Sign out")} onPress={()=>void signOut()} style={s.logoutButton}><Text style={s.logoutText}>{tr("Toka","Sign out")}</Text></Pressable></View>
{showMore&&<View style={[s.morePanel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}>{visibleScreens.filter(x=>!["Home","POS","Stock"].includes(x)).map(x=><Pressable key={x} onPress={()=>navigateTo(x)} style={[s.moreItem,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.moreText,!darkMode&&{color:"#142D42"}]}>{x==="Settings"?tr("⚙ Mipangilio","⚙ Settings"):({Debts:tr("Madeni","Debts"),Expenses:tr("Gharama","Expenses"),Returns:tr("Marejesho","Returns"),Sync:"Offline Sync",Payments:tr("Malipo","Payments"),Reports:tr("Ripoti","Reports"),Staff:tr("Wafanyakazi","Staff"),Subscription:"Subscription",Owner:"Super Admin"} as Partial<Record<Screen,string>>)[x]??x}</Text></Pressable>)}</View>}
  <ScrollView contentContainerStyle={[s.content,darkMode&&{backgroundColor:"#081522"}]}>
    {screen==="Home"&&effectiveRole==="owner"&&<OwnerBusinessDashboard language={appLanguage} darkMode={darkMode} onToggleTheme={toggleTheme} shopId={shopId} sales={sales} products={products} expenses={expenses} debts={debts} refunds={refunds} refundsLoaded={refundsLoaded} pendingSales={pendingOutbox} notice={notice} online={isConnected} onNavigate={navigateTo}/>}
    {screen==="Home"&&effectiveRole!=="owner"&&<> 
     <View style={[s.profileHero,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.profileCopy}><Text style={s.eyebrow}>{tr("KARIBU TENA", "WELCOME BACK")}</Text><Text style={[s.heroTitle,!darkMode&&{color:"#142D42"}]}>{effectiveRole==="manager"?tr("Business Manager", "Meneja wa Biashara"):effectiveRole==="cashier"?tr("MHUDUMU WA MALIPO","CASHIER"):tr("Stockkeeper", "Mhifadhi wa Stock")}</Text><Text style={s.rolePill}>{effectiveRole.toUpperCase()}</Text></View><View style={s.profileAvatar}><Text style={s.avatarLetter}>{effectiveRole==="manager"?"M":effectiveRole==="cashier"?"C":"S"}</Text></View></View>
     {effectiveRole==="manager"&&<><View style={s.row}><Metric darkMode={darkMode} label={tr("MAUZO HALISI","NET SALES")} value={refundsLoaded?formatTZS(totalSales(sales,refundTotal)):tr("Inapakia", "Loading")}/><Metric darkMode={darkMode} label={tr("FAIDA HALISI (MAKADIRIO)*","EST. NET PROFIT*")} value={refundsLoaded?(managerProfit===null?tr("Haijapatikana", "Not available"):formatTZS(managerProfit)):tr("Inapakia", "Loading")}/></View><View style={s.row}><Metric darkMode={darkMode} label={tr("STOCK NDOGO", "LOW STOCK")} value={lowStock+" items"}/><Metric darkMode={darkMode} label={tr("IDADI YA MAUZO", "SALES COUNT")} value={String(countSales(sales))}/></View><View style={s.row}><Metric darkMode={darkMode} label={tr("MADENI YALIYOBAKI", "OUTSTANDING DEBTS")} value={formatTZS(outstandingDebt)}/><Metric darkMode={darkMode} label={tr("GHARAMA", "EXPENSES")} value={formatTZS(expenses.reduce((a,x)=>a+x.amount,0))}/></View></>}
     {effectiveRole==="cashier"&&<><View style={s.row}><Metric darkMode={darkMode} label={tr("MAUZO YAKO", "YOUR SALES")} value={formatTZS(totalSales(sales.filter(sale=>sale.status!=="refunded")))}/><Metric darkMode={darkMode} label={tr("IDADI YA RISITI", "RECEIPT COUNT")} value={String(countSales(sales.filter(sale=>sale.status!=="refunded")))}/></View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Takwimu hizi zinahusu mauzo yaliyohusishwa na akaunti yako pekee.", "These figures include only sales associated with your account.")}</Text></>}
     {effectiveRole==="stockkeeper"&&<><View style={s.row}><Metric darkMode={darkMode} label={tr("BIDHAA ZINAZOFUATILIWA", "TRACKED PRODUCTS")} value={String(products.filter(p=>p.active).length)}/><Metric darkMode={darkMode} label={tr("LOW STOCK", "STOCK NDOGO")} value={lowStock+" items"}/></View><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Una ruhusa ya kuona bidhaa na kupokea stock; taarifa za fedha hazionyeshwi.", "You can view products and receive stock; financial information is not displayed.")}</Text></>}
     <Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Zana za Usimamizi","Management Tools")}</Text><View style={s.actionGrid}>{(effectiveRole==="cashier"?[["＋",tr("New Sale", "Mauzo Mapya"),"POS"],["▤",tr("My Debts", "Madeni Yangu"),"Debts"],["⇄",tr("Sync Status", "Hali ya Usawazishaji"),"Sync"]]:effectiveRole==="stockkeeper"?[["▤",tr("Stock Check", "Ukaguzi wa Stock"),"Stock"],["⇄",tr("Sync Status", "Hali ya Usawazishaji"),"Sync"]]:[["▣",tr("Sales & POS", "Mauzo na POS"),"POS"],["▤",tr("Stock Inventory", "Hesabu ya Stock"),"Stock"],["♙",tr("Employees", "Wafanyakazi"),"Staff"],["▥",tr("Business Reports", "Ripoti za Biashara"),"Reports"]]).filter(item=>visibleScreens.includes(item[2] as Screen)).map(([icon,label,target])=><Pressable key={target} onPress={()=>navigateTo(target as Screen)} style={[s.actionTile,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.actionIcon}>{icon}</Text><Text style={[s.actionLabel,!darkMode&&{color:"#142D42"}]}>{label}</Text></Pressable>)}</View>
     <Text style={s.notice}>{isConnected===false?tr("HAUNA MTANDAO · ","OFFLINE · "):isConnected===true?tr("MTANDAONI · ","ONLINE · "):""}{pendingOutbox.length>0?pendingOutbox.length+" "+tr("mauzo yanasubiri kusawazishwa. ","sales are waiting to sync. " ):""}{notice}</Text>
    </>}
   {screen==="POS"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{tr("Sehemu ya Mauzo","Point of Sale")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? (cloudLoading ? tr("Inapakia bidhaa...", "Loading products...") : tr("Bidhaa za duka lako kutoka database.", "Your business products from the database.")) : tr("Tap a product to add it to the cart.", "Tap a product to add it to the cart.")}</Text>{products.filter(p=>p.active).map(p=><View key={p.id} style={[s.list,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{p.name}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{formatTZS(p.sellingPrice)} · {tr("Stock","Stock")}: {p.stockQuantity}</Text></View><Button label={tr("Add", "Ongeza")} quiet onPress={()=>add(p)}/></View>)}<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Kikapu","Cart")} ({cart.reduce((a,x)=>a+x.quantity,0)} {tr("bidhaa","items")})</Text>{cart.map(x=>{const p=products.find(y=>y.id===x.productId)!;return <Text key={x.productId} style={[s.muted,!darkMode&&{color:"#142D42"}]}>{p.name} × {x.quantity} — {formatTZS(p.sellingPrice*x.quantity)}</Text>;})}<Text style={s.total}>{tr("Jumla:","Total:")} {formatTZS(cartTotal)}</Text><Button label={supabaseConfigured ? tr("Kamilisha mauzo ya fedha taslimu", "Complete cash sale") : tr("Kamilisha mauzo ya majaribio", "Complete demo cash sale")} onPress={checkout}/><Button label={tr("Futa kikapu", "Clear cart")} quiet onPress={()=>setCart([])}/></View><Text style={s.notice}>{notice}</Text></>}
    {screen==="Stock"&&<>{(effectiveRole==="owner"||(effectiveRole==="manager"&&managerPermissions.includes("products.manage")))&&<ProductManagement language={appLanguage} darkMode={darkMode} shopId={shopId} onProductsChanged={()=>{void refreshProductsFromCloud();}}/>}<View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Pokea stock","Receive Stock")}</Text><TextInput value={stockInAmount} onChangeText={setStockInAmount} placeholder={tr("Kiasi cha stock kinachoingia", "Incoming stock quantity")} placeholderTextColor="#8194A5" keyboardType="decimal-pad" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/></View>{products.filter(p=>p.active).map(p=><View key={p.id} style={[s.list,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{p.name}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>SKU {p.sku} · {tr("Stock","Stock")} {p.stockQuantity} {p.unit}</Text></View><Button label={tr("＋ Stock in", "＋ Receive Stock")} quiet onPress={()=>receiveStock(p.id)}/></View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{tr("Stock in huhifadhiwa kupitia RPC salama na historia ya stock movement. ", "Stock intake is recorded through secure RPCs with a stock movement history. ")}{effectiveRole==="stockkeeper"?tr("Mabadiliko ya katalogi yanasimamiwa na mmiliki au meneja.", "Catalogue changes are managed by the owner or manager."):""}</Text></>}
   {screen==="Debts"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{tr("Kitabu cha Madeni","Debt Book")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Rekodi madeni ya wateja na malipo wanayorejesha.", "Record customer debts and their repayments.")}</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Ongeza deni jipya","Add New Debt")}</Text><TextInput value={debtorName} onChangeText={setDebtorName} placeholder={tr("Jina la mteja", "Customer name")} placeholderTextColor="#8194A5" style={s.field}/><TextInput value={debtAmount} onChangeText={setDebtAmount} placeholder={tr("Kiasi cha deni (TZS)", "Debt amount (TZS)")} placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Button label={supabaseConfigured ? tr("Hifadhi deni", "Save Debt") : tr("Hifadhi deni (demo)", "Save Debt (demo)")} onPress={addDebt}/></View><Metric darkMode={darkMode} label={tr("JUMLA YA MADENI YALIYOBAKI", "TOTAL OUTSTANDING DEBT")} value={formatTZS(outstandingDebt)}/>{debts.map(d=><View key={d.id} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{d.customerName}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Deni la awali: ", "Original debt: ")}{formatTZS(d.originalAmount)} · {tr("Amelipa: ", "Paid: ")}{formatTZS(d.amountPaid)}</Text><Text style={s.total}>{tr("Baki: ", "Balance: ")}{formatTZS(d.balance)}</Text>{d.balance>0&&<><TextInput value={repaymentAmount} onChangeText={setRepaymentAmount} placeholder={tr("Kiasi cha kurejesha (TZS)", "Repayment amount (TZS)")} placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Button label={tr("Rekodi marejesho", "Record Repayment")} quiet onPress={()=>repayDebt(d.id)}/></>}</View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? tr("Madeni na marejesho huhifadhiwa kwenye database ya duka.", "Debts and repayments are saved in the business database.") : tr("Data hii ni ya majaribio kwenye kumbukumbu ya muda ya app; bado haisawazishwi na database.", "This is temporary app data and is not synced to the database.")}</Text></>}
   {screen==="Expenses"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{tr("Gharama za Biashara","Business Expenses")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Andika gharama ili ionekane kwenye makadirio ya faida.", "Record expenses so they are included in estimated profit.")}</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Ongeza gharama","Add Expense")}</Text><TextInput value={expenseName} onChangeText={setExpenseName} placeholder={tr("Mfano: Usafiri, kodi, umeme", "Example: Transport, rent, electricity")} placeholderTextColor="#8194A5" style={s.field}/><TextInput value={expenseAmount} onChangeText={setExpenseAmount} placeholder={tr("Kiasi (TZS)", "Amount (TZS)")} placeholderTextColor="#8194A5" keyboardType="numeric" style={s.field}/><Button label={supabaseConfigured ? tr("Hifadhi gharama", "Save Expense") : tr("Hifadhi gharama (demo)", "Save Expense (demo)")} onPress={addExpense}/></View><Metric darkMode={darkMode} label={tr("JUMLA YA GHARAMA", "TOTAL EXPENSES")} value={formatTZS(expenses.reduce((a,x)=>a+x.amount,0))}/>{expenses.map(e=><View key={e.id} style={[s.list,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><View style={s.flex}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{e.description}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date((e.expenseDate??e.createdAt).slice(0,10)+"T00:00:00").toLocaleDateString(appLanguage==="sw"?"sw-TZ":"en-GB")}</Text></View><Text style={s.stock}>{formatTZS(e.amount)}</Text></View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? tr("Gharama hizi zimehifadhiwa kwenye database ya duka.", "These expenses are saved in the business database.") : tr("Gharama zinawekwa kwenye demo tu; data haitadumu baada ya app kufungwa.", "Expenses are only stored in demo memory and will not persist after the app closes.")}</Text></>}
   {screen==="Returns"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{tr("Marejesho na Refunds","Returns & Refunds")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Chagua bidhaa na kiasi kinachorejeshwa. Mfumo huzuia kurejesha idadi iliyokwisha rudishwa na husasisha stock baada ya uthibitisho.", "Select the products and quantities to return. The system prevents returning quantities already refunded and updates stock after confirmation.")}</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Sababu ya kurejesha","Reason for Return")}</Text><TextInput value={refundReason} onChangeText={setRefundReason} placeholder={tr("Mfano: Bidhaa imeharibika / mteja amerejesha", "Example: Product damaged / customer returned it")} placeholderTextColor="#8194A5" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{tr("Kwa sasa marejesho yanaruhusiwa kwa mauzo yaliyolipwa kikamilifu. Njia ya refund inayotumika ni cash.", "Currently, returns are allowed only for fully paid sales. Refunds are issued in cash.")}</Text></View>{sales.filter(sale=>sale.status==="completed"&&sale.amountPaid>=sale.total&&sale.lines.some(line=>line.quantity-returnedQuantity(sale,line)>0)).map(sale=><View key={sale.id} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{tr("Risiti ","Receipt ")}{sale.receiptNumber}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date(sale.createdAt).toLocaleString(appLanguage==="sw"?"sw-TZ":"en-GB")} · {sale.lines.length} {tr("bidhaa","items")}</Text>{sale.lines.map((line,index)=>{const key=sale.id+":"+(line.id??line.productId+":"+index);const returned=returnedQuantity(sale,line);const remaining=Math.max(0,line.quantity-returned);return <View key={key} style={{marginTop:10,padding:10,borderWidth:1,borderColor:darkMode?"#2B4B61":"#CBD5E1",borderRadius:10}}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{line.productName}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Iliuzwa: ", "Sold: ")}{line.quantity} · {tr("Zilizorejeshwa: ", "Returned: ")}{returned} · {tr("Zilizobaki: ", "Remaining: ")}{remaining}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Bei ya kipande: ", "Unit price: ")}{formatTZS(line.unitPrice)}</Text>{remaining>0&&<TextInput value={refundQuantities[key]??""} onChangeText={value=>setRefundQuantities(v=>({...v,[key]:value.replace(/[^0-9.]/g,"")}))} placeholder={tr("Idadi ya kurejesha (max ", "Return quantity (max ")+remaining+")"} placeholderTextColor="#8194A5" keyboardType="decimal-pad" style={[s.field,!darkMode&&{backgroundColor:"#FFFFFF",borderColor:"#CBD5E1",color:"#142D42"}]}/>}</View>})}<Text style={s.total}>{tr("Thamani ya risiti: ", "Receipt total: ")}{formatTZS(sale.total)}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Makadirio ya kiasi cha kurejeshwa: ", "Estimated refund amount: ")}{estimateSelectedRefund(sale)===null?"—":formatTZS(estimateSelectedRefund(sale)!)}</Text><Button label={supabaseConfigured?tr("Thibitisha marejesho yaliyochaguliwa", "Confirm Selected Returns"):tr("Rejesha bidhaa zilizochaguliwa (demo)", "Return Selected Products (demo)")} quiet onPress={()=>refundSale(sale)}/></View>)}{sales.filter(sale=>sale.status==="refunded").length>0&&<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{tr("Risiti ","Receipt ")}zilizorejeshwa kikamilifu: {sales.filter(sale=>sale.status==="refunded").length}</Text>}</>}
   {screen==="Sync"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{tr("Ukaguzi wa Usawazishaji","Offline Sync Review")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Mauzo yaliyohifadhiwa kwenye simu lakini bado hayajathibitishwa na server. Usifute rekodi hizi kama fedha tayari zimepokelewa.", "Sales saved on this device but not yet confirmed by the server. Do not delete these records if payment has already been received.")}</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Metric darkMode={darkMode} label={tr("MAUZO YANAYOSUBIRI", "PENDING SALES")} value={String(pendingOutbox.length)}/><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Hali ya mtandao: ", "Network status: ")}{isConnected===true?"ONLINE":isConnected===false?"OFFLINE":tr("INAKAGUA", "CHECKING")}</Text></View>{pendingOutbox.length===0?<Text style={s.notice}>{tr("Hakuna mauzo yanayosubiri kusawazishwa.", "No sales are waiting to sync.")}</Text>:pendingOutbox.map(item=><View key={item.idempotencyKey} style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>{item.sale.receiptNumber}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{new Date(item.queuedAt).toLocaleString(appLanguage==="sw"?"sw-TZ":"en-GB")} · {item.items.length} {tr("bidhaa","items")}</Text>{item.sale.lines.map((line,index)=><Text key={line.productId+index} style={[s.muted,!darkMode&&{color:"#142D42"}]}>{line.productName} × {line.quantity} · {formatTZS(line.lineTotal)}</Text>)}<Text style={s.total}>{formatTZS(item.sale.total)}</Text><Text style={s.notice}>{item.syncIssue==="PRICE_CHANGED"?tr("Bei ya server imebadilika. Muamala umefungwa kwa ukaguzi wa mmiliki; thibitisha bei na mteja kabla ya kuamua hatua inayofuata.", "The server price has changed. This transaction is locked for owner review; verify the price with the customer before proceeding."):item.syncIssue==="STOCK_CHANGED"?tr("Stock ya server haitoshi. Kagua stock na uthibitishe kama mauzo yalifanyika kabla ya kuendelea.", "Server stock is insufficient. Check stock and confirm whether the sale took place before proceeding."):item.syncIssue==="SYNC_FAILED"?tr("Server haikupokea muamala. Jaribu tena baada ya kuthibitisha intaneti na hali ya database.", "The server did not receive the transaction. Retry after checking the internet and database status."):tr("Inasubiri kusawazishwa; bado si mauzo yaliyothibitishwa.", "Waiting to sync; this is not yet a confirmed sale.")}</Text>{(!item.syncIssue||item.syncIssue==="SYNC_FAILED")&&<Button label={tr("Jaribu kusawazisha tena", "Retry Sync")} quiet onPress={()=>retryPendingSale(item.idempotencyKey)}/>}</View>)}<Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{tr("Bei au stock ikibadilika, app haibadilishi bei kimyakimya wala haifuti mauzo. Mmiliki anapaswa kulinganisha risiti ya mteja na rekodi za server kabla ya kuchukua hatua.", "If the price or stock changes, the app does not silently change prices or delete sales. The owner should compare the customer receipt with server records before taking action.")}</Text></>}
   {screen==="Payments"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{tr("Maelekezo ya Malipo","Payment Instructions")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Manual payment details supplied by the business owner. Confirm the recipient and amount before sending.", "Manual payment details supplied by the business owner. Confirm the recipient and amount before sending.")}</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.eyebrow}>HALOPESA</Text><Text style={s.paymentNumber}>0621665181</Text><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>REORNADA BINARY RHESPICIOUS</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Tumia namba hii kwa malipo ya HaloPesa.", "Use this number for HaloPesa payments.")}</Text></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={s.eyebrow}>M-PESA</Text><Text style={s.paymentNumber}>0797665181</Text><Text style={[s.item,!darkMode&&{color:"#142D42"}]}>ELIAS PAUL MARWA</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Tumia namba hii kwa malipo ya M-Pesa.", "Use this number for M-Pesa payments.")}</Text></View><Text style={s.notice}>{tr("MUHIMU: Haya ni maelekezo ya malipo ya mkono pekee. Uhakiki wa malipo ndani ya app, kuwashwa kiotomatiki kwa Pro na miunganisho ya API za watoa huduma bado havijaunganishwa. Usithibitishe malipo kwa kutegemea picha ya skrini au ujumbe wa mteja pekee.", "IMPORTANT: These are manual payment instructions only. In-app payment verification, automatic Pro activation, and provider API callbacks are not connected yet. Never mark a payment as successful based only on a screenshot or customer message.")}</Text></>}
   {screen==="Reports"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{tr("Ripoti za Biashara", "Business Reports")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{supabaseConfigured ? tr("Muhtasari wa miamala iliyopakiwa kutoka database ya duka.", "Summary of transactions loaded from the business database.") : tr("Muhtasari wa data ya majaribio pekee.", "Summary of demo data only.")}</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Chagua kipindi","Select Period")}</Text><View style={s.row}>{([{id:"today",label:tr("Leo", "Today")},{id:"7d",label:tr("Siku 7", "7 Days")},{id:"30d",label:tr("Siku 30", "30 Days")}] as const).map(option=><Pressable key={option.id} onPress={()=>setReportRange(option.id)} style={[s.navItem,reportRange===option.id&&s.navOn]}><Text style={[s.navText,reportRange===option.id&&s.navTextOn]}>{option.label}</Text></Pressable>)}</View><View style={s.row}>{([{id:"year",label:tr("Mwaka huu", "This Year")},{id:"all",label:tr("Tangu mwanzo", "All Time")}] as const).map(option=><Pressable key={option.id} onPress={()=>setReportRange(option.id)} style={[s.navItem,reportRange===option.id&&s.navOn]}><Text style={[s.navText,reportRange===option.id&&s.navTextOn]}>{option.label}</Text></Pressable>)}</View></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Pakua / Shiriki Ripoti","Download / Share Report")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("PDF kwa ripoti rasmi, au CSV inayofunguka kwenye Microsoft Excel na programu nyingine za spreadsheet.", "PDF for official reports, or CSV files that open in Microsoft Excel and other spreadsheet applications.")}</Text><View style={s.row}><View style={s.flex}><Button label={tr("Tengeneza PDF", "Create PDF")} onPress={()=>exportReport("pdf")}/></View><View style={s.flex}><Button label={tr("Export Excel (CSV)", "Export Excel (CSV)")} quiet onPress={()=>exportReport("csv")}/></View></View></View><Metric darkMode={darkMode} label={tr("MAUZO BAADA YA REFUNDS", "NET SALES AFTER REFUNDS")} value={reportRefundTotal===null?tr("Haijapatikana", "Not available"):formatTZS(reportSalesValue)}/><Metric darkMode={darkMode} label={tr("IDADI YA MAUZO", "SALES COUNT")} value={String(countSales(reportSales))}/><Metric darkMode={darkMode} label={tr("REFUNDS ZA KIPINDI", "PERIOD REFUNDS")} value={reportRefundTotal===null?tr("Haijapatikana", "Not available"):formatTZS(reportRefundTotal)}/><Metric darkMode={darkMode} label={tr("GHARAMA ZA KIPINDI", "PERIOD EXPENSES")} value={formatTZS(reportExpenseValue)}/><Metric darkMode={darkMode} label={tr("FAIDA HALISI YA MAKADIRIO", "ESTIMATED NET PROFIT")} value={reportProfit===null?tr("Haijapatikana", "Not available"):formatTZS(reportProfit)}/><Text style={[s.foot,!darkMode&&{color:"#142D42"}]}>{tr("Ripoti inachuja mauzo kwa tarehe ya muamala, gharama kwa tarehe ya gharama, na refunds kwa tarehe ya kurejesha. Mauzo yanayosubiri sync hayahesabiwi. Faida ni makadirio kabla ya kodi na gharama ambazo hazijaingizwa.", "Reports filter sales by transaction date, expenses by expense date, and refunds by return date. Pending sync sales are excluded. Profit is estimated before taxes and expenses not entered in the system.")}</Text></>}
     {screen==="Settings"&&<><Text style={[s.pageTitle,!darkMode&&{color:"#142D42"}]}>{tr("Mipangilio","Settings")}</Text><Text style={[s.muted,!darkMode&&{color:"#142D42"}]}>{tr("Chagua lugha utakayotumia kwenye programu ya GUNX SMART BUSINESS.","Choose the language used in the GUNX SMART BUSINESS app.")}</Text><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Lugha ya programu","App language")}</Text><Pressable accessibilityRole="button" accessibilityState={{selected:appLanguage==="sw"}} onPress={()=>setAppLanguage("sw")} style={[s.languageOption,appLanguage==="sw"&&s.languageOptionActive,!darkMode&&{backgroundColor:appLanguage==="sw"?"#E0F2EA":"#FFFFFF",borderColor:appLanguage==="sw"?"#159A70":"#DCE5EC"}]}><View style={s.flex}><Text style={[s.languageTitle,!darkMode&&{color:"#142D42"}]}>Kiswahili</Text><Text style={[s.languageHint,!darkMode&&{color:"#475569"}]}>{tr("Lugha ya Kiswahili","Swahili language")}</Text></View><Text style={s.languageCheck}>{appLanguage==="sw"?"✓":""}</Text></Pressable><Pressable accessibilityRole="button" accessibilityState={{selected:appLanguage==="en"}} onPress={()=>setAppLanguage("en")} style={[s.languageOption,appLanguage==="en"&&s.languageOptionActive,!darkMode&&{backgroundColor:appLanguage==="en"?"#E0F2EA":"#FFFFFF",borderColor:appLanguage==="en"?"#159A70":"#DCE5EC"}]}><View style={s.flex}><Text style={[s.languageTitle,!darkMode&&{color:"#142D42"}]}>English</Text><Text style={[s.languageHint,!darkMode&&{color:"#475569"}]}>English language</Text></View><Text style={s.languageCheck}>{appLanguage==="en"?"✓":""}</Text></Pressable><Text style={[s.muted,!darkMode&&{color:"#475569"}]}>{tr("Chaguo lako litahifadhiwa kwenye simu na kutumika app itakapofunguliwa tena.","Your choice is saved on this device and restored when you reopen the app.")}</Text></View><View style={[s.panel,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}><Text style={[s.heading,!darkMode&&{color:"#142D42"}]}>{tr("Muonekano","Appearance")}</Text><Pressable onPress={toggleTheme} style={s.languageOption}><Text style={s.languageTitle}>{darkMode?tr("Hali ya giza imewashwa","Dark mode is on"):tr("Hali ya mwanga imewashwa","Light mode is on")}</Text><Text style={s.languageCheck}>☼</Text></Pressable></View></>}
   {screen==="Owner"&&isPlatformAdmin&&<PlatformOwnerDashboard language={appLanguage} onLanguageChange={setAppLanguage} darkMode={darkMode} onToggleTheme={toggleTheme}/>}
     {screen==="Staff"&&effectiveRole==="owner"&&<StaffManagement language={appLanguage} darkMode={darkMode}/>}
     {screen==="Subscription"&&effectiveRole==="owner"&&<SubscriptionManagement language={appLanguage} darkMode={darkMode}/>}
  </ScrollView>
  <View style={[s.bottomNav,!darkMode&&{backgroundColor:"#F1F5F9",borderColor:"#DCE5EC"}]}>{[["⌂",tr("Mwanzo","Home")],["▣","POS"],["▤",tr("Stock","Stock")],["☰",tr("Zaidi","More")]].filter(([icon,label])=>label===tr("Zaidi","More")||visibleScreens.includes(({Mwanzo:"Home",Home:"Home",POS:"POS",Stock:"Stock"} as Record<string,string>)[label] as Screen)).map(([icon,label])=><Pressable key={label} onPress={()=>label===tr("Zaidi","More")?setShowMore(v=>!v):navigateTo(({Mwanzo:"Home",Home:"Home",POS:"POS",Stock:"Stock"} as Record<string,Screen>)[label])} style={s.bottomItem}><Text style={[s.bottomIcon,(label===tr("Zaidi","More")?showMore:screen===({Mwanzo:"Home",Home:"Home",POS:"POS",Stock:"Stock"} as Record<string,Screen>)[label])&&s.bottomActive]}>{icon}</Text><Text style={[s.bottomLabel,(label===tr("Zaidi","More")?showMore:screen===({Mwanzo:"Home",Home:"Home",POS:"POS",Stock:"Stock"} as Record<string,Screen>)[label])&&s.bottomActive]}>{label}</Text></Pressable>)}</View>
 </SafeAreaView>;
}
const s=StyleSheet.create({
 adminSafe:{flex:1,width:"100%",backgroundColor:"#FFFFFF"},adminScroll:{flex:1,width:"100%",backgroundColor:"#FFFFFF"},adminScrollContent:{flexGrow:1,width:"100%",backgroundColor:"#FFFFFF"}, safe:{flex:1,backgroundColor:"#081522"},profileHero:{padding:18,backgroundColor:"#102438",borderRadius:17,borderWidth:1,borderColor:"#1D3A50",marginBottom:12,flexDirection:"row",alignItems:"center",justifyContent:"space-between"},profileCopy:{flex:1},rolePill:{alignSelf:"flex-start",overflow:"hidden",color:"#75E0B8",backgroundColor:"#173D36",paddingHorizontal:10,paddingVertical:5,borderRadius:20,fontSize:9,fontWeight:"900",marginTop:8},profileAvatar:{width:54,height:54,borderRadius:27,backgroundColor:"#174A40",borderWidth:2,borderColor:"#D7B56D",alignItems:"center",justifyContent:"center"},avatarLetter:{color:"#F2D99F",fontSize:22,fontWeight:"900"},actionGrid:{flexDirection:"row",flexWrap:"wrap",gap:10,marginTop:8},actionTile:{width:"47.8%",minHeight:126,backgroundColor:"#102438",borderWidth:1,borderColor:"#1D3A50",borderRadius:12,padding:11,justifyContent:"center"},actionIcon:{fontSize:70,color:"#D7B56D",fontWeight:"900",marginBottom:8},actionLabel:{color:"#F4F7FA",fontWeight:"800",fontSize:16},languageOption:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",padding:14,borderRadius:11,borderWidth:1,borderColor:"#2B4B61",backgroundColor:"#0B1B2A",marginTop:9},languageOptionActive:{borderColor:"#43C99A",backgroundColor:"#173D36"},languageTitle:{color:"#F4F7FA",fontSize:15,fontWeight:"900"},languageHint:{color:"#C1CED8",fontSize:12,marginTop:4},languageCheck:{color:"#43C99A",fontSize:22,fontWeight:"900"},morePanel:{marginHorizontal:14,marginTop:8,padding:10,backgroundColor:"#102438",borderColor:"#D7B56D",borderWidth:1,borderRadius:13,flexDirection:"row",flexWrap:"wrap",gap:8},moreItem:{backgroundColor:"#173247",paddingHorizontal:13,paddingVertical:10,borderRadius:9},moreText:{color:"#F4F7FA",fontSize:11,fontWeight:"800"},bottomNav:{flexDirection:"row",justifyContent:"space-around",alignItems:"center",backgroundColor:"#0D2030",borderTopWidth:1,borderTopColor:"#24445A",paddingTop:8,paddingBottom:8},bottomItem:{flex:1,alignItems:"center",gap:3},bottomIcon:{fontSize:50,color:"#C1CED8",fontWeight:"800"},bottomLabel:{fontSize:13,color:"#C1CED8",fontWeight:"800"},bottomActive:{color:"#75E0B8"},header:{paddingTop:12,paddingBottom:14,paddingHorizontal:17,alignItems:"center",justifyContent:"center"},businessBrandHeader:{width:"100%",alignItems:"center",justifyContent:"center",gap:5,minHeight:104},businessBrandLogo:{width:220,height:78},businessBrandPlaceholder:{width:"100%",height:78,borderWidth:1.5,borderStyle:"dashed",borderColor:"#64748B",borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:"#F8FAFC"},businessBrandCamera:{fontSize:56,color:"#64748B",fontWeight:"900"},businessBrandAdd:{fontSize:11,color:"#0B1F4A",fontWeight:"900",letterSpacing:1},businessBrandName:{color:"#FFFFFF",fontSize:18,fontWeight:"900",maxWidth:"78%"},eyebrow:{color:"#43C99A",fontSize:10,fontWeight:"800",letterSpacing:1.5},brand:{color:"#F4F7FA",fontSize:19,fontWeight:"900"},gold:{color:"#D7B56D"},logoImage:{width:400,height:250,alignSelf:"center",marginBottom:5,backgroundColor:"transparent"},logoutButton:{position:"absolute",right:12,top:10,backgroundColor:"#173D36",borderWidth:1,borderColor:"#43C99A",paddingHorizontal:13,paddingVertical:9,borderRadius:10},logoutText:{color:"#75E0B8",fontSize:12,fontWeight:"900"},headerText:{alignItems:"center"},dashboardGrid:{flexDirection:"row",flexWrap:"wrap",gap:9,paddingHorizontal:14,paddingTop:10,paddingBottom:6,maxWidth:900,width:"100%",alignSelf:"center"},dashboardTile:{width:"31.5%",minHeight:116,backgroundColor:"#102438",borderColor:"#1D3A50",borderWidth:1,borderRadius:11,padding:8,justifyContent:"center"},dashboardTileOn:{backgroundColor:"#153B36",borderColor:"#D7B56D",borderWidth:1.5},tileIcon:{color:"#D7B56D",fontSize:66,fontWeight:"900",marginBottom:6},tileIconOn:{color:"#75E0B8"},tileLabel:{color:"#F4F7FA",fontSize:15,fontWeight:"900"},tileLabelOn:{color:"#FFFFFF"},tileHint:{color:"#91A4B5",fontSize:11,marginTop:3},navItem:{paddingHorizontal:16,paddingVertical:11,alignItems:"center",backgroundColor:"#102438",borderRadius:11},field:{backgroundColor:"#0B1B2A",borderWidth:1,borderColor:"#2B4B61",borderRadius:9,color:"#F4F7FA",paddingHorizontal:12,paddingVertical:11,marginTop:9,fontSize:13},paymentNumber:{color:"#F2D99F",fontSize:25,fontWeight:"900",letterSpacing:1,marginTop:9,marginBottom:6},navOn:{backgroundColor:"#174A40",borderWidth:1,borderColor:"#43C99A"},navText:{color:"#C1CED8",fontSize:13,fontWeight:"800"},navTextOn:{color:"#75E0B8"},content:{padding:16,paddingBottom:40,maxWidth:900,width:"100%",alignSelf:"center"},hero:{padding:20,backgroundColor:"#102438",borderRadius:17,borderWidth:1,borderColor:"#1D3A50",marginBottom:12},heroTitle:{color:"#FFF",fontSize:25,fontWeight:"900",marginTop:8},muted:{color:"#C1CED8",fontSize:14,lineHeight:21,marginTop:5},row:{flexDirection:"row",gap:10,marginBottom:10},flex:{flex:1},metric:{flex:1,minHeight:72,padding:10,backgroundColor:"#102438",borderRadius:14,borderWidth:1,borderColor:"#1D3A50",marginBottom:9,justifyContent:"center"},label:{color:"#C1CED8",fontSize:14,fontWeight:"900"},value:{color:"#F4F7FA",fontSize:21,fontWeight:"900",marginTop:8},heading:{color:"#FFF",fontSize:17,fontWeight:"800",marginTop:12,marginBottom:8},pageTitle:{color:"#FFF",fontSize:24,fontWeight:"900"},button:{backgroundColor:"#16785C",padding:13,borderRadius:11,alignItems:"center",justifyContent:"center",marginTop:7},quiet:{backgroundColor:"#173247",borderWidth:1,borderColor:"#2B4B61"},buttonText:{color:"#F5FFFA",fontSize:12,fontWeight:"800"},notice:{color:"#75E0B8",backgroundColor:"#102D2C",padding:12,borderRadius:10,fontSize:12,marginTop:14},foot:{color:"#B7C5D0",fontSize:13,lineHeight:20,marginTop:16},list:{flexDirection:"row",alignItems:"center",gap:10,padding:13,backgroundColor:"#102438",borderWidth:1,borderColor:"#1D3A50",borderRadius:13,marginTop:9},item:{color:"#F4F7FA",fontSize:15,fontWeight:"800"},stock:{color:"#75E0B8",fontWeight:"900",backgroundColor:"#173D36",padding:7,borderRadius:8,fontSize:13},panel:{backgroundColor:"#102438",borderWidth:1,borderColor:"#1D3A50",padding:14,borderRadius:14,marginTop:15},total:{color:"#F2D99F",fontSize:18,fontWeight:"900",marginTop:14}
});


export default function App() { return <LanguageProvider><AuthGate><Dashboard /></AuthGate></LanguageProvider>; }
