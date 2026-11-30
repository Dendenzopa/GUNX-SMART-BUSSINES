import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, Pressable, Text, TextInput, View, StyleSheet } from "react-native";
import type { Product, Sale, Expense, DebtEntry } from "../domain/types";
import { formatTZS } from "../domain/money";

type Props = {
  businessMode?: "general_business" | "pharmacy";
  language: "SW" | "EN";
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  debts: DebtEntry[];
  cart: { productId: string; quantity: number }[];
  online: boolean | null;
  pendingSales: number;
  notice: string;
  onAdd: (product: Product) => void;
  onClearCart: () => void;
  onCheckout: () => void;
  onNavigate: (screen: "Stock" | "Expenses" | "Reports") => void;
};
export default function PosDashboard(p: Props) {
  const [range, setRange] = useState<"week" | "month" | "year">("week");
  const [search, setSearch] = useState("");
  const fade = useRef(new Animated.Value(0)).current;
  const counter = useRef(new Animated.Value(0)).current;
  const [displayTotal, setDisplayTotal] = useState(0);
  useEffect(() => { Animated.timing(fade,{toValue:1,duration:360,useNativeDriver:true}).start(); return () => fade.setValue(0); },[fade]);
  const sw = p.language === "SW";
  const pharmacyMode = p.businessMode === "pharmacy";
  const t = (a: string, b: string) => sw ? a : b;
  const todayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const today = todayKey(new Date());
  const yesterdayDate = new Date(); yesterdayDate.setDate(yesterdayDate.getDate()-1);
  const yesterday = todayKey(yesterdayDate);
  const todaySales = p.sales.filter(s => todayKey(new Date(s.createdAt)) === today && s.status === "completed");
  const yesterdaySales = p.sales.filter(s => todayKey(new Date(s.createdAt)) === yesterday && s.status === "completed");
  const todayTotal = todaySales.reduce((sum,s) => sum+s.total,0);
  useEffect(() => { counter.setValue(0); const listener=counter.addListener(({value})=>setDisplayTotal(Math.round(value))); Animated.timing(counter,{toValue:todayTotal,duration:750,useNativeDriver:false}).start(); return () => counter.removeListener(listener); },[counter,todayTotal]);
  const yesterdayTotal = yesterdaySales.reduce((sum,s) => sum+s.total,0);
  const change = yesterdayTotal ? ((todayTotal-yesterdayTotal)/yesterdayTotal)*100 : null;
  const todayExpenses = p.expenses.filter(e => (e.expenseDate ?? e.createdAt).slice(0,10) === today).reduce((sum,e)=>sum+e.amount,0);
  const profit = todaySales.reduce((sum,s)=>sum+s.lines.reduce((v,l)=>v+(l.unitPrice-l.unitCost)*l.quantity,0),0)-todayExpenses;
  const lowStock = p.products.filter(x=>x.active && x.stockQuantity<=x.reorderLevel);
  const debt = p.debts.reduce((sum,d)=>sum+d.balance,0);
  const topProducts = useMemo(() => {
    const map = new Map<string,{id:string;name:string;qty:number}>();
    p.sales.filter(s=>s.status==="completed").forEach(s=>s.lines.forEach(l=>{
      const v=map.get(l.productId)??{id:l.productId,name:l.productName,qty:0};v.qty+=l.quantity;map.set(l.productId,v);
    }));
    return [...map.values()].sort((a,b)=>b.qty-a.qty).slice(0,5);
  },[p.sales]);
  const chart = useMemo(() => {
    const count=range==="week"?7:range==="month"?30:12;
    return Array.from({length:count},(_,i)=>{
      const d=new Date();
      if(range==="year"){d.setDate(1);d.setMonth(d.getMonth()-(count-1-i));}
      else d.setDate(d.getDate()-(count-1-i));
      const key=range==="year"?todayKey(d).slice(0,7):todayKey(d);
      const value=p.sales.filter(s=>s.status==="completed"&&(range==="year"?s.createdAt.slice(0,7)===key:todayKey(new Date(s.createdAt))===key)).reduce((sum,s)=>sum+s.total,0);
      return {label:range==="year"?d.toLocaleDateString(sw?"sw-TZ":"en-US",{month:"short"}):d.toLocaleDateString(sw?"sw-TZ":"en-US",{day:"numeric"}),value};
    });
  },[p.sales,range,sw]);
  const chartMax=Math.max(1,...chart.map(x=>x.value));
  const visibleProducts=p.products.filter(x=>x.active&&x.name.toLowerCase().includes(search.toLowerCase()));
  const cartTotal=p.cart.reduce((sum,line)=>sum+(p.products.find(x=>x.id===line.productId)?.sellingPrice??0)*line.quantity,0);
  return <View style={s.content}>
    <View style={s.titleRow}><View style={{flex:1}}><Text style={s.title}>{pharmacyMode ? t("Pharmacy POS","Pharmacy POS") : t("Muhtasari wa POS","POS Overview")}</Text><Text style={s.muted}>{pharmacyMode ? t("Uuzaji wa dawa na udhibiti wa stock","Medicine sales and inventory control") : t("Mauzo na shughuli za biashara yako","Your store sales and activity")}</Text></View><View style={s.status}><View style={[s.dot,{backgroundColor:p.online===false?"#F59E0B":"#1E9E6A"}]}/><Text style={s.statusText}>{p.online===false?"OFFLINE":"ONLINE"}</Text></View></View>
    {p.online===false&&<View style={s.offline}><Text style={s.offlineText}>● {t("Uko OFFLINE — mauzo yanayosubiri yatasawazishwa mtandao utakaporejea.","You are OFFLINE — pending sales will sync when your connection returns.")}{p.pendingSales>0?" "+p.pendingSales+" "+t("mauzo yanasubiri.","sales pending."):""}</Text></View>}
    <Animated.View style={{opacity:fade}}><View style={s.hero}><Text style={s.eyebrow}>{t("MAUZO YA LEO","TODAY'S SALES")}</Text><Text style={s.heroValue}>{formatTZS(displayTotal)}</Text><Text style={s.compare}>{change===null?t("Hakuna mauzo ya jana ya kulinganisha","No sales yesterday to compare"):`${change>=0?"▲":"▼"} ${Math.abs(change).toFixed(1)}% ${t("ikilinganishwa na jana","compared with yesterday")}`}</Text><View style={s.spark}>{chart.slice(-7).map((x,i)=><View key={i} style={[s.sparkBar,{height:Math.max(5,x.value/chartMax*35)}]}/>)}</View></View>
    <View style={s.metrics}>
      <View style={s.metric}><Text style={s.metricIcon}>◈</Text><Text style={s.metricLabel}>{t("FAIDA YA LEO","TODAY'S PROFIT")}</Text><Text style={s.metricValue}>{formatTZS(profit)}</Text></View>
      <View style={s.metric}><Text style={s.metricIcon}>▤</Text><Text style={s.metricLabel}>{t("IDADI YA MAUZO","SALES COUNT")}</Text><Text style={s.metricValue}>{todaySales.length}</Text></View>
      <View style={[s.metric,{borderColor:"#9A6427"}]}><Text style={[s.metricIcon,{color:"#F59E0B"}]}>⚠</Text><Text style={s.metricLabel}>{t("STOCK INAYOISHA","LOW STOCK")}</Text><Text style={[s.metricValue,{color:"#F59E0B"}]}>{lowStock.length}</Text></View>
      <View style={[s.metric,{borderColor:"#85404A"}]}><Text style={[s.metricIcon,{color:"#F08A91"}]}>◉</Text><Text style={s.metricLabel}>{t("MADENI","CUSTOMER DEBTS")}</Text><Text style={[s.metricValue,{color:"#F08A91"}]}>{formatTZS(debt)}</Text></View>
    </View>
    <Text style={s.section}>{t("Vitendo vya haraka","QUICK ACTIONS")}</Text>
    <View style={s.quick}>
      <Pressable style={s.quickBtn} onPress={()=>setSearch("")}><Text style={s.quickIcon}>＋</Text><Text style={s.quickText}>{t("Uza","Sell")}</Text></Pressable>
      <Pressable style={s.quickBtn} onPress={()=>p.onNavigate("Stock")}><Text style={s.quickIcon}>▣</Text><Text style={s.quickText}>{t("Bidhaa","Products")}</Text></Pressable>
      <Pressable style={s.quickBtn} onPress={()=>p.onNavigate("Expenses")}><Text style={s.quickIcon}>↘</Text><Text style={s.quickText}>{t("Gharama","Expenses")}</Text></Pressable>
      <Pressable style={s.quickBtn} onPress={()=>p.onNavigate("Reports")}><Text style={s.quickIcon}>▥</Text><Text style={s.quickText}>{t("Ripoti","Reports")}</Text></Pressable>
    </View>
    <View style={s.panel}><View style={s.row}><Text style={s.section}>{t("Mwenendo wa mauzo","SALES TREND")}</Text><View style={s.tabs}>{(["week","month","year"] as const).map(v=><Pressable key={v} onPress={()=>setRange(v)} style={[s.tab,range===v&&s.tabOn]}><Text style={[s.tabText,range===v&&s.tabTextOn]}>{v==="week"?t("Wiki","Week"):v==="month"?t("Mwezi","Month"):t("Mwaka","Year")}</Text></Pressable>)}</View></View>
      <View style={s.chart}>{chart.map((x,i)=><View key={i} style={s.chartCol}><View style={s.track}><View style={[s.bar,{height:Math.max(3,x.value/chartMax*108)}]}/></View><Text style={s.chartLabel}>{x.label}</Text></View>)}</View>
    </View>
    <View style={s.panel}><Text style={s.section}>{t("Bidhaa zinazouzwa zaidi","TOP PRODUCTS")}</Text>{topProducts.length?topProducts.map((x,i)=><View key={x.id} style={s.topRow}><View style={s.rank}><Text style={s.rankText}>{i+1}</Text></View>{p.products.find(v=>v.id===x.id)?.imageUrl?<Image source={{uri:p.products.find(v=>v.id===x.id)!.imageUrl!}} style={s.topThumb} resizeMode="cover"/>:<View style={s.topThumb}><Text style={{color:"#F2C879"}}>▣</Text></View>}<View style={{flex:1}}><Text style={s.productName}>{x.name}</Text><View style={s.progress}><View style={[s.progressFill,{width:`${x.qty/Math.max(1,topProducts[0].qty)*100}%`}]}/></View></View><Text style={s.quantity}>{x.qty}</Text></View>):<Text style={s.muted}>{t("Bado hakuna mauzo yaliyorekodiwa.","No sales recorded yet.")}</Text>}</View>
    <View style={s.panel}><Text style={s.section}>{t("Mauzo ya hivi karibuni","RECENT SALES")}</Text>{p.sales.filter(x=>x.status==="completed").slice(0,5).map(x=><View key={x.id} style={s.recent}><View style={{flex:1}}><Text style={s.productName}>{x.lines[0]?.productName??t("Mauzo","Sale")}</Text><Text style={s.muted}>{new Date(x.createdAt).toLocaleTimeString(sw?"sw-TZ":"en-US",{hour:"2-digit",minute:"2-digit"})} · {x.receiptNumber} · {x.paymentMethod==="cash"?t("Taslimu","Cash"):x.paymentMethod==="mobile_money"?"Mobile Money":x.paymentMethod==="bank"?t("Benki","Bank"):t("Mkopo","Credit")}</Text></View><Text style={s.amount}>{formatTZS(x.total)}</Text></View>)}{!p.sales.some(x=>x.status==="completed")&&<Text style={s.muted}>{t("Hakuna mauzo ya hivi karibuni.","No recent sales.")}</Text>}</View>
    {lowStock.length>0&&<View style={s.alert}><View style={{flex:1}}><Text style={s.alertTitle}>⚠ {lowStock.length} {t("bidhaa zinaisha","products running low")}</Text><Text style={s.muted}>{t("Ongeza stock ili kuepuka kuishiwa.","Restock to avoid running out.")}</Text></View><Pressable style={s.alertButton} onPress={()=>p.onNavigate("Stock")}><Text style={s.alertButtonText}>{t("Ongeza stock","Restock")}</Text></Pressable></View>}
    <View style={s.panel}><Text style={s.section}>{t("Chagua bidhaa za kuuza","SELECT PRODUCTS TO SELL")}</Text><TextInput value={search} onChangeText={setSearch} placeholder={t("Tafuta bidhaa...","Search products...")} placeholderTextColor="#94A3B8" style={s.search}/><View style={s.grid}>{visibleProducts.map(x=><Pressable key={x.id} onPress={()=>p.onAdd(x)} style={s.productCard}><View style={s.productImage}>{x.imageUrl?<Image source={{uri:x.imageUrl}} style={{width:"100%",height:"100%"}} resizeMode="cover"/>:<Text style={{color:"#F2C879",fontSize:25}}>▣</Text>}</View><Text numberOfLines={2} style={s.productName}>{x.name}</Text><Text style={s.price}>{formatTZS(x.sellingPrice)}</Text><Text style={s.muted}>{t("Stock","Stock")}: {x.stockQuantity}</Text></Pressable>)}</View>{visibleProducts.length===0&&<Text style={s.muted}>{t("Hakuna bidhaa zinazolingana na utafutaji.","No matching products.")}</Text>}</View>
    <View style={s.panel}><View style={s.row}><Text style={s.section}>{t("Kikapu","CART")} ({p.cart.reduce((sum,x)=>sum+x.quantity,0)})</Text><Pressable onPress={p.onClearCart}><Text style={s.clear}>{t("Futa kikapu","Clear cart")}</Text></Pressable></View>{p.cart.map(x=>{const product=p.products.find(v=>v.id===x.productId);return product?<View key={x.productId} style={s.recent}><Text style={[s.productName,{flex:1}]}>{product.name} × {x.quantity}</Text><Text style={s.amount}>{formatTZS(product.sellingPrice*x.quantity)}</Text></View>:null;})}<Text style={s.total}>{t("Jumla","TOTAL")}: {formatTZS(cartTotal)}</Text><Pressable style={s.checkout} onPress={p.onCheckout}><Text style={s.checkoutText}>{t("Kamilisha mauzo ya fedha taslimu","Complete cash sale")}</Text></Pressable></View>
    {!!p.notice&&<Text style={s.notice}>{p.notice}</Text>}
    </Animated.View>
  </View>;
}
const s=StyleSheet.create({
 content:{padding:15,paddingTop:6,paddingBottom:28,maxWidth:980,width:"100%",alignSelf:"center"},
 titleRow:{flexDirection:"row",alignItems:"center",gap:8,marginBottom:12},title:{color:"#F1F5F9",fontSize:24,fontWeight:"900"},muted:{color:"#94A3B8",fontSize:11,marginTop:5,lineHeight:17},
 status:{flexDirection:"row",alignItems:"center",gap:6,padding:9,borderRadius:20,borderWidth:1,borderColor:"#29475D",backgroundColor:"#112233"},dot:{width:7,height:7,borderRadius:5},statusText:{color:"#94A3B8",fontSize:9,fontWeight:"900"},
 offline:{backgroundColor:"#3A2A18",borderColor:"#9A6427",borderWidth:1,borderRadius:14,padding:12,marginBottom:12},offlineText:{color:"#F8C77B",fontSize:11,fontWeight:"700"},
 hero:{backgroundColor:"#126C4D",borderRadius:18,borderWidth:1,borderColor:"#1E9E6A",padding:19,marginBottom:12},eyebrow:{color:"#B8F1D9",fontSize:10,fontWeight:"900",letterSpacing:1.3},heroValue:{color:"#FFFFFF",fontSize:30,fontWeight:"900",marginTop:8},compare:{color:"#D1FAE5",fontSize:11,fontWeight:"800",marginTop:6},spark:{height:38,flexDirection:"row",alignItems:"flex-end",gap:5,marginTop:10},sparkBar:{flex:1,backgroundColor:"#A7F3D0",borderRadius:4},
 metrics:{flexDirection:"row",flexWrap:"wrap",gap:10,marginBottom:13},metric:{width:"47%",minHeight:98,backgroundColor:"#112233",borderRadius:18,borderWidth:1,borderColor:"#29475D",padding:12},metricIcon:{color:"#1E9E6A",fontSize:18,fontWeight:"900"},metricLabel:{color:"#94A3B8",fontSize:9,fontWeight:"900",marginTop:5},metricValue:{color:"#F2C879",fontSize:16,fontWeight:"900",marginTop:6},
 section:{color:"#F1F5F9",fontSize:13,fontWeight:"900",letterSpacing:.25},quick:{flexDirection:"row",gap:7,marginTop:10,marginBottom:14},quickBtn:{flex:1,minHeight:68,borderRadius:15,borderWidth:1,borderColor:"#29475D",backgroundColor:"#112233",alignItems:"center",justifyContent:"center"},quickIcon:{color:"#1E9E6A",fontSize:23,fontWeight:"900"},quickText:{color:"#F1F5F9",fontSize:9,fontWeight:"800",marginTop:4},
 panel:{backgroundColor:"#112233",borderWidth:1,borderColor:"#29475D",borderRadius:18,padding:13,marginBottom:12},row:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:5},tabs:{flexDirection:"row",gap:2},tab:{paddingHorizontal:7,paddingVertical:7,borderRadius:8},tabOn:{backgroundColor:"#174A40"},tabText:{color:"#94A3B8",fontSize:9,fontWeight:"800"},tabTextOn:{color:"#A7F3D0"},
 chart:{height:142,flexDirection:"row",alignItems:"flex-end",gap:3,marginTop:12},chartCol:{flex:1,alignItems:"center",justifyContent:"flex-end",height:"100%"},track:{height:110,width:"72%",backgroundColor:"#0A1622",borderRadius:5,justifyContent:"flex-end",overflow:"hidden"},bar:{width:"100%",backgroundColor:"#1E9E6A",borderTopLeftRadius:4,borderTopRightRadius:4},chartLabel:{color:"#94A3B8",fontSize:8,marginTop:5},
 topRow:{flexDirection:"row",alignItems:"center",gap:9,marginTop:12},rank:{width:24,height:24,borderRadius:9,overflow:"hidden",backgroundColor:"#173D36",alignItems:"center",justifyContent:"center"},rankText:{color:"#A7F3D0",fontSize:11,fontWeight:"900"},topThumb:{width:34,height:34,borderRadius:9,backgroundColor:"#173247",alignItems:"center",justifyContent:"center",overflow:"hidden"},productName:{color:"#F1F5F9",fontSize:11,fontWeight:"800"},progress:{height:5,backgroundColor:"#0A1622",borderRadius:4,marginTop:6,overflow:"hidden"},progressFill:{height:5,backgroundColor:"#1E9E6A"},quantity:{color:"#F2C879",fontSize:11,fontWeight:"900"},
 recent:{flexDirection:"row",alignItems:"center",gap:8,paddingVertical:9,borderBottomWidth:1,borderBottomColor:"#20384D"},amount:{color:"#F2C879",fontSize:11,fontWeight:"900"},
 alert:{flexDirection:"row",alignItems:"center",gap:8,backgroundColor:"#382A1A",borderWidth:1,borderColor:"#9A6427",borderRadius:16,padding:12,marginBottom:12},alertTitle:{color:"#F8C77B",fontSize:12,fontWeight:"900"},alertButton:{backgroundColor:"#9A6427",borderRadius:10,paddingHorizontal:11,paddingVertical:11,minHeight:42,justifyContent:"center"},alertButtonText:{color:"#FFFFFF",fontSize:10,fontWeight:"900"},
 search:{backgroundColor:"#0A1622",borderWidth:1,borderColor:"#29475D",borderRadius:12,color:"#F1F5F9",paddingHorizontal:13,paddingVertical:11,minHeight:48,marginVertical:10},grid:{flexDirection:"row",flexWrap:"wrap",gap:8},productCard:{width:"47%",backgroundColor:"#0D1D2C",borderWidth:1,borderColor:"#29475D",borderRadius:15,padding:9,minHeight:164},productImage:{height:88,backgroundColor:"#173247",borderRadius:10,alignItems:"center",justifyContent:"center",overflow:"hidden",marginBottom:8},price:{color:"#F2C879",fontSize:11,fontWeight:"900",marginTop:5},clear:{color:"#F08A91",fontSize:10,fontWeight:"900"},total:{color:"#F2C879",fontSize:19,fontWeight:"900",marginTop:13},checkout:{minHeight:50,backgroundColor:"#1E9E6A",borderRadius:13,alignItems:"center",justifyContent:"center",marginTop:10},checkoutText:{color:"#FFFFFF",fontSize:12,fontWeight:"900"},notice:{color:"#A7F3D0",backgroundColor:"#102D2C",padding:11,borderRadius:10,fontSize:11,marginTop:12}
});
