import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {createNativeDirectoryInterest,type NativeDirectoryInterestView} from './directory-interest.js';
import type {NativeModerationSession} from './moderation-session.js';
const blank:NativeDirectoryInterestView={phase:'signin',receipt:null,queue:null,command:null,message:null,actorId:null,recoveryRef:null,recoveryDecisionId:null};
const labels={pending:['Awaiting onboarding coordination','ऑनबोर्डिंग समन्वय लंबित'],'claim-linked':['Ownership claim ready for independent review','स्वतंत्र समीक्षा के लिए स्वामित्व दावा तैयार'],closed:['Interest closed','रुचि अनुरोध बंद']};
export function NativeDirectoryInterest({session,directoryId,apiBaseUrl,testApiOrigin,language='en',onClose,onSignIn,onSeller}:{session:NativeModerationSession;directoryId:string|null;apiBaseUrl:string;testApiOrigin:string;language?:string;onClose:()=>void;onSignIn:()=>void;onSeller:()=>void}){
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en;
 const scope=(directoryId??'status')+'|'+apiBaseUrl+'|'+testApiOrigin;
 const [stored,setStored]=useState({session,scope,view:blank}),[reference,setReference]=useState(''),[decision,setDecision]=useState(''),[confirmed,setConfirmed]=useState(false),[optOut,setOptOut]=useState(false);
 const host=useRef<ReturnType<typeof createNativeDirectoryInterest>|null>(null);
 const view=stored.session===session&&stored.scope===scope?stored.view:blank;
 const current=!!view.actorId&&session.snapshot()?.userId===view.actorId;
 useEffect(()=>{
  let alive=true,lastActor:string|null=null;
  const controller=createNativeDirectoryInterest({session,directoryId,apiBaseUrl,testApiOrigin,render:next=>{
   if(!alive)return;
   setStored({session,scope,view:next});
   if(!next.actorId){lastActor=null;setReference('');setDecision('');setConfirmed(false);setOptOut(false);}
   else if(lastActor!==next.actorId){lastActor=next.actorId;setReference(next.recoveryRef??(directoryId?randomUUID():''));setDecision(next.recoveryDecisionId??randomUUID());}
  }});
  host.current=controller;setStored({session,scope,view:blank});setReference('');setDecision('');setConfirmed(false);setOptOut(false);
  void controller.verify();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')controller.resume();else controller.pause();});
  return()=>{alive=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,directoryId,apiBaseUrl,testApiOrigin]);
 const button=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={run} style={{minHeight:48,justifyContent:'center',paddingHorizontal:8,borderWidth:1,borderRadius:8,borderColor:'#ddd',opacity:disabled?0.5:1}}><Text style={{color:'#673ab7'}}>{label}</Text></Pressable>;
 const check=(label:string,checked:boolean,run:()=>void,disabled=false)=><Pressable accessibilityRole="checkbox" accessibilityState={{checked,disabled}} disabled={disabled} onPress={run} style={{minHeight:48,justifyContent:'center'}}><Text>{checked?'☑':'☐'} {label}</Text></Pressable>;
 const close=button(t('Back to directory','निर्देशिका पर लौटें'),onClose);
 if(!current||['signin','verifying','paused'].includes(view.phase))return <View style={{gap:8}}>{close}<Text accessibilityRole="header">{t('Private provider joining request','निजी प्रदाता जुड़ने का अनुरोध')}</Text>
 <Text accessibilityLiveRegion="polite">{view.phase==='verifying'?t('Verifying your account…','आपका खाता सत्यापित कर रहे हैं…'):t('Sign in with the same account to express interest or check a request.','रुचि व्यक्त करने या अनुरोध की स्थिति के लिए उसी खाते से साइन इन करें।')}</Text>
 {view.message&&<Text accessibilityRole="alert">{t(view.message,'खाता बदल गया। अनुरोध बंद करके फिर खोलें।')}</Text>}
 {view.phase!=='paused'&&button(t('Verify account','खाता सत्यापित करें'),()=>void host.current?.verify(),view.phase==='verifying')}
 {view.phase!=='paused'&&button(t('Go to sign in','साइन इन करें'),onSignIn,view.phase==='verifying')}</View>;
 const busy=['loading','saving'].includes(view.phase),locked=busy||['review','uncertain','confirmed'].includes(view.phase),canSubmit=directoryId!==null&&!view.recoveryRef;
 const matchingPending=view.receipt?.status==='pending'&&view.receipt.requestId===reference.trim().toLowerCase();
 return <View style={{gap:9,padding:12,borderWidth:1,borderRadius:10,borderColor:'#ddd'}}>{close}
 <Text accessibilityRole="header" style={{fontWeight:'700',fontSize:20}}>{t('Join Vetit Online as a service provider','सेवा प्रदाता के रूप में वेटिट ऑनलाइन से जुड़ें')}</Text>
 <Text>{t('There is no fee for expressing interest. This request does not verify ownership, create a subscription or activate appointments. Register your business separately when ready.','रुचि व्यक्त करने का कोई शुल्क नहीं है। यह अनुरोध स्वामित्व सत्यापित नहीं करता, सदस्यता शुरू नहीं करता या अपॉइंटमेंट सक्रिय नहीं करता। तैयार होने पर व्यवसाय अलग से पंजीकृत करें।')}</Text>
 {canSubmit&&<Text>{t('Selected directory contact','चुना गया निर्देशिका संपर्क')}: {directoryId}</Text>}
 <Text>{t('Request reference','अनुरोध संदर्भ')}</Text>
 <TextInput accessibilityLabel={t('Request reference','अनुरोध संदर्भ')} value={reference} editable={!locked&&!view.recoveryRef} onChangeText={setReference} maxLength={36} autoCapitalize="none" autoCorrect={false} style={{minHeight:48,padding:8,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/>
 {button(t('Check joining request status','जुड़ने के अनुरोध की स्थिति जाँचें'),()=>void host.current?.read(reference),locked||!reference.trim())}
 {canSubmit&&<>{check(t('I voluntarily request onboarding help for the selected business and will keep the reference.','मैं स्वेच्छा से चुने हुए व्यवसाय के लिए ऑनबोर्डिंग सहायता चाहता हूँ और संदर्भ सुरक्षित रखूँगा।'),confirmed,()=>setConfirmed(!confirmed),locked)}
 {button(t('Review joining request','जुड़ने के अनुरोध की समीक्षा करें'),()=>host.current?.prepare({requestId:reference,confirmed}),locked||!confirmed||!reference.trim())}</>}
 {view.receipt&&<View style={{gap:4}}><Text>{t('Request status','अनुरोध की स्थिति')}: {labels[view.receipt.status][hi?1:0]}</Text><Text selectable>{view.receipt.requestId}</Text><Text selectable>{view.receipt.directoryId}</Text>
 {view.receipt.claimId&&<><Text>{t('Private ownership claim reference','निजी स्वामित्व दावा संदर्भ')}</Text><Text selectable>{view.receipt.claimId}</Text><Text>{t('Retain this reference and open the seller workspace to check the independently issued claim.','यह संदर्भ सुरक्षित रखें और स्वतंत्र रूप से जारी दावे की जाँच के लिए विक्रेता कार्यक्षेत्र खोलें।')}</Text></>}
 </View>}
 {matchingPending&&!locked&&<View style={{gap:6}}><Text accessibilityRole="header">{t('Withdraw pending interest','लंबित रुचि वापस लें')}</Text><Text>{t('Withdrawal action reference','वापसी कार्रवाई संदर्भ')}</Text><Text selectable>{decision}</Text>
 {check(t('I confirm I want to withdraw this pending request. This cannot revoke a linked claim.','मैं लंबित अनुरोध वापस लेना चाहता हूँ। इससे जुड़ा हुआ दावा रद्द नहीं हो सकता।'),optOut,()=>setOptOut(!optOut))}
 {button(t('Review withdrawal','वापसी की समीक्षा करें'),()=>host.current?.prepareWithdraw({requestId:reference,decisionId:decision,confirmed:optOut}),!optOut||!decision)}</View>}
 {view.command&&(view.command.action==='submit'||view.command.action==='withdraw')&&<View style={{gap:6}}><Text accessibilityRole="header">{view.command.action==='submit'?t('Confirm joining request','जुड़ने के अनुरोध की पुष्टि करें'):t('Confirm withdrawal','वापसी की पुष्टि करें')}</Text>
 <Text selectable>{view.command.requestId}</Text><Text selectable>{view.command.action==='submit'?view.command.directoryId:view.command.decisionId}</Text>
 <Text>{t('Keep the exact reference securely before confirming. No ownership, booking or fee is activated by this action.','पुष्टि से पहले सही संदर्भ सुरक्षित रखें। इस कार्रवाई से स्वामित्व, बुकिंग या शुल्क सक्रिय नहीं होता।')}</Text>
 {button(view.phase==='uncertain'?t('Reconcile exact action','उसी कार्रवाई की पुष्टि करें'):t('Confirm private action','निजी कार्रवाई की पुष्टि करें'),()=>void host.current?.confirm(),busy)}
 {view.phase==='review'&&button(t('Cancel review','समीक्षा रद्द करें'),()=>host.current?.cancel())}</View>}
 {view.phase==='loading'&&<Text accessibilityLiveRegion="polite">{t('Checking request…','अनुरोध जाँच रहे हैं…')}</Text>}
 {view.phase==='saving'&&<Text accessibilityLiveRegion="polite">{t('Confirming request…','अनुरोध की पुष्टि कर रहे हैं…')}</Text>}
 {view.message&&<Text accessibilityRole="alert">{t(view.message,view.phase==='uncertain'?'कार्रवाई की पुष्टि नहीं हुई। मूल संदर्भ सुरक्षित रखें और उसी अनुरोध की स्थिति जाँचें।':'अनुरोध उपलब्ध नहीं है। संदर्भ और खाते की जाँच करें।')}</Text>}
 {view.phase==='confirmed'&&<><Text accessibilityLiveRegion="polite">{t('Action confirmed. Keep the request reference. Staff review and commercial activation are separate.','कार्रवाई की पुष्टि हुई। अनुरोध संदर्भ सुरक्षित रखें। स्टाफ समीक्षा और व्यावसायिक सक्रियण अलग हैं।')}</Text>{button(t('Refresh this request status','इस अनुरोध की स्थिति फिर जाँचें'),()=>void host.current?.refreshConfirmed())}</>}
 {button(t('Open seller workspace','विक्रेता कार्यक्षेत्र खोलें'),onSeller,busy||view.phase==='review'||view.phase==='uncertain')}
 </View>;
}
