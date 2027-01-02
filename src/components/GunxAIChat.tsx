import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable as NativePressable, ScrollView, StyleSheet, TextInput as NativeTextInput, View } from "react-native";
import LocalizedPressable from "./LocalizedPressable";
const Pressable = LocalizedPressable;
import LocalizedTextInput from "./LocalizedTextInput";
const TextInput = LocalizedTextInput;
import LocalizedText from "./LocalizedText";
const Text = LocalizedText;
import { supabase } from "../lib/supabase";
import { LinearGradient } from "expo-linear-gradient";

type Props = { shopId: string | null; darkMode: boolean };
type ChatMessage = { id: string; role: "assistant" | "user"; text: string };

export default function GunxAIChat({ shopId, darkMode }: Props) {
  const [visible, setVisible] = useState(false);
  const [question, setQuestion] = useState("");
  const [period, setPeriod] = useState<"today" | "7d" | "30d">("7d");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "welcome", role: "assistant", text: "Habari! Mimi ni GUNX AI. Naweza kuchambua mauzo, faida inayokadiriwa na bidhaa zinazokaribia kuisha. Uliza swali kuhusu biashara yako." },
  ]);
  const scrollRef = useRef<ScrollView>(null);
  const starPulse = useRef(new Animated.Value(1)).current;
  const sparklePulse = useRef(new Animated.Value(0.35)).current;
  const orbitRotation = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const heartbeat = Animated.loop(Animated.sequence([
      Animated.timing(starPulse, { toValue: 1.22, duration: 230, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      Animated.timing(starPulse, { toValue: 1, duration: 180, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(starPulse, { toValue: 1.12, duration: 180, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      Animated.timing(starPulse, { toValue: 1, duration: 220, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.delay(850),
    ]));
    const sparkle = Animated.loop(Animated.sequence([
      Animated.timing(sparklePulse, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(sparklePulse, { toValue: 0.28, duration: 620, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.delay(450),
    ]));
    const orbit = Animated.loop(Animated.timing(orbitRotation, { toValue: 1, duration: 1500, easing: Easing.linear, useNativeDriver: true }));
    heartbeat.start();
    sparkle.start();
    orbit.start();
    return () => { heartbeat.stop(); sparkle.stop(); orbit.stop(); };
  }, [starPulse, sparklePulse, orbitRotation]);

  const send = async () => {
    const prompt = question.trim();
    if (!prompt || busy) return;
    if (!shopId || !supabase) {
      setMessages((items) => [...items, { id: String(Date.now()), role: "assistant", text: "Akaunti ya biashara haijaunganishwa kwa sasa." }]);
      return;
    }
    const userMessage: ChatMessage = { id: String(Date.now()), role: "user", text: prompt };
    setMessages((items) => [...items, userMessage]);
    setQuestion("");
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("gunx-ai", {
        body: { shopId, question: prompt, period },
      });
      if (error) throw error;
      const answer = typeof data?.answer === "string"
        ? data.answer
        : typeof data?.error === "string" ? data.error : "GUNX AI haikuweza kujibu swali hili.";
      setMessages((items) => [...items, { id: String(Date.now() + 1), role: "assistant", text: answer }]);
    } catch (error: any) {
      const message = error?.message || "Imeshindikana kuwasiliana na GUNX AI. Jaribu tena.";
      setMessages((items) => [...items, { id: String(Date.now() + 1), role: "assistant", text: message }]);
    } finally {
      setBusy(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  const panel = darkMode ? "#102438" : "#FFFFFF";
  const ink = darkMode ? "#F4F7FA" : "#142D42";
  const muted = darkMode ? "#B8C8D5" : "#64748B";

  const launcher = (
    <Pressable accessibilityRole="button" accessibilityLabel="Fungua GUNX AI" onPress={() => setVisible(true)} style={s.launcher}>
      <View style={s.launcherIconWrap}>
        <Animated.View pointerEvents="none" style={[s.starHalo, { opacity: sparklePulse, transform: [{ scale: sparklePulse.interpolate({ inputRange: [0.28, 1], outputRange: [0.92, 1.18] }) }] }]} />
        <Animated.View style={[s.orbitRing, { transform: [{ rotate: orbitRotation.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]}>
          <Text style={s.orbitSparkTop}>✦</Text><Text style={s.orbitSparkRight}>✧</Text><Text style={s.orbitSparkBottom}>✦</Text><Text style={s.orbitSparkLeft}>✧</Text>
        </Animated.View>
        <LinearGradient colors={["#FFFFFF", "#DCE3E9", "#AAB6C1", "#F7FAFC"]} locations={[0, 0.34, 0.68, 1]} start={{ x: 0.12, y: 0 }} end={{ x: 0.88, y: 1 }} style={s.silverOuter}>
          <LinearGradient colors={["#F8FAFC", "#C5CED6", "#EEF2F5"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.silverInner}>
            <Animated.View style={{ transform: [{ scale: starPulse }] }}>
              <Text style={s.launcherIcon}>✦</Text>
            </Animated.View>
          </LinearGradient>
        </LinearGradient>
      </View>
    </Pressable>
  );

  return <>
    {launcher}
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setVisible(false)}>
      <KeyboardAvoidingView style={[s.screen, { backgroundColor: darkMode ? "#081522" : "#F3F7FA" }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={[s.header, { backgroundColor: panel, borderColor: darkMode ? "#2B4B61" : "#E2E8F0" }]}>
          <View style={s.brand}>
            <View style={s.brandIcon}><Animated.View pointerEvents="none" style={[s.starHalo, { opacity: sparklePulse, transform: [{ scale: sparklePulse.interpolate({ inputRange: [0.28, 1], outputRange: [0.85, 1.35] }) }] }]} /><Animated.View style={[s.orbitRing, { transform: [{ rotate: orbitRotation.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]}><Text style={s.orbitSparkTop}>✦</Text><Text style={s.orbitSparkRight}>✧</Text><Text style={s.orbitSparkBottom}>✦</Text><Text style={s.orbitSparkLeft}>✧</Text></Animated.View><Animated.View style={{ transform: [{ scale: starPulse }] }}><Text style={s.brandSpark}>✦</Text></Animated.View></View>
            <View style={{ flex: 1 }}>
              <Text style={[s.title, { color: ink }]}>GUNX AI</Text>
              <Text style={[s.subtitle, { color: muted }]}>Intelligent Business Assistant · Read-only</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Funga GUNX AI" onPress={() => setVisible(false)} style={s.close}><Text style={{ color: ink, fontSize: 22 }}>×</Text></Pressable>
        </View>
        <View style={[s.periodRow, { backgroundColor: panel }]}>
          {([{ key: "today", label: "Leo" }, { key: "7d", label: "Siku 7" }, { key: "30d", label: "Siku 30" }] as const).map((item) =>
            <Pressable key={item.key} onPress={() => setPeriod(item.key)} style={[s.period, period === item.key && s.periodActive]}>
              <Text style={[s.periodText, { color: period === item.key ? "#FFFFFF" : ink }]}>{item.label}</Text>
            </Pressable>
          )}
        </View>
        <ScrollView ref={scrollRef} style={s.messages} contentContainerStyle={s.messageContent} onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}>
          {messages.map((message) =>
            <View key={message.id} style={[s.bubble, message.role === "user" ? s.userBubble : [s.aiBubble, { backgroundColor: panel, borderColor: darkMode ? "#2B4B61" : "#E2E8F0" }]]}>
              <Text style={[s.bubbleText, { color: message.role === "user" ? "#FFFFFF" : ink }]}>{message.text}</Text>
            </View>
          )}
          {busy && <View style={[s.typing, { backgroundColor: panel }]}><ActivityIndicator color="#19A879" /><Text style={{ color: muted, fontSize: 12 }}>GUNX AI inachambua...</Text></View>}
        </ScrollView>
        <View style={[s.notice, { backgroundColor: panel }]}>
          <Text style={{ color: muted, fontSize: 10, lineHeight: 15 }}>AI hutumia takwimu za biashara yako pekee. Majibu ya faida ni makadirio; hakiki ripoti rasmi kabla ya maamuzi ya kifedha.</Text>
        </View>
        <View style={[s.composer, { backgroundColor: panel, borderColor: darkMode ? "#2B4B61" : "#E2E8F0" }]}>
          <TextInput
            value={question}
            onChangeText={setQuestion}
            placeholder="Uliza kuhusu mauzo, faida au stock..."
            placeholderTextColor={muted}
            multiline
            maxLength={1200}
            editable={!busy}
            style={[s.input, { color: ink }]}
            onSubmitEditing={send}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Tuma swali" disabled={busy || !question.trim()} onPress={send} style={[s.send, (busy || !question.trim()) && { opacity: 0.45 }]}>
            <Text style={s.sendText}>➤</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </>;
}

const s = StyleSheet.create({
  launcher: { position: Platform.OS === "web" ? ("fixed" as any) : "absolute", right: 9, bottom: Platform.OS === "web" ? 82 : 72, zIndex: 9999, width: 60, height: 60, alignItems: "center", justifyContent: "center", backgroundColor: "transparent", borderWidth: 0, borderRadius: 30, padding: 0, elevation: 0 },
  launcherIconWrap: { position: "relative", width: 58, height: 58, alignItems: "center", justifyContent: "center", overflow: "visible" },
  silverOuter: { width: 46, height: 46, borderRadius: 23, padding: 3, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#FFFFFF", shadowColor: "#526273", shadowOpacity: 0.48, shadowRadius: 9, shadowOffset: { width: 0, height: 4 }, elevation: 10 },
  silverInner: { width: "100%", height: "100%", borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#FFFFFF" },
  starHalo: { position: "absolute", width: 34, height: 34, borderRadius: 20, backgroundColor: "#DCE5EC", shadowColor: "#FFFFFF", shadowOpacity: 0.95, shadowRadius: 14, shadowOffset: { width: 0, height: 0 }, elevation: 8 },
  orbitRing: { position: "absolute", width: 58, height: 58, left: -8, top: -8, alignItems: "center", justifyContent: "center" },
  orbitSparkTop: { position: "absolute", top: 0, color: "#FFF5C2", fontSize: 11, textShadowColor: "#FFD76A", textShadowRadius: 8 },
  orbitSparkRight: { position: "absolute", right: 0, color: "#FFFFFF", fontSize: 10, textShadowColor: "#FFD76A", textShadowRadius: 7 },
  orbitSparkBottom: { position: "absolute", bottom: 0, color: "#FFE08A", fontSize: 9, textShadowColor: "#FFD76A", textShadowRadius: 8 },
  orbitSparkLeft: { position: "absolute", left: 0, color: "#FFFFFF", fontSize: 8, textShadowColor: "#FFD76A", textShadowRadius: 7 },
  launcherIcon: { color: "#102C42", fontSize: 28, fontWeight: "900", textShadowColor: "#FFFFFF", textShadowRadius: 5 },
  launcherText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900", letterSpacing: 0.4 },
  screen: { flex: 1, paddingTop: Platform.OS === "ios" ? 48 : 24 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 17, paddingVertical: 14, borderBottomWidth: 1 },
  brand: { flexDirection: "row", alignItems: "center", gap: 11, flex: 1 },
  brandIcon: { position: "relative", width: 54, height: 54, alignItems: "center", justifyContent: "center", overflow: "visible" },
  brandSpark: { color: "#F8FCFF", fontSize: 42, fontWeight: "900", textShadowColor: "#DCEBFA", textShadowRadius: 26 },
  title: { fontSize: 19, fontWeight: "900" },
  subtitle: { fontSize: 10, marginTop: 3 },
  close: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  periodRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  period: { borderRadius: 16, paddingHorizontal: 15, paddingVertical: 7, backgroundColor: "rgba(100,116,139,0.14)" },
  periodActive: { backgroundColor: "#159A70" },
  periodText: { fontSize: 11, fontWeight: "800" },
  messages: { flex: 1 },
  messageContent: { padding: 15, gap: 11 },
  bubble: { maxWidth: "88%", borderRadius: 16, padding: 12 },
  aiBubble: { alignSelf: "flex-start", borderWidth: 1, borderTopLeftRadius: 4 },
  userBubble: { alignSelf: "flex-end", backgroundColor: "#159A70", borderTopRightRadius: 4 },
  bubbleText: { fontSize: 13, lineHeight: 20 },
  typing: { alignSelf: "flex-start", flexDirection: "row", gap: 9, alignItems: "center", borderRadius: 14, padding: 12 },
  notice: { paddingHorizontal: 16, paddingVertical: 9 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, padding: 12, borderTopWidth: 1 },
  input: { flex: 1, maxHeight: 110, minHeight: 42, borderRadius: 13, backgroundColor: "rgba(100,116,139,0.12)", paddingHorizontal: 12, paddingVertical: 10, fontSize: 13 },
  send: { width: 43, height: 43, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "#159A70" },
  sendText: { color: "#FFFFFF", fontSize: 20, fontWeight: "900" },
});