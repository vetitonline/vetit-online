import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {createNativeProviderActivation,type ActivationWorkspace} from './provider-activation.js';
import {activationBlockers,activationChecks,activationCheckLabels,activationDetailLines,isActivationApprovalPermissionLimited,type ActivationCase,type ActivationDetails} from '../../src/lib/seller/provider-activation.js';

const idle:ActivationWorkspace={phase:'idle',data:null,prepared:null,receipt:null,message:null};
export function NativeProviderActivation({session,apiBaseUrl,testApiOrigin,reviewer=false,language='en'}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;reviewer?:boolean;language?:string}){
 const hi=language==='hi',t=(en:string,h:string)=>hi?h:en;
 const source=apiBaseUrl+'|'+testApiOrigin+'|'+reviewer,actor=session.snapshot()?.userId??null;
 const [stored,setStored]=useState({session,source,actor,value:idle}),[reasons,setReasons]=useState<Record<string,string>>({}),[consent,setConsent]=useState(false);
 const state=stored.session===session&&stored.source===source&&stored.actor===actor&&(!reviewer||session.snapshot()?.reviewerHint===true)?stored.value:idle;
 const host=useRef<ReturnType<typeof createNativeProviderActivation>|null>(null);
 useEffect(()=>{
  let active=true;setReasons({});setConsent(false);
  const controller=createNativeProviderActivation({session,apiBaseUrl,testApiOrigin,reviewer,render:value=>{
   if(!active)return;setStored({session,source,actor:session.snapshot()?.userId??null,value});
   if(value.phase!=='review'&&value.phase!=='ready'){setReasons({});setConsent(false);}
  }});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void controller.load();else controller.clear();});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin,reviewer]);
 const button=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={()=>{if(!disabled)run();}} style={{minHeight:48,justifyContent:'center',opacity:disabled?0.5:1}}><Text style={{color:'#673ab7',fontWeight:'600'}}>{label}</Text></Pressable>;
 const details=(d:ActivationDetails)=><View style={{gap:5}}>{activationDetailLines(d).map(([label,value])=><View key={label}><Text style={{fontWeight:'600'}}>{label}</Text><Text selectable>{value}</Text></View>)}</View>;
 const checks=(c:ActivationCase)=><View style={{gap:4}}>{activationChecks.map(code=><Text key={code}>{activationCheckLabels[code]}: {c.checks[code].status}{c.state==='pending'&&c.checks[code].expiresAt?' · '+t('expires','समाप्ति')+' '+c.checks[code].expiresAt:''}</Text>)}{c.blockers.map(code=><Text key={code}>{activationBlockers[code]}</Text>)}</View>;
 const ready=state.phase==='ready'?state.data:null;
 const owner=ready&&'state' in ready?ready:null,queue=ready&&'items' in ready?ready:null;
 const preparedId=state.prepared&&state.prepared.action!=='request'?state.prepared.requestId:null;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{fontWeight:'700',fontSize:18}}>{reviewer?t('Provider publication review','प्रदाता प्रकाशन समीक्षा'):t('Provider verification and publication','प्रदाता सत्यापन और प्रकाशन')}</Text>
  {['idle','loading'].includes(state.phase)&&<Text accessibilityLiveRegion="polite">{t('Checking provider review…','समीक्षा जाँच रहे हैं…')}</Text>}
  {state.phase==='saving'&&<Text accessibilityLiveRegion="polite">{t('Saving reviewed decision…','समीक्षा निर्णय सहेज रहे हैं…')}</Text>}
  {state.phase==='signin'&&<Text>{t('Sign in to continue.','जारी रखने के लिए साइन इन करें।')}</Text>}
  {state.phase==='forbidden'&&<Text accessibilityRole="alert">{t('Independent reviewer or provider owner access is required.','प्रदाता स्वामी या स्वतंत्र समीक्षक की अनुमति आवश्यक है।')}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{t('Provider review is temporarily unavailable.','प्रदाता समीक्षा अभी उपलब्ध नहीं है।')}</Text>}
  {state.phase==='uncertain'&&<Text accessibilityRole="alert">{t('The change could not be confirmed. Refresh before any further action.','परिवर्तन की पुष्टि नहीं हुई। पहले रीफ़्रेश करें।')}</Text>}
  {state.phase==='paused'&&<Text>{t('Refresh to continue.','जारी रखने के लिए रीफ़्रेश करें।')}</Text>}
  {owner?.state==='setup_required'&&<Text>{t('Complete private provider setup first.','पहले निजी प्रदाता पंजीकरण पूरा करें।')}</Text>}
  {owner?.state==='manual_review'&&<Text>{t('Your existing provider account needs manual review.','मौजूदा प्रदाता खाते की समीक्षा आवश्यक है।')}</Text>}
  {owner?.state==='available'&&<>
   <Text>{t('Profile','प्रोफ़ाइल')}: {owner.profileStatus} · {t('Credentials','प्रमाणपत्र')}: {owner.credentialStatus} · {owner.locationPublic&&owner.profileStatus==='published'&&owner.credentialStatus==='verified'?t('Public location','सार्वजनिक स्थान'):t('Not confirmed public','सार्वजनिक होने की पुष्टि नहीं')}</Text>
   {owner.blockers.map(code=><Text key={code}>{activationBlockers[code]}</Text>)}
   {owner.request&&<><Text>{t('Latest request','नवीनतम अनुरोध')}: {owner.request.state}</Text>{owner.request.reason!==''&&<Text>{owner.request.reason}</Text>}{owner.request.state==='pending'&&checks(owner.request)}</>}
   {owner.canRequest&&<>
    <Text style={{fontWeight:'700'}}>{t('Review the exact information customers will see if approved.','अनुमोदन के बाद ग्राहकों को दिखने वाली जानकारी जाँचें।')}</Text>
    {details(owner.details)}
    <Pressable accessibilityRole="checkbox" accessibilityState={{checked:consent}} onPress={()=>setConsent(v=>!v)} style={{minHeight:48,justifyContent:'center'}}><Text>{consent?'☑ ':'☐ '}{t('I consent to publication of these business details and exact location if approved.','अनुमोदन के बाद इन व्यवसाय विवरणों और स्थान के प्रकाशन से सहमत हूँ।')}</Text></Pressable>
    {button(t('Review publication request','प्रकाशन अनुरोध की समीक्षा करें'),()=>host.current?.prepare({action:'request',businessId:owner.businessId,locationId:owner.details.locationId,expectedRevision:owner.revision,consent:true}),!consent)}
   </>}
  </>}
  {queue&&<>
   {!queue.items.length&&<Text>{t('No pending provider requests.','कोई लंबित प्रदाता अनुरोध नहीं है।')}</Text>}
   {queue.hasMore&&<Text>{t('Showing the oldest 50 requests. Refresh after decisions to see more.','सबसे पुराने 50 अनुरोध दिख रहे हैं। निर्णय के बाद रीफ़्रेश करें।')}</Text>}
   {queue.items.map(c=><View key={c.requestId} style={{gap:8,padding:12,borderWidth:1,borderColor:'#ddd',borderRadius:10}}>
    <Text accessibilityRole="header" style={{fontWeight:'700'}}>{c.details.businessName}</Text><Text>{t('Requested','अनुरोध')}: {c.requestedAt}</Text>
    {details(c.details)}{checks(c)}
    {isActivationApprovalPermissionLimited(c)&&<Text>{t('Approval requires publication permission for this business.','अनुमोदन के लिए इस व्यवसाय की प्रकाशन अनुमति आवश्यक है।')}</Text>}
    <Text>{t('Decision reason (required for rejection)','निर्णय का कारण (अस्वीकृति के लिए आवश्यक)')}</Text>
    <TextInput accessibilityLabel={t('Decision reason for ','निर्णय का कारण ')+c.details.businessName} value={reasons[c.requestId]??''} onChangeText={v=>setReasons(s=>({...s,[c.requestId]:v}))} maxLength={1000} multiline style={{minHeight:48,padding:8,borderWidth:1,borderColor:'#ddd',borderRadius:8}}/>
    {button(t('Review approval','अनुमोदन की समीक्षा'),()=>host.current?.prepare({action:'approve',requestId:c.requestId,expectedRevision:c.decisionRevision,reason:reasons[c.requestId]??''}),!c.canApprove)}
    {button(t('Review rejection','अस्वीकृति की समीक्षा'),()=>host.current?.prepare({action:'reject',requestId:c.requestId,expectedRevision:c.decisionRevision,reason:reasons[c.requestId]??''}),!reasons[c.requestId]?.trim())}
   </View>)}
  </>}
  {state.phase==='review'&&state.prepared&&<>
   <Text accessibilityRole="header" style={{fontWeight:'700'}}>{t('Confirm reviewed action','समीक्षा निर्णय की पुष्टि करें')}</Text>
   {state.prepared.action==='request'&&state.data&&'state' in state.data&&state.data.state==='available'&&<>{details(state.data.details)}<Text>{t('Your location remains private until independent approval. No service is published by this request.','स्वतंत्र अनुमोदन तक स्थान निजी रहेगा। इस अनुरोध से कोई सेवा प्रकाशित नहीं होगी।')}</Text></>}
   {state.prepared.action!=='request'&&state.data&&'items' in state.data&&state.data.items.filter(c=>c.requestId===preparedId).map(c=><View key={c.requestId}>{details(c.details)}{checks(c)}<Text>{state.prepared?.action==='approve'?t('Approve verified provider and exact location. This does not publish a service.','सत्यापित प्रदाता और स्थान अनुमोदित करें। कोई सेवा प्रकाशित नहीं होगी।'):t('Reject request; keep the profile and location private.','अनुरोध अस्वीकार करें; प्रोफ़ाइल और स्थान निजी रखें।')}</Text></View>)}
   {state.prepared.action!=='request'&&!!state.prepared.reason&&<Text>{state.prepared.reason}</Text>}
   {button(t('Confirm reviewed action','निर्णय की पुष्टि करें'),()=>void host.current?.confirm())}
   {button(t('Cancel','रद्द करें'),()=>host.current?.cancel())}
  </>}
  {state.message&&<Text accessibilityRole="alert">{state.message}</Text>}
  {state.receipt&&<Text accessibilityLiveRegion="polite">{t('Reviewed action saved and confirmed.','समीक्षा निर्णय सहेजा और पुष्टि हुई।')}</Text>}
  {['ready','error','uncertain','paused','signin','forbidden'].includes(state.phase)&&button(t('Refresh provider review','प्रदाता समीक्षा रीफ़्रेश करें'),()=>void host.current?.load())}
 </View>;
}
