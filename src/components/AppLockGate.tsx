import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Modal, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { useInterfaceLanguage } from "../services/interfaceLanguage";
import LanguageToggle from "./LanguageToggle";
import { useShopContext } from "./AuthGate";

const K = { enabled:"@gunx/app-lock-enabled", biometric:"@gunx/app-lock-biometric", timeout:"@gunx/app-lock-timeout", length:"@gunx/app-lock-pin-length", hash:"@gunx/app-lock-pin-hash", salt:"@gunx/app-lock-pin-salt", attempts:"@gunx/app-lock-attempts", until:"@gunx/app-lock-until" };
const TIMEOUTS = [30,60,300,900] as const;
type LockApi = {
 enabled:boolean; biometricEnabled:boolean; timeoutSeconds:number; pinLength:number; locked:boolean; biometricAvailable:boolean; deviceCredentialAvailable:boolean;
 updatePin:(pin:string,currentPin?:string)=>Promise<{ok:boolean;message?:string}>;
 disableLock:(pin:string)=>Promise<{ok:boolean;message?:string}>;
 recoverPinWithDeviceCredential:()=>Promise<{ok:boolean;message?:string}>;
 setBiometric:(enabled:boolean)=>Promise<{ok:boolean;message?:string}>;
 setTimeoutSeconds:(seconds:number)=>Promise<void>; verifyPin:(pin:string)=>Promise<boolean>;
 unlockWithBiometric:()=>Promise<boolean>; lockNow:()=>void; runExternalIntent:<T>(action:()=>Promise<T>)=>Promise<T>;
};
const Context=createContext<LockApi|null>(null);
export function useAppLock(){const value=useContext(Context);if(!value)throw new Error("useAppLock must be used inside AppLockGate");return value;}
const getSecret=(key:string)=>Platform.OS==="web"?AsyncStorage.getItem(key):SecureStore.getItemAsync(key);
const setSecret=(key:string,value:string)=>Platform.OS==="web"?AsyncStorage.setItem(key,value):SecureStore.setItemAsync(key,value,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
const delSecret=(key:string)=>Platform.OS==="web"?AsyncStorage.removeItem(key):SecureStore.deleteItemAsync(key);
const makeSalt=()=>Array.from(Crypto.getRandomBytes(16)).map(v=>v.toString(16).padStart(2,"0")).join("");
const digest=(salt:string,pin:string)=>Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,salt+":"+pin);

