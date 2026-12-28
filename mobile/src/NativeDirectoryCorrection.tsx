import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {correctionReasons,type CorrectionReason} from '../../src/lib/services/directory-corrections.js';
import {createNativeDirectoryCorrection,type NativeDirectoryCorrectionView} from './directory-correction.js';
import type {NativeModerationSession} from './moderation-session.js';
const blank:NativeDirectoryCorrectionView={phase:'signin',receipt:null,queue:null,command:null,message:null,actorId:null,recoveryRef:null};
const reasonLabels:Record<CorrectionReason,[string,string]>={'incorrect-contact':['Incorrect contact','गलत संपर्क'], 'incorrect-details':['Incorrect details','गलत विवरण'],privacy:['Privacy','गोपनीयता'],'owner-request':['Owner request','मालिक का अनुरोध'],'source-rights':['Source rights','स्रोत अधिकार'],duplicate:['Duplicate','दोहराई गई प्रविष्टि'],stale:['Outdated','पुरानी जानकारी']};
const statusLabels={pending:['Awaiting staff review','स्टाफ समीक्षा लंबित'],withdrawn:['Contact withdrawn','संपर्क हटाया गया'],'no-change':['Reviewed — no change','समीक्षा हुई — कोई बदलाव नहीं']};
export function NativeDirectoryCorrection({session,directoryId,apiBaseUrl,testApiOrigin,language='en',onClose,onSignIn}:{session:NativeModerationSession;directoryId:string|null;apiBaseUrl:string;testApiOrigin:string;language?:string;onClose:()=>void;onSignIn:()=>void}){
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en;
 const scope=(directoryId??'status')+'|'+apiBaseUrl+'|'+testApiOrigin;
 const [stored,setStored]=useState({session,scope,view:blank}),[reference,setReference]=useState(''),[kind,setKind]=useState<'correct'|'remove'>('correct'),[reason,setReason]=useState<CorrectionReason|''>(''),[confirmed,setConfirmed]=useState(false);
 const host=useRef<ReturnType<typeof createNativeDirectoryCorrection>|null>(null);
 const view=stored.session===session&&stored.scope===scope?stored.view:blank;
 const current=!!view.actorId&&session.snapshot()?.userId===view.actorId;
 useEffect(()=>{
  let alive=true,lastActor:string|null=null;
  const controller=createNativeDirectoryCorrection({session,directoryId,apiBaseUrl,testApiOrigin,render:next=>{
   if(!alive)return;
   setStored({session,scope,view:next});
   if(!next.actorId){lastActor=null;setReference('');setKind('correct');setReason('');setConfirmed(false);}
   else if(lastActor!==next.actorId){lastActor=next.actorId;setReference(next.recoveryRef??(directoryId?randomUUID():''));}
  }});
  host.current=controller;setStored({session,scope,view:blank});setReference('');setKind('correct');setReason('');setConfirmed(false);
  void controller.verify();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')controller.resume();else controller.pause();});
  return()=>{alive=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,directoryId,apiBaseUrl,testApiOrigin]);
 const button=(label:string,run:()=>void,disabled=false,selected=false,key?:string)=><Pressable key={key} accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled} onPress={run} style={{minHeight:48,justifyContent:'center',paddingHorizontal:8,borderWidth:1,borderRadius:8,borderColor:selected?'#673ab7':'#ddd',opacity:disabled?0.5:1}}><Text style={{color:'#673ab7',fontWeight:selected?'700':'400'}}>{label}</Text></Pressable>;
 const close=button(t('Back to directory','निर्देशिका पर लौटें'),onClose);
 if(!current||['signin','verifying','paused'].includes(view.phase))return <View style={{gap:8}}>{close}<Text accessibilityRole="header">{t('Private directory request','निजी निर्देशिका अनुरोध')}</Text>
 <Text accessibilityLiveRegion="polite">{view.phase==='verifying'?t('Verifying your account…','आपका खाता सत्यापित कर रहे हैं…'):t('Sign in with the same account to report a contact or check a request.','संपर्क की रिपोर्ट या अनुरोध की स्थिति के लिए उसी खाते से साइन इन करें।')}</Text>
 {view.message&&<Text accessibilityRole="alert">{t(view.message,'खाता बदल गया। रिपोर्ट बंद करके फिर खोलें।')}</Text>}
 {view.phase!=='paused'&&button(t('Verify account','खाता सत्यापित करें'),()=>void host.current?.verify(),view.phase==='verifying')}
 {view.phase!=='paused'&&button(t('Go to sign in','साइन इन करें'),onSignIn,view.phase==='verifying')}</View>;
 const busy=['loading','saving'].includes(view.phase),locked=busy||['review','uncertain','confirmed'].includes(view.phase),canSubmit=directoryId!==null&&!view.recoveryRef;
 return <View style={{gap:9,padding:12,borderWidth:1,borderRadius:10,borderColor:'#ddd'}}>{close}
 <Text accessibilityRole="header" style={{fontWeight:'700',fontSize:20}}>{t('Correction or removal request','सुधार या हटाने का अनुरोध')}</Text>
 {canSubmit?<Text>{t('Report a wrong or outdated business contact. No seller registration is needed. Staff reviews requests; sending one does not remove a contact automatically.','गलत या पुरानी व्यावसायिक संपर्क जानकारी की रिपोर्ट करें। विक्रेता पंजीकरण आवश्यक नहीं है। स्टाफ समीक्षा करेगा; संपर्क अपने आप नहीं हटेगा।')}</Text>:<Text>{t('Check an existing private request. Keep the original reference; do not create a new report for an interrupted submission.','मौजूदा निजी अनुरोध की स्थिति देखें। मूल संदर्भ रखें; बाधित अनुरोध के लिए नई रिपोर्ट न बनाएँ।')}</Text>}
 {canSubmit&&<Text>{t('Directory contact reference','निर्देशिका संपर्क संदर्भ')}: {directoryId}</Text>}
 <Text>{t('Request reference','अनुरोध संदर्भ')}</Text>
 <TextInput accessibilityLabel={t('Request reference','अनुरोध संदर्भ')} value={reference} editable={!locked} onChangeText={setReference} maxLength={36} autoCapitalize="none" autoCorrect={false} style={{minHeight:48,padding:8,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/>
 {button(t('Check request status','अनुरोध की स्थिति जाँचें'),()=>void host.current?.read(reference),locked||!reference.trim())}
 {canSubmit&&<><Text>{t('What is needed?','क्या आवश्यक है?')}</Text>
 {button(t('Correct information','जानकारी सुधारें'),()=>setKind('correct'),locked,kind==='correct')}
 {button(t('Remove contact','संपर्क हटाएँ'),()=>setKind('remove'),locked,kind==='remove')}
 <Text>{t('Reason','कारण')}</Text><View style={{gap:6,flexDirection:'row',flexWrap:'wrap'}}>{correctionReasons.map(r=>button(reasonLabels[r][hi?1:0],()=>setReason(r),locked,reason===r,r))}</View>
 <Pressable accessibilityRole="checkbox" accessibilityState={{checked:confirmed,disabled:locked}} disabled={locked} onPress={()=>setConfirmed(!confirmed)} style={{minHeight:48,justifyContent:'center'}}><Text>{confirmed?'☑':'☐'} {t('I confirm this request concerns the selected contact and will keep the reference.','मैं पुष्टि करता हूँ कि अनुरोध चुने हुए संपर्क के लिए है और संदर्भ सुरक्षित रखूँगा।')}</Text></Pressable>
 {button(t('Review report','रिपोर्ट की समीक्षा करें'),()=>host.current?.prepare({requestId:reference,requestType:kind,reason,confirmed}),locked||!confirmed||!reason||!reference.trim())}</>}
 {view.receipt&&<View style={{gap:4}}><Text>{t('Request status','अनुरोध की स्थिति')}: {statusLabels[view.receipt.status][hi?1:0]}</Text><Text selectable>{view.receipt.requestId}</Text><Text selectable>{view.receipt.directoryId}</Text><Text>{reasonLabels[view.receipt.reason][hi?1:0]}</Text></View>}
 {view.command?.action==='submit'&&<View style={{gap:6}}><Text accessibilityRole="header">{t('Confirm private report','निजी रिपोर्ट की पुष्टि करें')}</Text>
 <Text selectable>{view.command.requestId}</Text><Text selectable>{view.command.directoryId}</Text><Text>{view.command.requestType==='correct'?t('Correct information','जानकारी सुधारें'):t('Remove contact','संपर्क हटाएँ')} · {reasonLabels[view.command.reason][hi?1:0]}</Text>
 <Text>{t('Keep the exact reference securely before confirming. This does not automatically remove the contact.','पुष्टि से पहले सही संदर्भ सुरक्षित रखें। संपर्क अपने आप नहीं हटेगा।')}</Text>
 {button(view.phase==='uncertain'?t('Reconcile exact report','उसी रिपोर्ट की पुष्टि करें'):t('Confirm private report','निजी रिपोर्ट की पुष्टि करें'),()=>void host.current?.confirm(),busy)}
 {view.phase==='review'&&button(t('Cancel review','समीक्षा रद्द करें'),()=>host.current?.cancel())}</View>}
 {view.phase==='loading'&&<Text accessibilityLiveRegion="polite">{t('Checking request…','अनुरोध जाँच रहे हैं…')}</Text>}
 {view.phase==='saving'&&<Text accessibilityLiveRegion="polite">{t('Confirming report…','रिपोर्ट की पुष्टि कर रहे हैं…')}</Text>}
 {view.message&&<Text accessibilityRole="alert">{t(view.message,view.phase==='uncertain'?'रिपोर्ट की पुष्टि नहीं हुई। मूल संदर्भ सुरक्षित रखें और उसी अनुरोध की स्थिति जाँचें।':'अनुरोध उपलब्ध नहीं है। संदर्भ और खाते की जाँच करें।')}</Text>}
 {view.phase==='confirmed'&&<Text accessibilityLiveRegion="polite">{t('Request confirmed. Keep your reference. Staff review is separate; no contact or booking is automatically changed.','अनुरोध की पुष्टि हुई। संदर्भ सुरक्षित रखें। स्टाफ समीक्षा अलग है; संपर्क या बुकिंग अपने आप नहीं बदलती।')}</Text>}
 </View>;
}
