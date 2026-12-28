import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {normalizeProviderSetup,providerTypes,providerTypeLabels,type ProviderSetupForm} from '../../src/lib/seller/provider-setup.js';
import type {CorrectionTarget,CorrectionDetails} from '../../src/lib/seller/provider-setup-corrections.js';
import {createNativeProviderSetupCorrection,type NativeSetupCorrectionView} from './provider-setup-corrections.js';
import type {NativeModerationSession} from './moderation-session.js';
type Form=Omit<ProviderSetupForm,'businessId'>;
const asForm=(d:CorrectionDetails):Form=>({...d,latitude:d.latitude===null?'':String(d.latitude),longitude:d.longitude===null?'':String(d.longitude)});
const idle:NativeSetupCorrectionView={phase:'idle',item:null,command:null,receipt:null,message:null};
const hindiTypes={veterinary_clinic:'पशु चिकित्सा क्लिनिक',veterinarian:'पशु चिकित्सक',groomer:'ग्रूमिंग',daycare:'डेकेयर',boarding:'बोर्डिंग',trainer:'प्रशिक्षण',walker:'कुत्ते टहलाना',pet_sitter:'पालतू देखभाल',transport:'पशु परिवहन',livestock_provider:'पशुधन सेवाएँ',other:'अन्य सेवा'};
export function NativeProviderSetupCorrection({session,actorId,target,apiBaseUrl,testApiOrigin,language='en',onClose}:{session:NativeModerationSession;actorId:string;target:CorrectionTarget;apiBaseUrl:string;testApiOrigin:string;language?:string;onClose:()=>void}){
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en,labels=hi?hindiTypes:providerTypeLabels;
 const source=[actorId,target.businessId,target.locationId,apiBaseUrl,testApiOrigin].join('|');
 const [stored,setStored]=useState({session,source,value:idle}),[form,setForm]=useState<Form|null>(null),[issue,setIssue]=useState('');
 const state=stored.session===session&&stored.source===source&&session.snapshot()?.userId===actorId?stored.value:idle;
 const host=useRef<ReturnType<typeof createNativeProviderSetupCorrection>|null>(null);
 useEffect(()=>{
  let active=true;setForm(null);setIssue('');
  const controller=createNativeProviderSetupCorrection({session,actorId,target,apiBaseUrl,testApiOrigin,render:value=>{
   if(!active)return;
   setStored({session,source,value});setIssue('');
   if(value.phase==='ready'&&value.item)setForm(current=>current??asForm(value.item!.details));
   else if(value.phase!=='review')setForm(null);
  }});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value!=='active')controller.clear();});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,source]);
 const button=(label:string,run:()=>void)=><Pressable accessibilityRole="button" onPress={run} style={{minHeight:48,justifyContent:'center'}}><Text style={{color:'#673ab7'}}>{label}</Text></Pressable>;
 const field=(key:Exclude<keyof Form,'providerType'>,label:string,maxLength:number,keyboardType:'default'|'number-pad'|'numbers-and-punctuation'='default')=><View><Text>{label}</Text><TextInput accessibilityLabel={label} value={form?.[key]??''} maxLength={maxLength} keyboardType={keyboardType} multiline={key==='biography'} onChangeText={value=>setForm(s=>s?{...s,[key]:value}:s)} style={{padding:8,minHeight:48,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/></View>;
 const review=state.phase==='review'?state.command?.details:null;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header">{t('Correct private provider setup','निजी सेवा प्रोफ़ाइल सुधारें')}</Text>
  {state.phase!=='saving'&&button(state.phase==='ready'||state.phase==='review'?t('Discard unsaved changes and return','न सहेजे गए बदलाव छोड़ें और लौटें'):t('Return to provider setup','सेवा पंजीकरण पर लौटें'),onClose)}
  {['idle','loading'].includes(state.phase)&&<Text accessibilityLiveRegion="polite">{t('Checking correction eligibility…','सुधार की पात्रता जाँच रहे हैं…')}</Text>}
  {state.phase==='ready'&&form&&<>
   <Text>{t('Correct private initial details only. This does not publish a location, verify credentials or activate bookings.','केवल निजी प्रारंभिक विवरण सुधारें। इससे स्थान प्रकाशित, प्रमाणपत्र सत्यापित या बुकिंग सक्रिय नहीं होती।')}</Text>
   <Text>{t('Provider type','प्रदाता प्रकार')}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{providerTypes.map(type=><Pressable key={type} accessibilityRole="radio" accessibilityState={{checked:form.providerType===type}} onPress={()=>setForm(s=>s?{...s,providerType:type}:s)} style={{minHeight:48,justifyContent:'center'}}><Text>{form.providerType===type?'✓ ':''}{labels[type]}</Text></Pressable>)}</View>
   {field('biography',t('Description (optional)','विवरण (वैकल्पिक)'),1200)}
   {field('addressLine1',t('Business street address (optional)','व्यवसाय का पता (वैकल्पिक)'),180)}{field('locality',t('Area (optional)','क्षेत्र (वैकल्पिक)'),100)}
   {field('city',t('City','शहर'),100)}{field('stateRegion',t('State or union territory','राज्य या केंद्र शासित प्रदेश'),100)}{field('postalCode',t('Six-digit PIN code','छह अंकों का पिन कोड'),6,'number-pad')}
   <Text>{t('Enter both optional business coordinates or leave both blank. Do not enter identity documents.','दोनों वैकल्पिक व्यावसायिक निर्देशांक भरें या दोनों खाली छोड़ें। पहचान दस्तावेज़ न डालें।')}</Text>
   {field('latitude',t('Latitude (optional)','अक्षांश (वैकल्पिक)'),14,'numbers-and-punctuation')}{field('longitude',t('Longitude (optional)','देशांतर (वैकल्पिक)'),14,'numbers-and-punctuation')}
   {(issue||state.message)&&<Text accessibilityRole="alert">{t(issue||state.message||'Check your details.','अपने विवरण जाँचें।')}</Text>}
   {button(t('Review corrections','सुधार की समीक्षा करें'),()=>{try{const {businessId,...details}=normalizeProviderSetup({businessId:target.businessId,...form});host.current?.prepare(details);}catch{setIssue(t('Check your provider details.','अपने प्रदाता विवरण जाँचें।'));}})}
  </>}
  {review&&<>
   <Text accessibilityRole="header">{t('Confirm private corrections','निजी सुधारों की पुष्टि करें')}</Text><Text>{labels[review.providerType]}</Text><Text>{review.biography}</Text>
   <Text>{[review.addressLine1,review.locality,review.city,review.stateRegion,review.postalCode].filter(Boolean).join(', ')}</Text><Text>{review.latitude===null?t('No coordinates','कोई निर्देशांक नहीं'):review.latitude+', '+review.longitude}</Text>
   <Text>{t('Changes remain private and publication requires separate review.','बदलाव निजी रहेंगे। प्रकाशन के लिए अलग समीक्षा आवश्यक है।')}</Text>
   {button(t('Save private corrections','निजी सुधार सहेजें'),()=>void host.current?.confirm())}{button(t('Edit details','विवरण संपादित करें'),()=>host.current?.cancel())}
  </>}
  {state.phase==='saving'&&<Text accessibilityLiveRegion="polite">{t('Saving private corrections…','निजी सुधार सहेजे जा रहे हैं…')}</Text>}
  {state.phase==='saved'&&<Text accessibilityLiveRegion="polite">{state.receipt==='unchanged'?t('No changes were needed.','कोई बदलाव आवश्यक नहीं था।'):t('Private corrections confirmed. Nothing has been published.','निजी सुधारों की पुष्टि हुई। कुछ प्रकाशित नहीं हुआ।')}</Text>}
  {state.phase==='restricted'&&<Text accessibilityRole="alert">{t('This provider requires independent review before corrections.','सुधार से पहले स्वतंत्र समीक्षा आवश्यक है।')}</Text>}
  {state.phase==='conflict'&&<Text accessibilityRole="alert">{t('Details changed. Refresh and review the current version.','विवरण बदल गए हैं। वर्तमान संस्करण रीफ़्रेश करें।')}</Text>}
  {state.phase==='uncertain'&&<Text accessibilityRole="alert">{t('Correction not confirmed. Refresh and check current details before making another change.','सुधार की पुष्टि नहीं हुई। दूसरा बदलाव करने से पहले वर्तमान विवरण जाँचें।')}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{t('Private corrections unavailable.','निजी सुधार उपलब्ध नहीं हैं।')}</Text>}
  {state.phase==='paused'&&<Text>{t('Private details hidden. Refresh to continue.','निजी विवरण छिपे हैं। जारी रखने के लिए रीफ़्रेश करें।')}</Text>}
  {state.phase==='signin'&&<Text>{t('Return to provider setup and sign in again.','सेवा पंजीकरण पर लौटें और फिर साइन इन करें।')}</Text>}
  {['saved','conflict','uncertain','error','restricted','paused'].includes(state.phase)&&button(t('Refresh current private details','वर्तमान निजी विवरण रीफ़्रेश करें'),()=>void host.current?.load())}
 </View>;
}
