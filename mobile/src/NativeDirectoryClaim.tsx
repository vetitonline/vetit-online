import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createNativeDirectoryClaim,type NativeDirectoryClaimView} from './directory-claim.js';
import type {NativeModerationSession} from './moderation-session.js';

const blank:NativeDirectoryClaimView={phase:'idle',receipt:null,command:null,message:null};
const statusLabels={offered:['Offered','प्रस्तावित'],expired:['Expired','समाप्त'], 'awaiting-review':['Awaiting independent review','स्वतंत्र समीक्षा लंबित'],associated:['Privately associated','निजी रूप से संबद्ध'],rejected:['Rejected','अस्वीकृत']};
export function NativeDirectoryClaim({session,actorId,businessId,businessName,apiBaseUrl,testApiOrigin,language='en'}:{session:NativeModerationSession;actorId:string;businessId:string;businessName:string;apiBaseUrl:string;testApiOrigin:string;language?:string}){
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en;
 const scope=actorId+'|'+businessId+'|'+apiBaseUrl+'|'+testApiOrigin;
 const [stored,setStored]=useState({scope,session,view:blank}),[reference,setReference]=useState('');
 const current=stored.scope===scope&&stored.session===session&&session.snapshot()?.userId===actorId;
 const view=current?stored.view:blank;
 const host=useRef<ReturnType<typeof createNativeDirectoryClaim>|null>(null);
 useEffect(()=>{
  let alive=true;setReference('');
  const controller=createNativeDirectoryClaim({session,actorId,businessId,apiBaseUrl,testApiOrigin,render:next=>{
   if(!alive)return;
   setStored({scope,session,view:next});
   if(['paused','signin'].includes(next.phase))setReference('');
  }});
  host.current=controller;
  const listener=AppState.addEventListener('change',value=>{if(value==='active')controller.resume();else controller.pause();});
  return()=>{alive=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,actorId,businessId,apiBaseUrl,testApiOrigin]);
 const busy=['loading','saving'].includes(view.phase),locked=busy||['review','uncertain','confirmed','paused','signin'].includes(view.phase)||!current;
 const button=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={run} style={{minHeight:48,justifyContent:'center',opacity:disabled?0.5:1}}><Text style={{color:'#673ab7'}}>{label}</Text></Pressable>;
 // Hide business and reference immediately when the verified scope changes.
 if(!current||['signin','paused'].includes(view.phase))return <Text>{t('Sign in or return to the provider workspace to check a private claim.','निजी दावा जाँचने के लिए साइन इन करें या प्रदाता कार्यक्षेत्र पर लौटें।')}</Text>;
 return <View style={{gap:8,padding:12,borderRadius:8,borderWidth:1,borderColor:'#ddd'}}>
  <Text accessibilityRole="header" style={{fontWeight:'700'}}>{t('Service directory ownership claim','सेवा निर्देशिका स्वामित्व दावा')}</Text>
  <Text>{businessName}</Text>
  <Text>{t('Use the private reference supplied by staff for this business. Keep that reference securely. Accepting the claim requests independent review; no listing, booking or fee is activated.','इस व्यवसाय के लिए स्टाफ द्वारा दिया गया निजी संदर्भ उपयोग करें और सुरक्षित रखें। दावा स्वीकार करने से स्वतंत्र समीक्षा का अनुरोध होता है; सूची, बुकिंग या शुल्क सक्रिय नहीं होते।')}</Text>
  <Text accessibilityRole="header">{t('Private claim reference','निजी दावा संदर्भ')}</Text>
  <TextInput accessibilityLabel={t('Private claim reference','निजी दावा संदर्भ')} value={reference} editable={!locked} onChangeText={setReference} autoCapitalize="none" autoCorrect={false} maxLength={36} style={{minHeight:48,padding:8,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/>
  {button(t('Check claim status','दावे की स्थिति जाँचें'),()=>void host.current?.read(reference),locked||!reference.trim())}
  {button(t('Review acceptance','स्वीकृति की समीक्षा करें'),()=>host.current?.prepare(reference),locked||view.receipt?.status!=='offered'||view.receipt.claimId!==reference.trim().toLowerCase())}
  {view.receipt&&<View style={{gap:4}}><Text>{t('Claim status','दावे की स्थिति')}: {statusLabels[view.receipt.status][hi?1:0]}</Text><Text selectable>{view.receipt.claimId}</Text></View>}
  {view.command&&<View style={{gap:4}}>
   <Text accessibilityRole="header">{t('Confirm private ownership review request','निजी स्वामित्व समीक्षा अनुरोध की पुष्टि करें')}</Text>
   <Text selectable>{view.command.claimId}</Text>
   <Text>{t('Confirm only for the business you own. This does not verify or publish your business.','केवल अपने स्वामित्व वाले व्यवसाय के लिए पुष्टि करें। इससे व्यवसाय सत्यापित या प्रकाशित नहीं होता।')}</Text>
   {button(view.phase==='uncertain'?t('Reconcile exact claim','उसी दावे की पुष्टि करें'):t('Confirm private acceptance','निजी स्वीकृति की पुष्टि करें'),()=>void host.current?.confirm(),busy)}
   {view.phase==='review'&&button(t('Cancel review','समीक्षा रद्द करें'),()=>host.current?.cancel())}
  </View>}
  {view.phase==='loading'&&<Text accessibilityLiveRegion="polite">{t('Checking claim…','दावा जाँच रहे हैं…')}</Text>}
  {view.phase==='saving'&&<Text accessibilityLiveRegion="polite">{t('Confirming claim…','दावे की पुष्टि कर रहे हैं…')}</Text>}
  {view.phase==='uncertain'&&<Text accessibilityRole="alert">{t('Acceptance was not confirmed. Keep the original reference and reconcile this exact claim, or check its status again after reopening.','स्वीकृति की पुष्टि नहीं हुई। मूल संदर्भ रखें और इसी दावे की पुष्टि करें, या फिर खोलकर स्थिति जाँचें।')}</Text>}
  {view.phase!=='uncertain'&&view.message&&<Text accessibilityRole="alert">{t(view.message,'दावा उपलब्ध नहीं है। संदर्भ और खाते की जाँच करें।')}</Text>}
  {view.phase==='confirmed'&&<><Text accessibilityLiveRegion="polite">{t('Private claim action confirmed. No provider verification, publication, booking or charge was enabled.','निजी दावे की पुष्टि हुई। प्रदाता सत्यापन, प्रकाशन, बुकिंग या शुल्क सक्रिय नहीं हुआ।')}</Text>{button(t('Check another or refresh status','दूसरा दावा या स्थिति जाँचें'),()=>{if(host.current?.reset())setReference('');})}</>}
 </View>;
}
