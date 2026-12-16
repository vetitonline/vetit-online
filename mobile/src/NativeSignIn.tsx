import React,{useRef,useEffect,useState} from 'react';
import {Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import type {createSecureNativeAuthAdapter} from './secure-auth-adapter';
import type {NativeModerationSession} from './moderation-session.js';
export function NativeSignIn({auth,session,language='en'}:{auth:ReturnType<typeof createSecureNativeAuthAdapter>;session:NativeModerationSession;language?:'en'|'hi'}){
 const [email,setEmail]=useState(''),[code,setCode]=useState(''),[sent,setSent]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const mounted=useRef(true),inFlight=useRef(false);useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);const hi=language==='hi';
 async function submit(verify:boolean){if(inFlight.current)return;inFlight.current=true;setBusy(true);setMessage('');try{if(verify){await auth.verifyEmailOtp(email,code);if(!mounted.current)return;await session.refresh();if(mounted.current)setEmail('');}else{await auth.requestEmailOtp(email);if(mounted.current){setSent(true);setMessage(hi?'यदि खाता मौजूद है तो कोड आएगा।':'If the account exists, a verification code will arrive.');}}}catch{if(mounted.current)setMessage(hi?'साइन इन नहीं हुआ। विवरण जाँचें।':'Sign-in was not completed. Check the details and try again.');}finally{inFlight.current=false;if(mounted.current){setCode('');setBusy(false);}}}
 const emailLabel=hi?'ईमेल':'Email';
 const codeLabel=hi?'सत्यापन कोड':'Verification code';
 return <View style={styles.form}>
  <Text accessibilityRole="header" style={styles.heading}>{hi?'टेस्ट खाते में साइन इन':'Sign in to your Test account'}</Text>
  <Text style={styles.label}>{emailLabel}</Text>
  <TextInput style={styles.input} accessibilityLabel={emailLabel} value={email} onChangeText={value=>{setEmail(value);setSent(false);setCode('');}} editable={!busy} keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} maxLength={254}/>
  <Pressable style={[styles.button,busy&&styles.disabled]} accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy} onPress={()=>void submit(false)}><Text style={styles.buttonText}>{hi?'ईमेल कोड भेजें':'Send email code'}</Text></Pressable>
  {sent&&<>
    <Text style={styles.label}>{codeLabel}</Text>
    <TextInput style={styles.input} accessibilityLabel={codeLabel} value={code} onChangeText={setCode} editable={!busy} keyboardType="number-pad" secureTextEntry autoCorrect={false} maxLength={8}/>
    <Pressable style={[styles.button,busy&&styles.disabled]} accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy} onPress={()=>void submit(true)}><Text style={styles.buttonText}>{hi?'कोड सत्यापित करें':'Verify code'}</Text></Pressable>
  </>}
  {!!message&&<Text style={styles.label} accessibilityRole="alert" accessibilityLiveRegion="polite">{message}</Text>}
 </View>;
}

const styles=StyleSheet.create({
 form:{gap:8,padding:12,borderWidth:1,borderColor:'#e8e1ed',borderRadius:12,backgroundColor:'#ffffff'},
 heading:{fontSize:17,fontWeight:'700',color:'#452779'},
 label:{fontWeight:'600',color:'#292431'},
 input:{minHeight:48,borderWidth:1,borderColor:'#716b78',borderRadius:8,paddingHorizontal:12,color:'#292431'},
 button:{minHeight:48,justifyContent:'center',alignItems:'center',borderRadius:8,backgroundColor:'#6339a8',padding:10},
 buttonText:{color:'#ffffff',fontWeight:'700',textAlign:'center'},
 disabled:{opacity:0.65},
});
