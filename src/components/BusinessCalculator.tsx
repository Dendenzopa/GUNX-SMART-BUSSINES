import React, { useMemo, useState } from "react";
import { View, Text, Pressable, ScrollView, StyleSheet } from "react-native";
import * as Clipboard from "expo-clipboard";

type Props = { darkMode: boolean; language: "sw" | "en" | string };

function parseExpression(source: string): number {
  const input = source.replace(/,/g, "").replace(/\s/g, "");
  const tokens = input.match(/(?:\d+(?:\.\d*)?|\.\d+)|[+\-×÷%]/g) ?? [];
  if (!tokens.length || tokens.join("") !== input) throw new Error("invalid");
  let i = 0;
  const factor = (): { value: number; percent: boolean } => {
    if (tokens[i] === "+") { i++; return factor(); }
    if (tokens[i] === "-") { i++; const next = factor(); return { value: -next.value, percent: next.percent }; }
    const token = tokens[i++];
    if (!token || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) throw new Error("invalid");
    let value = Number(token);
    let percent = false;
    while (tokens[i] === "%") { value /= 100; percent = true; i++; }
    return { value, percent };
  };
  const term = (): { value: number; percent: boolean } => {
    const first = factor();
    let value = first.value;
    let percent = first.percent;
    while (tokens[i] === "×" || tokens[i] === "÷") {
      const op = tokens[i++];
      const rhs = factor();
      if (op === "÷" && rhs.value === 0) throw new Error("zero");
      value = op === "×" ? value * rhs.value : value / rhs.value;
      percent = false;
    }
    return { value, percent };
  };
  const expression = (): number => {
    let value = term().value;
    while (tokens[i] === "+" || tokens[i] === "-") {
      const op = tokens[i++];
      const rhs = term();
      const amount = rhs.percent ? value * rhs.value : rhs.value;
      value = op === "+" ? value + amount : value - amount;
    }
    return value;
  };
  const result = expression();
  if (i !== tokens.length || !Number.isFinite(result)) throw new Error("invalid");
  return result;
}
function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Number(value.toPrecision(12));
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 }).format(rounded);
}
function formatExpression(value: string): string {
  return value.replace(/\d+(?:\.\d*)?|\.\d+/g, n => {
    const [whole, decimal] = n.split(".");
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return decimal !== undefined ? grouped + "." + decimal : grouped;
  });
}
const keys = ["C","⌫","%","÷","7","8","9","×","4","5","6","-","1","2","3","+","0","00",".","="];

