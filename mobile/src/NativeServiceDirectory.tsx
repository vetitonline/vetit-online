import React,{useEffect,useRef,useState} from 'react';
import {AppState,Linking,Pressable,Text,TextInput,View} from 'react-native';
import {directoryStates,directoryCategories,directoryCategoryLabels,type DirectoryCategory} from '../../src/lib/services/directory-public.js';
import {NativeDirectoryInterest} from './NativeDirectoryInterest';
import {NativeDirectoryCorrection} from './NativeDirectoryCorrection';
import type {NativeModerationSession} from './moderation-session.js';
import {createNativeDirectoryDiscovery,type NativeDirectoryView} from './directory-discovery.js';
const blank:NativeDirectoryView={phase:'idle',query:null,page:null,message:null};
const hindi:Record<DirectoryCategory,string>={'veterinary-clinic':'पशु चिकित्सा क्लिनिक','animal-hospital':'पशु अस्पताल',grooming:'ग्रूमिंग',daycare:'डेकेयर',boarding:'बोर्डिंग','dog-walking':'कुत्ते टहलाना','pet-training':'पालतू प्रशिक्षण','livestock-veterinary':'पशुधन चिकित्सा'};
export function NativeServiceDirectory({apiBaseUrl,testApiOrigin,language='en',onClose,onVerified,correctionSession,interestSession,onSignIn,onSeller}:{apiBaseUrl:string;testApiOrigin:string;language?:string;onClose:()=>void;onVerified:(city:string)=>void;correctionSession?:NativeModerationSession;interestSession?:NativeModerationSession;onSignIn?:()=>void;onSeller?:()=>void}){
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en;
 const [region,setRegion]=useState(''),[city,setCity]=useState(''),[category,setCategory]=useState<DirectoryCategory|null>(null),[view,setView]=useState(blank);
 const [report,setReport]=useState<{directoryId:string|null}|null>(null);
 const [interest,setInterest]=useState<{directoryId:string|null}|null>(null);
 const host=useRef<ReturnType<typeof createNativeDirectoryDiscovery>|null>(null);
 useEffect(()=>{
  let active=true;
  const controller=createNativeDirectoryDiscovery({apiBaseUrl,testApiOrigin,render:value=>{if(active)setView(value);},open:url=>Linking.openURL(url)});
  host.current=controller;setView(blank);
  const listener=AppState.addEventListener('change',value=>{if(value==='active')controller.resume();else controller.pause();});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[apiBaseUrl,testApiOrigin]);
 const busy=['loading','checking-contact','checking-privacy'].includes(view.phase),paused=view.phase==='paused';
 const button=(label:string,run:()=>void,disabled=false,selected=false,key?:string)=><Pressable key={key} accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled} onPress={run} style={{minHeight:48,justifyContent:'center',paddingHorizontal:8,borderRadius:8,borderWidth:1,borderColor:selected?'#673ab7':'#ddd',opacity:disabled?0.5:1}}><Text style={{color:'#673ab7',fontWeight:selected?'700':'400'}}>{label}</Text></Pressable>;
 const edit=(change:()=>void)=>{host.current?.clear();change();};
 const suggestions=region.trim()?directoryStates.filter(s=>s.toLowerCase().includes(region.trim().toLowerCase())&&s!==region).slice(0,6):[];
 const label=(c:DirectoryCategory)=>hi?hindi[c]:directoryCategoryLabels[c];
 const openReport=(directoryId:string|null)=>{host.current?.clear();setReport({directoryId});};
 const openInterest=(directoryId:string|null)=>{host.current?.clear();setInterest({directoryId});};
 if(interest&&interestSession&&onSignIn&&onSeller)return <NativeDirectoryInterest key={interest.directoryId??'status'} session={interestSession} directoryId={interest.directoryId} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} onClose={()=>setInterest(null)} onSignIn={onSignIn} onSeller={onSeller}/>;
 if(report&&correctionSession&&onSignIn)return <NativeDirectoryCorrection key={report.directoryId??'status'} session={correctionSession} directoryId={report.directoryId} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} onClose={()=>setReport(null)} onSignIn={onSignIn}/>;
 if(view.phase==='privacy'||view.phase==='checking-privacy')return <View style={{gap:10}}>
  {button(t('Back to directory search','निर्देशिका खोज पर लौटें'),()=>host.current?.clear())}
  <Text accessibilityRole="header">{t('Correction or removal without an account','बिना खाते के सुधार या हटाने का अनुरोध')}</Text>
  {view.phase==='checking-privacy'?<Text accessibilityLiveRegion="polite">{t('Checking contact availability…','संपर्क की उपलब्धता जाँच रहे हैं…')}</Text>:view.privacyEmail?<>
   <Text>{t('Email Vetit to request correction or removal; registration is not required. Include the business name, city and public directory reference if available.','सुधार या हटाने के अनुरोध के लिए वेटिट को ईमेल करें; पंजीकरण आवश्यक नहीं है। व्यवसाय का नाम, शहर और उपलब्ध हो तो सार्वजनिक निर्देशिका संदर्भ लिखें।')}</Text>
   <Text selectable>{view.privacyEmail}</Text>
   {button(t('Open email app','ईमेल ऐप खोलें'),()=>void host.current?.openPrivacyEmail())}
   {view.message&&<Text accessibilityRole="alert">{t(view.message,'ईमेल ऐप नहीं खुला। दिखाया गया पता कॉपी करें।')}</Text>}
   {view.privacyBusiness&&<Text selectable>{view.privacyBusiness}</Text>}
   {view.privacyReference&&<Text selectable>{t('Public directory reference: ','सार्वजनिक निर्देशिका संदर्भ: ')}{view.privacyReference}</Text>}
   <Text>{t('Do not send passwords, identity documents, financial or clinical information. An email is a request for review, not confirmation of removal.','पासवर्ड, पहचान दस्तावेज़, वित्तीय या चिकित्सीय जानकारी न भेजें। ईमेल समीक्षा का अनुरोध है, हटाने की पुष्टि नहीं।')}</Text>
  </>:<Text accessibilityRole="alert">{t('The no-account directory contact is currently unavailable. No request was sent.','बिना खाते वाला निर्देशिका संपर्क अभी उपलब्ध नहीं है। कोई अनुरोध नहीं भेजा गया।')}</Text>}
 </View>;
 return <View style={{gap:10}}>
  {button(t('Back to verified services','सत्यापित सेवाओं पर लौटें'),onClose)}
  <Text accessibilityRole="header" style={{fontSize:23,fontWeight:'700'}}>{t('Local service directory','स्थानीय सेवा निर्देशिका')}</Text>
  <Text>{t('These are public business contacts, not Vetit-verified or bookable services. Confirm qualifications, prices and availability directly with the business.','ये सार्वजनिक व्यावसायिक संपर्क हैं, वेटिट द्वारा सत्यापित या बुक करने योग्य सेवाएँ नहीं। योग्यता, कीमत और उपलब्धता सीधे व्यवसाय से जाँचें।')}</Text>
  {button(t('Correction or removal without an account','बिना खाते के सुधार या हटाने का अनुरोध'),()=>void host.current?.privacyContact(),busy||paused)}
  {correctionSession&&onSignIn&&button(t('Check an existing correction request','मौजूदा सुधार अनुरोध जाँचें'),()=>openReport(null),busy||paused)}
  {interestSession&&onSignIn&&onSeller&&button(t('Check provider joining request','प्रदाता जुड़ने के अनुरोध की स्थिति जाँचें'),()=>openInterest(null),busy||paused)}
  <Text>{t('State or union territory (English name)','राज्य या केंद्र शासित प्रदेश (अंग्रेज़ी नाम)')}</Text>
  <TextInput accessibilityLabel={t('Directory state','निर्देशिका राज्य')} value={region} onChangeText={v=>edit(()=>setRegion(v))} maxLength={100} autoCorrect={false} style={{minHeight:48,padding:8,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/>
  {suggestions.length>0&&<View style={{gap:5,flexDirection:'row',flexWrap:'wrap'}}>{suggestions.map(s=>button(s,()=>edit(()=>setRegion(s)),paused,false,s))}</View>}
  <Text>{t('City','शहर')}</Text>
  <TextInput accessibilityLabel={t('Directory city','निर्देशिका शहर')} value={city} onChangeText={v=>edit(()=>setCity(v))} maxLength={100} style={{minHeight:48,padding:8,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/>
  <Text>{t('Service type','सेवा प्रकार')}</Text>
  <View style={{gap:6,flexDirection:'row',flexWrap:'wrap'}}>
   {button(t('All contact categories','सभी संपर्क श्रेणियाँ'),()=>edit(()=>setCategory(null)),paused,category===null)}
   {directoryCategories.map(c=>button(label(c),()=>edit(()=>setCategory(c)),paused,category===c,c))}
  </View>
  {button(t('Find contacts','संपर्क खोजें'),()=>void host.current?.search({state:region,city,category}),busy||paused||!region.trim()||!city.trim())}
  {view.phase==='loading'&&<Text accessibilityLiveRegion="polite">{t('Finding contacts…','संपर्क खोज रहे हैं…')}</Text>}
  {view.phase==='checking-contact'&&<Text accessibilityLiveRegion="polite">{t('Checking current contact…','वर्तमान संपर्क जाँच रहे हैं…')}</Text>}
  {view.message&&<Text accessibilityRole="alert">{hi?t(view.message,'संपर्क उपलब्ध नहीं है या विवरण बदल गए हैं। दोबारा जाँच करें।'):view.message}</Text>}
  {view.phase==='ready'&&view.page&&view.query&&<>
   <Text accessibilityRole="header">{view.query.city}, {view.query.state}</Text>
   {!view.page.items.length&&<Text>{t('No approved contacts found. Try another city or search verified services.','कोई स्वीकृत संपर्क नहीं मिला। दूसरा शहर या सत्यापित सेवाएँ खोजें।')}</Text>}
   {view.page.items.map(entry=><View key={entry.directoryId} style={{gap:6,padding:12,borderWidth:1,borderColor:'#ddd',borderRadius:10}}>
    <Text style={{fontWeight:'700',fontSize:17}}>{entry.name}</Text><Text>{label(entry.category)} · {entry.city}, {entry.state}</Text>
    <Text style={{fontWeight:'700'}}>{t('Contact only — not Vetit verified','केवल संपर्क — वेटिट द्वारा सत्यापित नहीं')}</Text>
    <Text>{t('Contact checked','संपर्क जाँच')}: {entry.checkedOn}</Text>
    {entry.businessPhone&&button(t('Call ','कॉल करें ')+entry.businessPhone,()=>void host.current?.openContact(entry.directoryId,'businessPhone'))}
    {entry.website&&button(t('Visit business website','व्यवसाय की वेबसाइट देखें'),()=>void host.current?.openContact(entry.directoryId,'website'))}
    {button(t('Correction or removal without an account','बिना खाते के सुधार या हटाने का अनुरोध'),()=>void host.current?.privacyContact(entry.directoryId))}
    {correctionSession&&onSignIn&&button(t('Report incorrect details or request removal','गलत विवरण की रिपोर्ट या हटाने का अनुरोध'),()=>openReport(entry.directoryId))}
    {interestSession&&onSignIn&&onSeller&&button(t('Own this business? Express interest in joining','इस व्यवसाय के मालिक हैं? जुड़ने में रुचि व्यक्त करें'),()=>openInterest(entry.directoryId))}
    <Text>{t('No appointment or price is offered through this entry.','इस प्रविष्टि में अपॉइंटमेंट या कीमत उपलब्ध नहीं है।')}</Text>
   </View>)}
   {view.page.hasMore&&button(t('Next contacts','अगले संपर्क'),()=>void host.current?.next())}
   {button(t('Search verified services in this city','इस शहर में सत्यापित सेवाएँ खोजें'),()=>onVerified(view.query!.city))}
  </>}
 </View>;
}