export default function AppLockGate({children}:{children:React.ReactNode}){
 const {darkMode}=useShopContext(); const {language}=useInterfaceLanguage();
 const [enabled,setEnabled]=useState(false),[biometricEnabled,setBiometricEnabled]=useState(false),[timeoutSeconds,setTimeoutState]=useState(60),[pinLength,setPinLength]=useState(4);
 const [pinHash,setPinHash]=useState<string|null>(null),[pinSalt,setPinSalt]=useState<string|null>(null),[locked,setLocked]=useState(false),[biometricAvailable,setBiometricAvailable]=useState(false),[deviceCredentialAvailable,setDeviceCredentialAvailable]=useState(false),[ready,setReady]=useState(false);
 const [failed,setFailed]=useState(0),[lockUntil,setLockUntil]=useState(0),[message,setMessage]=useState("");
 const backgroundAt=useRef<number|null>(null),autoPrompted=useRef(false),externalIntent=useRef(false);
 useEffect(()=>{let active=true;(async()=>{try{
  const [e,b,t,n,h,s,a,u]=await Promise.all([AsyncStorage.getItem(K.enabled),AsyncStorage.getItem(K.biometric),AsyncStorage.getItem(K.timeout),AsyncStorage.getItem(K.length),getSecret(K.hash),getSecret(K.salt),AsyncStorage.getItem(K.attempts),AsyncStorage.getItem(K.until)]);
  const hardware=Platform.OS!=="web"&&await LocalAuthentication.hasHardwareAsync().catch(()=>false);
  const enrolled=hardware&&await LocalAuthentication.isEnrolledAsync().catch(()=>false);
  const enrolledLevel=Platform.OS!=="web"?await LocalAuthentication.getEnrolledLevelAsync().catch(()=>LocalAuthentication.SecurityLevel.NONE):LocalAuthentication.SecurityLevel.NONE;
  if(!active)return;const on=e==="true"&&!!h&&!!s;
  setEnabled(on);setBiometricEnabled(b==="true"&&!!enrolled);setTimeoutState(Math.max(30,Number(t)||60));
  const digits=Number(n);setPinLength(digits===5||digits===6?digits:4);setPinHash(h);setPinSalt(s);setBiometricAvailable(!!enrolled);setDeviceCredentialAvailable(Platform.OS!=="web"&&enrolledLevel!==LocalAuthentication.SecurityLevel.NONE);
  setFailed(Number(a)||0);setLockUntil(Number(u)||0);setLocked(on);
 }catch{if(active)setMessage(language==="sw"?"Mipangilio ya usalama haikusomeka.":"Security settings could not be loaded.");}finally{if(active)setReady(true);}})();return()=>{active=false;}},[]);
 const lockNow=useCallback(()=>{if(enabled){setLocked(true);setMessage("");autoPrompted.current=false;}},[enabled]);
 useEffect(()=>{const sub=AppState.addEventListener("change",state=>{if(state==="inactive"||state==="background"){if(!externalIntent.current&&backgroundAt.current===null)backgroundAt.current=Date.now();}else if(state==="active"){const left=backgroundAt.current;backgroundAt.current=null;if(!externalIntent.current&&enabled&&left!==null&&Date.now()-left>=timeoutSeconds*1000){setLocked(true);setMessage("");autoPrompted.current=false;}}});return()=>sub.remove();},[enabled,timeoutSeconds]);
 const verifyPin=useCallback(async(pin:string)=>{if(!pinHash||!pinSalt||pin.length!==pinLength||!/^\\d{4,6}$/.test(pin))return false;const now=Date.now();if(now<lockUntil){setMessage(language==="sw"?"Subiri kabla ya kujaribu tena.":"Please wait before trying again.");return false;}
  if(await digest(pinSalt,pin)!==pinHash){const count=failed+1,wait=count<5?0:Math.min(300,30*Math.pow(2,Math.floor((count-5)/3)))*1000,until=wait?now+wait:0;setFailed(count);setLockUntil(until);await Promise.all([AsyncStorage.setItem(K.attempts,String(count)),AsyncStorage.setItem(K.until,String(until))]);setMessage(wait?(language==="sw"?"Umejaribu mara nyingi. Subiri kidogo.":"Too many attempts. Please wait."): (language==="sw"?"PIN si sahihi.":"Incorrect PIN."));return false;}
  setFailed(0);setLockUntil(0);await Promise.all([AsyncStorage.setItem(K.attempts,"0"),AsyncStorage.setItem(K.until,"0")]);setLocked(false);setMessage("");return true;
 },[pinHash,pinSalt,pinLength,lockUntil,failed,language]);
 const unlockWithBiometric=useCallback(async()=>{if(!biometricEnabled||!biometricAvailable||Platform.OS==="web")return false;const result=await LocalAuthentication.authenticateAsync({promptMessage:language==="sw"?"Thibitisha utambulisho wako":"Verify your identity",cancelLabel:language==="sw"?"Tumia PIN":"Use PIN",fallbackLabel:language==="sw"?"Tumia PIN":"Use PIN",disableDeviceFallback:true}).catch(()=>({success:false}));if(!result.success){setMessage(language==="sw"?"Biometric haikukamilika. Tumia PIN.":"Biometric was not completed. Use PIN.");return false;}setLocked(false);setMessage("");setFailed(0);setLockUntil(0);await Promise.all([AsyncStorage.setItem(K.attempts,"0"),AsyncStorage.setItem(K.until,"0")]);return true;},[biometricEnabled,biometricAvailable,language]);
 useEffect(()=>{if(locked&&biometricEnabled&&biometricAvailable&&!autoPrompted.current){autoPrompted.current=true;void unlockWithBiometric();}},[locked,biometricEnabled,biometricAvailable,unlockWithBiometric]);
 const updatePin=useCallback(async(pin:string,current?:string)=>{if(!/^\\d{4,6}$/.test(pin))return{ok:false,message:language==="sw"?"PIN iwe na tarakimu 4 hadi 6.":"PIN must contain 4 to 6 digits."};if(enabled&&(!current||!pinHash||!pinSalt||await digest(pinSalt,current)!==pinHash))return{ok:false,message:language==="sw"?"PIN ya sasa si sahihi.":"Current PIN is incorrect."};const salt=makeSalt(),hash=await digest(salt,pin);await Promise.all([setSecret(K.salt,salt),setSecret(K.hash,hash),AsyncStorage.setItem(K.length,String(pin.length)),AsyncStorage.setItem(K.enabled,"true"),AsyncStorage.setItem(K.attempts,"0"),AsyncStorage.setItem(K.until,"0")]);setPinSalt(salt);setPinHash(hash);setPinLength(pin.length);setEnabled(true);setFailed(0);setLockUntil(0);setLocked(false);return{ok:true};},[enabled,pinHash,pinSalt,language]);
 const disableLock=useCallback(async(pin:string)=>{if(!pinHash||!pinSalt||await digest(pinSalt,pin)!==pinHash)return{ok:false,message:language==="sw"?"PIN ya sasa si sahihi.":"Current PIN is incorrect."};await Promise.all([delSecret(K.hash),delSecret(K.salt),AsyncStorage.setItem(K.enabled,"false"),AsyncStorage.setItem(K.biometric,"false")]);setEnabled(false);setBiometricEnabled(false);setPinHash(null);setPinSalt(null);setLocked(false);return{ok:true};},[pinHash,pinSalt,language]);
 const recoverPinWithDeviceCredential=useCallback(async()=>{if(Platform.OS==="web"||!deviceCredentialAvailable)return{ok:false,message:language==="sw"?"Urejeshaji huu unahitaji usalama wa kifaa cha Android (biometric au screen lock).":"Recovery requires Android device security (biometric or screen lock)."};const result=await LocalAuthentication.authenticateAsync({promptMessage:language==="sw"?"Thibitisha kwa usalama wa kifaa ili kuweka upya PIN":"Verify with device security to reset your PIN",cancelLabel:language==="sw"?"Ghairi":"Cancel",fallbackLabel:language==="sw"?"Tumia PIN ya kifaa":"Use device passcode",disableDeviceFallback:false}).catch(()=>({success:false}));if(!result.success)return{ok:false,message:language==="sw"?"Uthibitisho wa kifaa haukukamilika.":"Device verification was not completed."};await Promise.all([delSecret(K.hash),delSecret(K.salt),AsyncStorage.setItem(K.enabled,"false"),AsyncStorage.setItem(K.biometric,"false"),AsyncStorage.setItem(K.attempts,"0"),AsyncStorage.setItem(K.until,"0")]);setEnabled(false);setBiometricEnabled(false);setPinHash(null);setPinSalt(null);setLocked(false);setFailed(0);setLockUntil(0);return{ok:true};},[deviceCredentialAvailable,language]);
 const setBiometric=useCallback(async(next:boolean)=>{if(next){if(Platform.OS==="web"||!biometricAvailable)return{ok:false,message:language==="sw"?"Fingerprint/face unlock haipatikani kwenye kifaa hiki.":"Biometrics are not enrolled on this device."};const result=await LocalAuthentication.authenticateAsync({promptMessage:language==="sw"?"Thibitisha kuwasha biometric":"Confirm biometric unlock",disableDeviceFallback:true}).catch(()=>({success:false}));if(!result.success)return{ok:false,message:language==="sw"?"Uthibitisho wa biometric haukufaulu.":"Biometric verification failed."};}await AsyncStorage.setItem(K.biometric,String(next));setBiometricEnabled(next);return{ok:true};},[biometricAvailable,language]);
 const setTimeoutSeconds=useCallback(async(seconds:number)=>{const n=TIMEOUTS.includes(seconds as typeof TIMEOUTS[number])?seconds:60;await AsyncStorage.setItem(K.timeout,String(n));setTimeoutState(n);},[]);
 const runExternalIntent=useCallback(async<T,>(action:()=>Promise<T>)=>{externalIntent.current=true;backgroundAt.current=null;try{return await action();}finally{externalIntent.current=false;backgroundAt.current=null;}},[]);
 const api=useMemo<LockApi>(()=>({enabled,biometricEnabled,timeoutSeconds,pinLength,locked,biometricAvailable,deviceCredentialAvailable,updatePin,disableLock,recoverPinWithDeviceCredential,setBiometric,setTimeoutSeconds,verifyPin,unlockWithBiometric,lockNow,runExternalIntent}),[enabled,biometricEnabled,timeoutSeconds,pinLength,locked,biometricAvailable,deviceCredentialAvailable,updatePin,disableLock,setBiometric,setTimeoutSeconds,verifyPin,unlockWithBiometric,lockNow,runExternalIntent]);
 const [entry,setEntry]=useState(""),[checking,setChecking]=useState(false),[recovering,setRecovering]=useState(false);
 useEffect(()=>{setEntry("");setChecking(false);},[locked]);
 useEffect(()=>{if(!locked||entry.length!==pinLength||checking)return;setChecking(true);void verifyPin(entry).then(ok=>{if(!ok)setEntry("");}).finally(()=>setChecking(false));},[entry,pinLength,locked,checking,verifyPin]);
 const addDigit=(d:string)=>{if(!checking&&Date.now()>=lockUntil&&entry.length<pinLength)setEntry(v=>v+d);};
 const recoverFromLock=async()=>{setRecovering(true);const result=await recoverPinWithDeviceCredential();setRecovering(false);if(!result.ok)setMessage(result.message|| (language==="sw"?"Urejeshaji haukufaulu.":"Recovery failed."));};
 const light=!darkMode,sw=language==="sw";
 return <Context.Provider value={api}><View style={{flex:1}}>{ready ? children : <View style={{flex:1,backgroundColor:darkMode?"#071522":"#F3F7FA"}}/>}
  <Modal visible={ready&&locked} transparent animationType="fade" onRequestClose={()=>{}}>
   <SafeAreaView style={[st.lockRoot,{backgroundColor:light?"#F3F7FA":"#071522"}]}>
    <View style={[st.lockCard,{backgroundColor:light?"#FFFFFF":"#102438",borderColor:light?"#DCE5EC":"#29475D"}]}>
     <View style={{width:"100%",alignItems:"flex-end",marginBottom:8}}><LanguageToggle darkMode={!light}/></View>
     <View style={st.mark}><Text style={st.markText}>G</Text></View>
     <Text style={[st.lockTitle,{color:light?"#142D42":"#F4F7FA"}]}>{sw?"GUNX imefungwa":"GUNX is locked"}</Text>
     <Text style={[st.lockHint,{color:light?"#526477":"#C1CED8"}]}>{sw?"Ingiza PIN yako ili kuendelea":"Enter your PIN to continue"}</Text>
     <Text style={[st.pinLabel,{color:light?"#526477":"#C1CED8"}]}>{sw?"PIN ya usalama":"Security PIN"}</Text>
     <View style={st.dots}>{Array.from({length:pinLength},(_,i)=><View key={i} style={[st.dot,{borderColor:light?"#94A3B8":"#678094"},i<entry.length&&st.dotOn]}/>)}</View>
     <View style={st.pad}>{["1","2","3","4","5","6","7","8","9","clear","0","delete"].map(key=><Pressable key={key} accessibilityRole="button" accessibilityLabel={key} onPress={()=>key==="delete"?setEntry(v=>v.slice(0,-1)):key==="clear"?setEntry(""):addDigit(key)} style={({pressed})=>[st.key,{backgroundColor:light?"#F1F5F9":"#173247",borderColor:light?"#DCE5EC":"#29475D",opacity:pressed ? 0.7 : 1}]}><Text style={[st.keyText,{color:light?"#142D42":"#F4F7FA"}]}>{key==="delete"?"⌫":key==="clear"?"C":key}</Text></Pressable>)}</View>
     {biometricEnabled&&biometricAvailable&&<Pressable onPress={()=>void unlockWithBiometric()} style={st.bio}><Text style={st.bioText}>◎  {sw?"Fungua kwa biometric":"Unlock with biometrics"}</Text></Pressable>}
     {deviceCredentialAvailable&&<Pressable disabled={recovering} onPress={()=>void recoverFromLock()} style={[st.bio,{backgroundColor:"#174A40"}]}><Text style={st.bioText}>{recovering?(sw?"Inathibitisha...":"Verifying..."):(sw?"Umesahau PIN? Tumia usalama wa simu":"Forgot PIN? Use device screen lock")}</Text></Pressable>}
     {!!message&&<Text style={st.error}>{message}</Text>}
     {Date.now()<lockUntil&&<Text style={st.error}>{sw?"Umefungiwa kwa muda mfupi.":"Temporarily locked."}</Text>}
     <Text style={st.privacy}>YOUR BUSINESS, YOUR DATA, YOUR PRIVACY</Text>
    </View>
   </SafeAreaView>
  </Modal>
 </View></Context.Provider>;
}