export default function BusinessCalculator({ darkMode, language }: Props) {
  const sw = language === "sw";
  const [expression, setExpression] = useState("");
  const [justEvaluated, setJustEvaluated] = useState(false);
  const [history, setHistory] = useState<Array<{ expression: string; result: number }>>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toast, setToast] = useState("");
  const palette = {
    bg: darkMode ? "#0A1622" : "#F3F7FA",
    panel: darkMode ? "#112638" : "#FFFFFF",
    display: darkMode ? "#081522" : "#E8EFF4",
    border: darkMode ? "#29475D" : "#D7E1E8",
    text: darkMode ? "#F1F5F9" : "#142D42",
    muted: darkMode ? "#AFC0CF" : "#64748B",
    green: "#159A70",
    gold: darkMode ? "#F2C879" : "#9A6B13",
    key: darkMode ? "#173247" : "#FFFFFF",
  };
  const trimmed = expression.replace(/[+\-×÷]+$/, "");
  const live = useMemo(() => {
    if (!trimmed || trimmed === "." || trimmed === "-.") return { value: null as number | null, error: "" };
    try { return { value: parseExpression(trimmed), error: "" }; }
    catch (e) { return { value: null, error: e instanceof Error && e.message === "zero" ? (sw ? "Huwezi kugawanya kwa sifuri" : "Cannot divide by zero") : "" }; }
  }, [trimmed, sw]);
  const append = (key: string) => {
    setToast("");
    if (key === "C") { setExpression(""); setJustEvaluated(false); return; }
    if (key === "⌫") { setExpression(v => v.slice(0, -1)); setJustEvaluated(false); return; }
    if (key === "=") {
      if (live.value === null || live.error) return;
      const result = live.value;
      setHistory(v => [{ expression: formatExpression(expression), result }, ...v].slice(0, 20));
      setExpression(String(Number(result.toPrecision(12))));
      setJustEvaluated(true);
      return;
    }
    const isDigit = /^[0-9]$/.test(key) || key === "00";
    if (justEvaluated && isDigit) { setExpression(key === "00" ? "0" : key); setJustEvaluated(false); return; }
    if (justEvaluated && key === ".") { setExpression(String(live.value ?? 0) + "."); setJustEvaluated(false); return; }
    setJustEvaluated(false);
    setExpression(current => {
      if (["+", "-", "×", "÷"].includes(key)) {
        if (!current) return key === "-" ? "-" : current;
        if (/[+\-×÷]$/.test(current)) return current.slice(0, -1) + key;
        return current + key;
      }
      if (key === "%") {
        if (!/\d$/.test(current)) return current;
        return current + "%";
      }
      if (key === ".") {
        const segment = current.split(/[+\-×÷]/).pop() ?? "";
        if (segment.includes(".") || segment.endsWith("%")) return current;
        return current + (segment ? "." : "0.");
      }
      return current + key;
    });
  };
  const copyResult = async () => {
    if (live.value === null || live.error) return;
    await Clipboard.setStringAsync(String(Number(live.value.toPrecision(12))));
    setToast(sw ? "Imenakiliwa" : "Copied");
  };
  const useHistory = (value: number) => { setExpression(String(Number(value.toPrecision(12)))); setJustEvaluated(true); setHistoryOpen(false); };
  return <View style={[st.wrap, { backgroundColor: palette.bg }]}>
    <View style={[st.display, { backgroundColor: palette.display, borderColor: palette.border }]}>
      <Text numberOfLines={2} style={[st.expression, { color: palette.muted }]}>{expression ? formatExpression(expression) : "0"}</Text>
      <Pressable onPress={() => void copyResult()} accessibilityRole="button" accessibilityLabel={sw ? "Nakili jibu" : "Copy result"}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[st.result, { color: live.error ? "#E36B6B" : palette.green }]}>{live.error || (live.value === null ? "0" : formatNumber(live.value))}</Text>
      </Pressable>
      <Text style={[st.hint, { color: palette.muted }]}>{toast || (sw ? "Gusa jibu kunakili" : "Tap result to copy")}</Text>
    </View>
    <View style={st.historyHeader}>
      <Text style={[st.sectionTitle, { color: palette.text }]}>{sw ? "HISTORIA YA HESABU" : "CALCULATION TAPE"}</Text>
      <Pressable onPress={() => setHistoryOpen(v => !v)} style={[st.historyToggle, { borderColor: palette.border }]}><Text style={{ color: palette.green, fontWeight: "900" }}>{historyOpen ? (sw ? "Ficha −" : "Hide −") : (sw ? "Onyesha +" : "Show +")}</Text></Pressable>
    </View>
    {historyOpen && <View style={[st.history, { backgroundColor: palette.panel, borderColor: palette.border }]}>
      {history.length === 0 ? <Text style={{ color: palette.muted, padding: 12 }}>{sw ? "Bado hakuna hesabu." : "No calculations yet."}</Text> : <ScrollView style={{ maxHeight: 145 }} nestedScrollEnabled>
        {history.map((item, index) => <Pressable key={index} onPress={() => useHistory(item.result)} style={[st.historyRow, { borderBottomColor: palette.border }]}><Text numberOfLines={1} style={{ color: palette.muted, flex: 1 }}>{item.expression}</Text><Text style={{ color: palette.green, fontWeight: "900", marginLeft: 10 }}>{formatNumber(item.result)}</Text></Pressable>)}
      </ScrollView>}
    </View>}
    <View style={st.keypad}>
      {keys.map((key, index) => {
        const utility = ["C","⌫","%","÷","×","-","+"].includes(key);
        const isEqual = key === "=";
        return <Pressable key={key} onPress={() => append(key)} accessibilityRole="button" accessibilityLabel={key} style={({ pressed }) => [st.key, { backgroundColor: isEqual ? palette.green : utility ? (darkMode ? "#20394B" : "#E4ECF1") : palette.key, borderColor: isEqual ? palette.green : palette.border, opacity: pressed ? 0.72 : 1 }]}><Text style={{ color: isEqual ? "#FFFFFF" : utility ? palette.gold : palette.text, fontSize: key.length > 1 ? 19 : 23, fontWeight: "900" }}>{key}</Text></Pressable>;
      })}
    </View>
    <Text style={[st.disclaimer, { color: palette.muted }]}>{sw ? "Hesabu za haraka tu — hakuna kinachowekwa kwenye mauzo au ripoti." : "Quick calculations only — nothing is posted to sales or reports."}</Text>
  </View>;
}
const st = StyleSheet.create({
  wrap: { width: "100%", gap: 12, paddingBottom: 18 },
  display: { minHeight: 150, borderRadius: 18, borderWidth: 1, padding: 17, justifyContent: "center" },
  expression: { fontSize: 20, fontWeight: "700", textAlign: "right", minHeight: 29 },
  result: { fontSize: 39, fontWeight: "900", textAlign: "right", marginTop: 7 },
  hint: { fontSize: 12, textAlign: "right", marginTop: 7, minHeight: 16 },
  historyHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 1 },
  historyToggle: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  history: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  historyRow: { minHeight: 42, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", borderBottomWidth: 1 },
  keypad: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  key: { width: "23.2%", minHeight: 66, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center", flexGrow: 1, flexBasis: "21%" },
  disclaimer: { fontSize: 13, lineHeight: 19, textAlign: "center", marginTop: 2 },
});
