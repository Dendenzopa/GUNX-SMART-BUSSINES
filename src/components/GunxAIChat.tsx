import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable as NativePressable, ScrollView, StyleSheet, TextInput as NativeTextInput, View } from "react-native";
import LocalizedPressable from "./LocalizedPressable";
const Pressable = LocalizedPressable;
import LocalizedTextInput from "./LocalizedTextInput";
const TextInput = LocalizedTextInput;
import LocalizedText from "./LocalizedText";
const Text = LocalizedText;
import { supabase } from "../lib/supabase";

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
  const sparkleOrbit = useRef(new Animated.Value(0)).current;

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
    const orbit = Animated.loop(Animated.timing(sparkleOrbit, { toValue: 1, duration: 5200, easing: Easing.linear, useNativeDriver: true }));
    heartbeat.start();
    sparkle.start();
    orbit.start();
    return () => { heartbeat.stop(); sparkle.stop(); orbit.stop(); };
  }, [starPulse, sparklePulse, sparkleOrbit]);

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
      <View style={s.launcherIconWrap}><Animated.View pointerEvents="none" style={[s.starHalo, { opacity: sparklePulse, transform: [{ scale: sparklePulse.interpolate({ inputRange: [0.28, 1], outputRange: [0.8, 1.35] }) }] }]} /><Animated.View pointerEvents="none" style={[s.sparkleOrbit, { transform: [{ rotate: sparkleOrbit.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]}><Animated.Text style={[s.sparkleTop, { opacity: sparklePulse }]}>✦</Animated.Text><Animated.Text style={[s.sparkleRight, { opacity: sparklePulse.interpolate({ inputRange: [0.28, 1], outputRange: [1, 0.35] }) }]}>✧</Animated.Text><Animated.Text style={[s.sparkleBottom, { opacity: sparklePulse.interpolate({ inputRange: [0.28, 1], outputRange: [0.35, 1] }) }]}>✦</Animated.Text><Animated.Text style={[s.sparkleLeft, { opacity: sparklePulse }]}>✧</Animated.Text></Animated.View><Animated.View style={{ transform: [{ scale: starPulse }] }}><Text style={s.launcherIcon}>✦</Text></Animated.View></View>
      <Text style={s.launcherText}>GUNX AI</Text>
    </Pressable>
  );

  return <>
    {launcher}
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setVisible(false)}>
      <KeyboardAvoidingView style={[s.screen, { backgroundColor: darkMode ? "#081522" : "#F3F7FA" }]} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={[s.header, { backgroundColor: panel, borderColor: darkMode ? "#2B4B61" : "#E2E8F0" }]}>
          <View style={s.brand}>
            <View style={s.brandIcon}><Animated.View pointerEvents="none" style={[s.brandHalo, { opacity: sparklePulse, transform: [{ scale: sparklePulse.interpolate({ inputRange: [0.28, 1], outputRange: [0.8, 1.3] }) }] }]} /><Animated.View pointerEvents="none" style={[s.brandSparkleOrbit, { transform: [{ rotate: sparkleOrbit.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]}><Animated.Text style={[s.brandSparkleTop, { opacity: sparklePulse }]}>✦</Animated.Text><Animated.Text style={[s.brandSparkleRight, { opacity: sparklePulse.interpolate({ inputRange: [0.28, 1], outputRange: [1, 0.35] }) }]}>✧</Animated.Text><Animated.Text style={[s.brandSparkleBottom, { opacity: sparklePulse.interpolate({ inputRange: [0.28, 1], outputRange: [0.35, 1] }) }]}>✦</Animated.Text><Animated.Text style={[s.brandSparkleLeft, { opacity: sparklePulse }]}>✧</Animated.Text></Animated.View><Animated.View style={{ transform: [{ scale: starPulse }] }}><Text style={s.brandSpark}>✦</Text></Animated.View></View>
            <View style={{ flex: 1 }}>
              <Text style={[s.title, { color: ink }]}>GUNX AI</Text>
              <Text style={[s.subtitle, { color: muted }]}>Msaidizi Mahiri wa Biashara · Kusoma Pekee</Text>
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
  launcher: { position: Platform.OS === "web" ? ("fixed" as any) : "absolute", right: 16, bottom: Platform.OS === "web" ? 92 : 76, zIndex: 9999, flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: "#0B1F4A", borderColor: "#D7B56D", borderWidth: 1.5, borderRadius: 24, paddingHorizontal: 17, paddingVertical: 12, elevation: 8 },
  launcherIconWrap: { position: "relative", width: 46, height: 46, borderRadius: 23, backgroundColor: "#11121B", borderWidth: 1.5, borderColor: "#00E5FF99", alignItems: "center", justifyContent: "center", shadowColor: "#00E5FF", shadowOpacity: 0.48, shadowRadius: 12, shadowOffset: { width: 0, height: 0 }, elevation: 7 },
  starHalo: { position: "absolute", width: 25, height: 25, borderRadius: 20, backgroundColor: "#00DFFF", shadowColor: "#00E5FF", shadowOpacity: 0.95, shadowRadius: 15, shadowOffset: { width: 0, height: 0 }, elevation: 9 },
  sparkleOrbit: { position: "absolute", width: 58, height: 58, left: -7, top: -7, alignItems: "center", justifyContent: "center" },
  sparkleTop: { position: "absolute", top: -1, color: "#FFFFFF", fontSize: 11, textShadowColor: "#00E5FF", textShadowRadius: 8 },
  sparkleRight: { position: "absolute", right: -1, color: "#8EF7FF", fontSize: 10, textShadowColor: "#00E5FF", textShadowRadius: 7 },
  sparkleBottom: { position: "absolute", bottom: -1, color: "#FFFFFF", fontSize: 9, textShadowColor: "#7C4DFF", textShadowRadius: 8 },
  sparkleLeft: { position: "absolute", left: -1, color: "#B8FFFF", fontSize: 8, textShadowColor: "#00E5FF", textShadowRadius: 7 },
  launcherIcon: { color: "#00E5FF", fontSize: 28, fontWeight: "900", textShadowColor: "#00E5FF", textShadowRadius: 12 },
  launcherText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900", letterSpacing: 0.4 },
  screen: { flex: 1, paddingTop: Platform.OS === "ios" ? 48 : 24 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 17, paddingVertical: 14, borderBottomWidth: 1 },
  brand: { flexDirection: "row", alignItems: "center", gap: 11, flex: 1 },
  brandIcon: { position: "relative", width: 48, height: 48, borderRadius: 24, backgroundColor: "#11121B", alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#00E5FF99", shadowColor: "#00E5FF", shadowOpacity: 0.42, shadowRadius: 11, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
  brandHalo: { position: "absolute", width: 25, height: 25, borderRadius: 20, backgroundColor: "#00DFFF", shadowColor: "#00E5FF", shadowOpacity: 0.9, shadowRadius: 14, shadowOffset: { width: 0, height: 0 }, elevation: 8 },
  brandSparkleOrbit: { position: "absolute", width: 58, height: 58, left: -5, top: -5, alignItems: "center", justifyContent: "center" },
  brandSparkleTop: { position: "absolute", top: -1, color: "#FFFFFF", fontSize: 11, textShadowColor: "#00E5FF", textShadowRadius: 8 },
  brandSparkleRight: { position: "absolute", right: -1, color: "#8EF7FF", fontSize: 10, textShadowColor: "#00E5FF", textShadowRadius: 7 },
  brandSparkleBottom: { position: "absolute", bottom: -1, color: "#FFFFFF", fontSize: 9, textShadowColor: "#7C4DFF", textShadowRadius: 8 },
  brandSparkleLeft: { position: "absolute", left: -1, color: "#B8FFFF", fontSize: 8, textShadowColor: "#00E5FF", textShadowRadius: 7 },
  brandSpark: { color: "#00E5FF", fontSize: 29, fontWeight: "900", textShadowColor: "#00E5FF", textShadowRadius: 12 },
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