export function AppLockSettingsPanel({darkMode,language}:{darkMode:boolean;language:"sw"|"en"}){
 const lock=useAppLock();const [current,setCurrent]=useState(""),[pin,setPin]=useState(""),[confirm,setConfirm]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[modalOpen,setModalOpen]=useState(false);
 const sw=language==="sw",text=darkMode?"#F4F7FA":"#142D42",muted=darkMode?"#C1CED8":"#526477",field=darkMode?"#0B1B2A":"#FFFFFF";
 const labels:Record<number,string>=sw?{30:"Sekunde 30",60:"Dakika 1",300:"Dakika 5",900:"Dakika 15"}:{30:"30 sec",60:"1 min",300:"5 min",900:"15 min"};
 const save=async()=>{if(pin!==confirm){setMessage(sw?"PIN hazifanani.":"PINs do not match.");return;}setBusy(true);const result=await lock.updatePin(pin,current||undefined);setBusy(false);setMessage(result.ok?(sw?"PIN imehifadhiwa.":"PIN saved."):result.message||"");if(result.ok){setCurrent("");setPin("");setConfirm("");}};
 const disable=async()=>{setBusy(true);const result=await lock.disableLock(current);setBusy(false);setMessage(result.ok?(sw?"App Lock imezimwa.":"App Lock disabled."):result.message||"");if(result.ok)setCurrent("");};
 const biometric=async()=>{setBusy(true);const result=await lock.setBiometric(!lock.biometricEnabled);setBusy(false);setMessage(result.ok?(sw?"Mpangilio wa biometric umebadilishwa.":"Biometric setting updated."):result.message||"");};
 const recover=async()=>{setBusy(true);const result=await lock.recoverPinWithDeviceCredential();setBusy(false);setMessage(result.ok?(sw?"Uthibitisho umefaulu. App Lock imezimwa; weka PIN mpya.":"Verified. App Lock is disabled; set a new PIN."):result.message||"");if(result.ok)setCurrent("");};
 return <View style={{marginTop:10}}>
  <Pressable onPress={()=>setModalOpen(true)} accessibilityRole="button" style={{minHeight:56,paddingHorizontal:13,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderBottomWidth:1,borderBottomColor:darkMode?"#29475D":"#E2E8F0"}}>
   <View style={{flex:1}}><Text style={{fontSize:14,fontWeight:"800",color:text}}>{sw?"PIN na App Lock":"PIN & App Lock"}</Text><Text style={{fontSize:11,color:muted,marginTop:3}}>{sw?"Badilisha PIN, biometric na muda wa kufunga":"Manage PIN, biometrics and lock timeout"}</Text></View><Text style={{fontSize:24,color:muted}}>›</Text>
  </Pressable>
  <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={()=>setModalOpen(false)}>
   <View style={{flex:1,backgroundColor:"#0009",justifyContent:"center",padding:14}}>
    <View style={{maxHeight:"88%",borderRadius:18,backgroundColor:darkMode?"#071522":"#FFFFFF",padding:14}}>
     <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:4,paddingBottom:8}}><Text style={{fontSize:18,fontWeight:"900",color:text}}>{sw?"Mipangilio ya PIN":"PIN settings"}</Text><Pressable onPress={()=>setModalOpen(false)}><Text style={{fontSize:25,color:muted}}>×</Text></Pressable></View>
     <View style={{maxHeight:"90%"}}>
      <ScrollView keyboardShouldPersistTaps="handled">
       <View style={[st.settings,{backgroundColor:darkMode?"#102438":"#F1F5F9",borderColor:darkMode?"#29475D":"#DCE5EC"}]}>
  <Text style={[st.settingsTitle,{color:text}]}>{sw?"App Lock na Usalama wa Kifaa":"App Lock & Device Security"}</Text>
  <Text style={[st.settingsCopy,{color:muted}]}>{sw?"Linda app kwa PIN ya tarakimu 4–6. Android inaweza kutumia fingerprint au face unlock.":"Protect GUNX with a 4–6 digit PIN. Android supports fingerprint or face unlock."}</Text>
  <View style={st.status}><Text style={[st.statusLabel,{color:text}]}>{sw?"Hali":"Status"}</Text><Text style={[st.pill,{backgroundColor:lock.enabled?"#DDF7ED":"#E2E8F0",color:lock.enabled?"#087451":"#64748B"}]}>{lock.enabled?(sw?"Imewashwa":"Enabled"):(sw?"Imezimwa":"Disabled")}</Text></View>
  {lock.enabled&&<TextInput value={current} onChangeText={setCurrent} keyboardType="number-pad" maxLength={6} secureTextEntry placeholder={sw?"PIN ya sasa (kubadilisha/kuzima)":"Current PIN (change/disable)"} placeholderTextColor={muted} style={[st.input,{backgroundColor:field,color:text,borderColor:muted}]}/>}
  <TextInput value={pin} onChangeText={setPin} keyboardType="number-pad" maxLength={6} secureTextEntry placeholder={sw?"PIN mpya (tarakimu 4–6)":"New PIN (4–6 digits)"} placeholderTextColor={muted} style={[st.input,{backgroundColor:field,color:text,borderColor:muted}]}/>
  <TextInput value={confirm} onChangeText={setConfirm} keyboardType="number-pad" maxLength={6} secureTextEntry placeholder={sw?"Thibitisha PIN mpya":"Confirm new PIN"} placeholderTextColor={muted} style={[st.input,{backgroundColor:field,color:text,borderColor:muted}]}/>
  <Pressable disabled={busy} onPress={()=>void save()} style={st.primary}><Text style={st.primaryText}>{busy?(sw?"Inahifadhi...":"Saving..."):lock.enabled?(sw?"Badilisha PIN":"Change PIN"):(sw?"Washa App Lock":"Enable App Lock")}</Text></Pressable>
  {lock.enabled&&<Pressable disabled={busy} onPress={()=>void disable()} style={st.secondary}><Text style={[st.secondaryText,{color:text}]}>{sw?"Zima App Lock":"Disable App Lock"}</Text></Pressable>}
  {lock.enabled&&lock.deviceCredentialAvailable&&<Pressable disabled={busy} onPress={()=>void recover()} style={[st.secondary,{borderColor:"#159A70"}]}><Text style={[st.secondaryText,{color:darkMode?"#75E0B8":"#087451"}]}>{sw?"Nimesahau PIN · Thibitisha kwa kifaa":"Forgot PIN · Verify with device"}</Text></Pressable>}
  <View style={st.status}><Text style={[st.statusLabel,{color:text}]}>{sw?"Alama ya kidole / Uso":"Fingerprint / Face"}</Text><Pressable accessibilityRole="switch" accessibilityState={{checked:lock.biometricEnabled}} disabled={busy||!lock.enabled||!lock.biometricAvailable} onPress={()=>void biometric()} style={{width:48,height:28,borderRadius:16,backgroundColor:lock.biometricEnabled?"#159A70":darkMode?"#405467":"#CBD5E1",padding:3,justifyContent:"center",opacity:(!lock.enabled||!lock.biometricAvailable)?0.45:1}}><View style={{width:22,height:22,borderRadius:11,backgroundColor:"#FFFFFF",alignSelf:lock.biometricEnabled?"flex-end":"flex-start"}}/></Pressable></View>
  {!lock.biometricAvailable&&<Text style={[st.settingsCopy,{color:muted}]}>{sw?"Weka fingerprint/face kwenye simu kwanza. Web hutumia PIN pekee.":"Enroll a fingerprint/face on Android first. Web uses PIN only."}</Text>}
  <Text style={[st.statusLabel,{color:text,marginTop:14}]}>{sw?"Funga app baada ya":"Lock after background"}</Text>
  <View style={st.timeouts}>{TIMEOUTS.map(n=><Pressable key={n} disabled={!lock.enabled} onPress={()=>void lock.setTimeoutSeconds(n)} style={[st.timeout,{borderColor:lock.timeoutSeconds===n?"#159A70":muted,backgroundColor:lock.timeoutSeconds===n?(darkMode?"#174A40":"#DDF7ED"):"transparent",opacity:lock.enabled?1:.45}]}><Text style={{fontSize:11,fontWeight:"800",color:lock.timeoutSeconds===n?"#087451":text}}>{labels[n]}</Text></Pressable>)}</View>
  {!!message&&<Text style={[st.settingsCopy,{color:message.includes("incorrect")||message.includes("sahihi")?"#DC4C4C":"#159A70"}]}>{message}</Text>}
  <Text style={[st.settingsCopy,{color:muted}]}>{sw?"App itafungwa ukirudi baada ya muda uliochagua. Kufungua picha kwa muda mfupi hakutafunga app.":"GUNX locks after returning from background beyond this timeout. Brief photo-picker use will not trigger the lock."}</Text>
 </View>
      </ScrollView>
     </View>
    </View>
   </View>
  </Modal>
 </View>;
}
const st=StyleSheet.create({
 lockRoot:{flex:1,alignItems:"center",justifyContent:"center",padding:20},lockCard:{width:"100%",maxWidth:390,borderRadius:24,padding:22,alignItems:"center",borderWidth:1},mark:{width:52,height:52,borderRadius:16,backgroundColor:"#174A40",borderWidth:1,borderColor:"#D7B56D",alignItems:"center",justifyContent:"center"},markText:{color:"#F2D99F",fontSize:30,fontWeight:"900"},lockTitle:{fontSize:22,fontWeight:"900",marginTop:15},lockHint:{fontSize:13,marginTop:5,textAlign:"center"},pinLabel:{fontSize:11,fontWeight:"800",marginTop:18},dots:{flexDirection:"row",gap:14,marginTop:12,marginBottom:19},dot:{width:13,height:13,borderRadius:7,borderWidth:1.5,backgroundColor:"transparent"},dotOn:{backgroundColor:"#159A70",borderColor:"#159A70"},pad:{width:"100%",maxWidth:280,flexDirection:"row",flexWrap:"wrap",justifyContent:"center",gap:9},key:{width:"30%",minHeight:48,borderRadius:13,borderWidth:1,alignItems:"center",justifyContent:"center"},keyText:{fontSize:20,fontWeight:"800"},bio:{minHeight:46,width:"100%",maxWidth:280,marginTop:15,borderRadius:13,backgroundColor:"#16785C",alignItems:"center",justifyContent:"center"},bioText:{color:"#FFFFFF",fontSize:12,fontWeight:"900"},error:{color:"#FCA5A5",fontSize:12,textAlign:"center",marginTop:12},privacy:{color:"#8EA1B2",fontSize:9,letterSpacing:1,marginTop:20,textAlign:"center"},
 settings:{padding:16,borderWidth:1,borderRadius:18,marginTop:16},settingsTitle:{fontSize:16,fontWeight:"900"},settingsCopy:{fontSize:12,lineHeight:18,marginTop:7},status:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8,marginTop:14},statusLabel:{fontSize:12,fontWeight:"800"},pill:{fontSize:10,fontWeight:"900",paddingHorizontal:9,paddingVertical:5,borderRadius:12,overflow:"hidden"},input:{minHeight:46,borderWidth:1,borderRadius:11,paddingHorizontal:13,marginTop:10,fontSize:14},primary:{minHeight:46,backgroundColor:"#16785C",borderRadius:12,alignItems:"center",justifyContent:"center",paddingHorizontal:12,marginTop:12},primaryText:{color:"#FFFFFF",fontSize:12,fontWeight:"900"},secondary:{minHeight:44,borderWidth:1,borderColor:"#64748B",borderRadius:12,alignItems:"center",justifyContent:"center",paddingHorizontal:12,marginTop:9},secondaryText:{fontSize:12,fontWeight:"900"},timeouts:{flexDirection:"row",flexWrap:"wrap",gap:7,marginTop:8},timeout:{minHeight:40,borderWidth:1,borderRadius:11,paddingHorizontal:10,alignItems:"center",justifyContent:"center"}
});
