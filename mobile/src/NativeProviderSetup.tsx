import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {NativeProviderSetupCorrection} from './NativeProviderSetupCorrection';
import {NativeDirectoryClaim} from './NativeDirectoryClaim';
import {createNativeProviderSetup,type ProviderSetupView} from './provider-setup.js';
import {providerTypes,providerTypeLabels,type ProviderSetupForm} from '../../src/lib/seller/provider-setup.js';
import type {NativeModerationSession} from './moderation-session.js';
const blank=():ProviderSetupForm=>({businessId:'',providerType:'veterinary_clinic',biography:'',addressLine1:'',locality:'',city:'',stateRegion:'',postalCode:'',latitude:'',longitude:''});
const idle:ProviderSetupView={phase:'idle',data:null,review:null,receipt:null,message:null};
const hindiTypes={veterinary_clinic:'पशु चिकित्सा क्लिनिक',veterinarian:'पशु चिकित्सक',groomer:'ग्रूमिंग',daycare:'डेकेयर',boarding:'बोर्डिंग',trainer:'प्रशिक्षण',walker:'कुत्ते टहलाना',pet_sitter:'पालतू देखभाल',transport:'पशु परिवहन',livestock_provider:'पशुधन सेवाएँ',other:'अन्य सेवा'};
export function NativeProviderSetup({session,apiBaseUrl,testApiOrigin,language='en',onSeller,directoryClaims=false,setupCorrections=false}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;onSeller:()=>void;directoryClaims?:boolean;setupCorrections?:boolean}){
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en,labels=hi?hindiTypes:providerTypeLabels;
 const source=apiBaseUrl+'|'+testApiOrigin,actor=session.snapshot()?.userId??null;
 const [stored,setStored]=useState({session,source,actor,value:idle}),[form,setForm]=useState(blank);
 const [opened,setOpened]=useState<{actor:string;businessId:string;locationId:string}|null>(null);
 const state=stored.session===session&&stored.source===source&&stored.actor===actor?stored.value:idle;
 const host=useRef<ReturnType<typeof createNativeProviderSetup>|null>(null);
 useEffect(()=>{
  let active=true;setForm(blank());setOpened(null);
  const controller=createNativeProviderSetup({session,apiBaseUrl,testApiOrigin,render:value=>{
   if(!active)return;if(value.phase!=='ready'||value.data?.state!=='existing')setOpened(null);setStored({session,source,actor:session.snapshot()?.userId??null,value});
   if(['idle','signin','paused'].includes(value.phase)||value.data?.state==='existing')setForm(blank());
  }});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void controller.load();else controller.clear();});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 const button=(label:string,run:()=>void)=><Pressable accessibilityRole="button" onPress={run} style={{minHeight:48,justifyContent:'center'}}><Text style={{color:'#673ab7'}}>{label}</Text></Pressable>;
 const field=(key:Exclude<keyof ProviderSetupForm,'businessId'|'providerType'>,label:string,maxLength:number,keyboardType:'default'|'number-pad'|'numbers-and-punctuation'='default')=><View><Text>{label}</Text><TextInput accessibilityLabel={label} value={form[key]} maxLength={maxLength} keyboardType={keyboardType} multiline={key==='biography'} onChangeText={value=>setForm(s=>({...s,[key]:value}))} style={{padding:8,minHeight:48,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/></View>;
 const ready=state.phase==='ready'?state.data:null;
 const correctionTarget=setupCorrections&&ready?.state==='existing'&&ready.profile.publishedStatus==='draft'&&ready.profile.credentialStatus==='pending'&&['pending','rejected'].includes(ready.business.verificationStatus)&&ready.locations.length===1&&ready.locations[0].isActive&&!ready.locations[0].isPublic?{businessId:ready.business.id,locationId:ready.locations[0].id}:null;
 if(actor&&correctionTarget&&opened?.actor===actor&&opened.businessId===correctionTarget.businessId&&opened.locationId===correctionTarget.locationId)return <NativeProviderSetupCorrection key={actor+':'+correctionTarget.businessId+':'+correctionTarget.locationId} session={session} actorId={actor} target={correctionTarget} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} onClose={()=>{setOpened(null);void host.current?.load();}}/>;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header">{t('Service provider setup','सेवा प्रदाता पंजीकरण')}</Text>
  {['idle','loading'].includes(state.phase)&&<Text accessibilityLiveRegion="polite">{t('Checking provider profile…','प्रोफ़ाइल जाँच रहे हैं…')}</Text>}
  {state.phase==='signin'&&<Text>{t('Sign in to manage your provider profile.','प्रोफ़ाइल के लिए साइन इन करें।')}</Text>}
  {state.phase==='paused'&&<Text>{t('Refresh to continue setup.','जारी रखने के लिए रीफ़्रेश करें।')}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{t('Provider setup is temporarily unavailable.','पंजीकरण अभी उपलब्ध नहीं है।')}</Text>}
  {state.phase==='uncertain'&&<Text accessibilityRole="alert">{t('Setup was not confirmed. Refresh before trying again.','पंजीकरण की पुष्टि नहीं हुई। पहले रीफ़्रेश करें।')}</Text>}
  {state.phase==='saving'&&<Text accessibilityLiveRegion="polite">{t('Creating private profile…','निजी प्रोफ़ाइल बना रहे हैं…')}</Text>}
  {ready?.state==='needs_business'&&<><Text>{t('Create your seller business first, then return here to set up services before applying for verification.','पहले व्यवसाय बनाएँ, फिर सत्यापन से पहले सेवा प्रोफ़ाइल बनाएँ।')}</Text>{button(t('Open seller workspace','विक्रेता कार्यक्षेत्र खोलें'),onSeller)}</>}
  {ready?.state==='review_required'&&<><Text accessibilityRole="alert">{t('Existing ownership, locations or verification require review before setup. No replacement profile can be created here.','पंजीकरण से पहले मौजूदा व्यवसाय या सत्यापन की समीक्षा आवश्यक है।')}</Text>{button(t('Open seller workspace','विक्रेता कार्यक्षेत्र खोलें'),onSeller)}</>}
  {ready?.state==='existing'&&<>
   <Text style={{fontWeight:'700'}}>{ready.business.displayName} · {labels[ready.profile.providerType]}</Text>
   <Text>{t('Profile status','प्रोफ़ाइल स्थिति')}: {ready.profile.publishedStatus} · {t('Credentials','प्रमाणपत्र')}: {ready.profile.credentialStatus}</Text>
   {ready.locations.map(location=><View key={location.id}><Text>{[location.locality,location.city,location.stateRegion,location.postalCode].filter(Boolean).join(', ')||t('Location details unavailable','स्थान विवरण उपलब्ध नहीं')}</Text><Text>{location.isActive?(location.isPublic?t('Public location','सार्वजनिक स्थान'):t('Private location','निजी स्थान')):t('Inactive location','निष्क्रिय स्थान')}</Text></View>)}
   {state.receipt&&<Text accessibilityLiveRegion="polite">{t('Private provider profile and location confirmed. No service has been published.','निजी प्रोफ़ाइल और स्थान की पुष्टि हुई। कोई सेवा प्रकाशित नहीं हुई।')}</Text>}
   {correctionTarget&&actor&&button(t('Check eligibility to correct private setup','निजी पंजीकरण सुधार की पात्रता जाँचें'),()=>setOpened({actor,...correctionTarget}))}
   {button(t('Open seller workspace for verification','सत्यापन के लिए विक्रेता कार्यक्षेत्र'),onSeller)}
  </>}
  {ready?.state==='can_create'&&<>
   <Text style={{fontWeight:'700'}}>{ready.business.displayName}</Text><Text>{t('Create a private India provider profile and first location before submitting your business for verification.','सत्यापन से पहले भारत की निजी सेवा प्रोफ़ाइल और पहला स्थान बनाएँ।')}</Text>
   <Text>{t('Provider type','प्रदाता प्रकार')}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{providerTypes.map(type=><Pressable key={type} accessibilityRole="radio" accessibilityState={{checked:form.providerType===type}} onPress={()=>setForm(s=>({...s,providerType:type}))} style={{minHeight:48,justifyContent:'center'}}><Text>{form.providerType===type?'✓ ':''}{labels[type]}</Text></Pressable>)}</View>
   {field('biography',t('Description (optional)','विवरण (वैकल्पिक)'),1200)}
   {field('addressLine1',t('Business street address (optional)','व्यवसाय का पता (वैकल्पिक)'),180)}
   {field('locality',t('Area (optional)','क्षेत्र (वैकल्पिक)'),100)}
   {field('city',t('City','शहर'),100)}{field('stateRegion',t('State or union territory','राज्य या केंद्र शासित प्रदेश'),100)}{field('postalCode',t('Six-digit PIN code','छह अंकों का पिन कोड'),6,'number-pad')}
   <Text>{t('Optional map coordinates for your business, not your current device location. Enter both or leave both blank.','व्यवसाय के वैकल्पिक मानचित्र निर्देशांक। दोनों भरें या दोनों खाली छोड़ें।')}</Text>
   {field('latitude',t('Latitude (optional)','अक्षांश (वैकल्पिक)'),14,'numbers-and-punctuation')}{field('longitude',t('Longitude (optional)','देशांतर (वैकल्पिक)'),14,'numbers-and-punctuation')}
   {state.message&&<Text accessibilityRole="alert">{state.message}</Text>}
   {button(t('Review provider setup','पंजीकरण की समीक्षा करें'),()=>host.current?.prepare({...form,businessId:ready.business.id}))}
  </>}
  {directoryClaims&&actor&&ready?.business&&<NativeDirectoryClaim key={actor+':'+ready.business.id} session={session} actorId={actor} businessId={ready.business.id} businessName={ready.business.displayName} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language}/>}
  {state.phase==='review'&&state.review&&<View style={{gap:8}}>
   <Text accessibilityRole="header">{t('Check provider details','प्रदाता विवरण जाँचें')}</Text>
   <Text>{labels[state.review.providerType]}</Text><Text>{state.review.biography}</Text>
   <Text>{[state.review.addressLine1,state.review.locality,state.review.city,state.review.stateRegion,state.review.postalCode].filter(Boolean).join(', ')}</Text>
   {state.review.latitude!==null&&<Text>{state.review.latitude}, {state.review.longitude}</Text>}
   <Text>{t('These details remain private until the required review. Do not enter personal identity documents.','समीक्षा तक विवरण निजी रहेंगे। पहचान दस्तावेज़ न डालें।')}</Text>
   {button(t('Confirm private provider setup','निजी पंजीकरण की पुष्टि करें'),()=>void host.current?.confirm())}
   {button(t('Edit details','विवरण संपादित करें'),()=>host.current?.cancel())}
  </View>}
  {['ready','error','uncertain','paused','signin'].includes(state.phase)&&button(t('Refresh provider setup','प्रदाता प्रोफ़ाइल रीफ़्रेश करें'),()=>void host.current?.load())}
 </View>;
}
