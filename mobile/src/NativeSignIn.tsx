import React,{useRef,useEffect,useState} from 'react';
import {Keyboard,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import type {createSecureNativeAuthAdapter} from './secure-auth-adapter';
import type {NativeModerationSession} from './moderation-session.js';
export function NativeSignIn({auth,session,language='en'}:{auth:ReturnType<typeof createSecureNativeAuthAdapter>;session:NativeModerationSession;language?:'en'|'hi'}){
 const [email,setEmail]=useState(''),[code,setCode]=useState(''),[sent,setSent]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [recovery,setRecovery]=useState(false);
 const mounted=useRef(true),inFlight=useRef(false),accepted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en;
 async function checkSession(){
  try{
   const verified=await session.refresh();
   if(!mounted.current)return;
   if(!verified?.userId||session.snapshot()?.userId!==verified.userId)throw Error('Session not verified');
   setEmail('');setCode('');setSent(false);
   setMessage(t('Sign-in verified on this device.','इस डिवाइस पर साइन इन सत्यापित हुआ।'));
  }catch{
   if(mounted.current)setMessage(t('Your code was accepted, but the app could not confirm your session. Check the connection and retry the session check. Do not request another code.','कोड स्वीकार हुआ, लेकिन ऐप सत्र की पुष्टि नहीं कर सका। कनेक्शन जाँचें और सत्र की पुष्टि फिर करें। दूसरा कोड न माँगें।'));
  }
 }
 async function submit(verify:boolean){
  if(inFlight.current||accepted.current)return;
  inFlight.current=true;Keyboard.dismiss();setBusy(true);setMessage('');
  try{
   if(verify){
    await auth.verifyEmailOtp(email,code);
    if(!mounted.current)return;
    accepted.current=true;setRecovery(true);setCode('');setEmail('');
    await checkSession();
   }else{
    await auth.requestEmailOtp(email);
    if(mounted.current){setSent(true);setMessage(t('Request accepted. Check your email for the verification code.','अनुरोध स्वीकार हुआ। ईमेल में सत्यापन कोड देखें।'));}
   }
  }catch{
   if(mounted.current)setMessage(t('Sign-in was not completed. Check the details and try again.','साइन इन नहीं हुआ। विवरण जाँचें।'));
  }finally{inFlight.current=false;if(mounted.current){setCode('');setBusy(false);}}
 }
 async function recover(clear:boolean){
  if(inFlight.current||!accepted.current)return;
  inFlight.current=true;setBusy(true);setMessage('');
  try{
   if(clear){
    session.clear();await auth.signOut();
    if(mounted.current){accepted.current=false;setRecovery(false);setSent(false);setEmail('');setCode('');}
   }else await checkSession();
  }catch{
   if(mounted.current)setMessage(t('Local sign-out could not be confirmed. Try clearing it again; private access remains blocked.','स्थानीय साइन आउट की पुष्टि नहीं हुई। फिर कोशिश करें; निजी पहुँच अवरुद्ध है।'));
  }finally{inFlight.current=false;if(mounted.current)setBusy(false);}
 }
 const emailLabel=hi?'ईमेल':'Email';
 const codeLabel=hi?'सत्यापन कोड':'Verification code';
 return <View style={styles.form}>
  <Text accessibilityRole="header" style={styles.heading}>{hi?'टेस्ट खाते में साइन इन':'Sign in to your Test account'}</Text>
  {recovery?<View style={styles.form}>
   <Text style={styles.hint}>{t('Verification code accepted. Finish checking this device’s session before requesting another code.','सत्यापन कोड स्वीकार हुआ। दूसरा कोड माँगने से पहले इस डिवाइस के सत्र की पुष्टि करें।')}</Text>
   <Pressable style={[styles.button,busy&&styles.disabled]} accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy} onPress={()=>void recover(false)}><Text style={styles.buttonText}>{t('Retry session check','सत्र की पुष्टि फिर करें')}</Text></Pressable>
   <Pressable style={[styles.button,busy&&styles.disabled]} accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy} onPress={()=>void recover(true)}><Text style={styles.buttonText}>{t('Clear local sign-in and start again','स्थानीय साइन इन हटाएँ और फिर शुरू करें')}</Text></Pressable>
  </View>:<>
  <Text style={styles.label}>{emailLabel}</Text>
  <TextInput style={styles.input} accessibilityLabel={emailLabel} value={email} onChangeText={value=>{setEmail(value);setSent(false);setCode('');setMessage('');}} editable={!busy} keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} maxLength={254}/>
  <Pressable style={[styles.button,busy&&styles.disabled]} accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy} onPress={()=>void submit(false)}><Text style={styles.buttonText}>{hi?'ईमेल कोड भेजें':'Send email code'}</Text></Pressable>
  {sent&&<>
    <Text style={styles.hint}>{hi?'यदि ईमेल में केवल पुष्टि लिंक है, तो वह इस ऐप में साइन इन नहीं करेगा। नया अनुरोध भेजने से पहले टेस्ट सहायता से संपर्क करें।':'If your email contains only a confirmation link, it cannot sign you in to this app. Contact Test support before requesting another email.'}</Text>
    <Text style={styles.label}>{codeLabel}</Text>
    <TextInput style={styles.input} accessibilityLabel={codeLabel} value={code} onChangeText={setCode} editable={!busy} keyboardType="number-pad" secureTextEntry autoCorrect={false} maxLength={8}/>
    <Pressable style={[styles.button,busy&&styles.disabled]} accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy} onPress={()=>void submit(true)}><Text style={styles.buttonText}>{hi?'कोड सत्यापित करें':'Verify code'}</Text></Pressable>
  </>}
  </>}
  {!!message&&<Text style={styles.label} accessibilityRole="alert" accessibilityLiveRegion="polite">{message}</Text>}
 </View>;
}

const styles=StyleSheet.create({
 form:{gap:8,padding:12,borderWidth:1,borderColor:'#e8e1ed',borderRadius:12,backgroundColor:'#ffffff'},
 heading:{fontSize:17,fontWeight:'700',color:'#452779'},
 label:{fontWeight:'600',color:'#292431'},
 hint:{fontSize:14,color:'#524b5b',lineHeight:20},
 input:{minHeight:48,borderWidth:1,borderColor:'#716b78',borderRadius:8,paddingHorizontal:12,color:'#292431'},
 button:{minHeight:48,justifyContent:'center',alignItems:'center',borderRadius:8,backgroundColor:'#6339a8',padding:10},
 buttonText:{color:'#ffffff',fontWeight:'700',textAlign:'center'},
 disabled:{opacity:0.65},
});
