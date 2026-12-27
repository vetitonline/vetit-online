import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import {NativeSupportHistory} from './NativeSupportHistory';
import {NativeSupportNotifications} from './NativeSupportNotifications';
import type {NativeModerationSession} from './moderation-session.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {verifyParcelSupportReference,parcelSupportCopy,type ParcelSupportTarget} from '../../src/lib/support/parcel-context.js';
import {createSupportWorkspace,supportCopy,SUPPORT_TOPICS,supportMessageValid,supportFollowupAllowed,supportCustomerUpdate,type SupportTopic,type SupportState} from '../../src/lib/support/intake.js';
export function NativeSupport({session,apiBaseUrl,testApiOrigin,requestId,language='en',parcelTarget}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;requestId:()=>string;language?:'en'|'hi';parcelTarget?:ParcelSupportTarget}){
 const [state,setState]=useState<SupportState>({phase:'idle'}),[topic,setTopic]=useState<SupportTopic|null>(null),[message,setMessage]=useState(''),[confirmed,setConfirmed]=useState(false),[caseId,setCaseId]=useState<string|null>(null),[mode,setMode]=useState<'recent'|'history'|'notifications'>('recent'),[initialCaseId,setInitialCaseId]=useState<string|null>(null);
 const [parcelStatus,setParcelStatus]=useState(''),[parcelBusy,setParcelBusy]=useState(false);
 const parcelCheck=useRef<AbortController|null>(null),parcelCopy=parcelSupportCopy(language);
 const cancelParcel=()=>{parcelCheck.current?.abort();parcelCheck.current=null;setParcelStatus('');setParcelBusy(false);};
 const host=useRef<ReturnType<typeof createSupportWorkspace>|null>(null),copy=supportCopy(language),hi=language==='hi';
 useEffect(()=>{
  if(mode!=='recent')return;
  const owner=session.snapshot()?.userId;let active=true;
  const controller=createSupportWorkspace({baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),requestId,render:s=>{if(active){cancelParcel();setState(s);setTopic(null);setMessage('');setConfirmed(false);setCaseId(null);}},
   getIdentity:async signal=>{const identity=await session.getSession();if(!owner||identity.userId!==owner||signal.aborted)throw Error('Session changed');return identity;}});
  host.current=controller;void controller.load();
  const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==owner)controller.clear();});
  const app=AppState.addEventListener('change',value=>{if(value==='active'&&session.snapshot()?.userId===owner)void controller.load();else controller.clear();});
  return()=>{active=false;parcelCheck.current?.abort();parcelCheck.current=null;unsubscribe();app.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin,requestId,mode,parcelTarget?.orderId,parcelTarget?.parcelId]);
 const ready=state.phase==='ready',busy=state.phase==='loading'||state.phase==='submitting';
 const selected=ready?state.rows.find(row=>row.caseId===caseId&&supportFollowupAllowed(row.caseStatus)):undefined;
 const canSubmit=ready&&!parcelBusy&&!state.retry&&(topic!==null||Boolean(selected))&&supportMessageValid(message)&&confirmed;
 const status=state.phase==='ready'?(state.limited?copy.limited:state.retry?(hi?'अंतिम अनुरोध की पुष्टि नहीं हुई।':'Last request not confirmed. You can retry the same request.'):state.rows.length?(hi?'हालिया अनुरोध (20 तक)':'Recent requests (up to 20).'):copy.empty):state.phase==='loading'?copy.loading:state.phase==='submitting'?copy.sending:state.phase==='uncertain'?copy.uncertain:state.phase==='unavailable'?copy.unavailable:'';
 const verifyParcel=async()=>{const owner=session.snapshot()?.userId;if(!parcelTarget||!owner||!ready||state.retry||parcelCheck.current)return;const controller=new AbortController();parcelCheck.current=controller;setParcelBusy(true);setParcelStatus(parcelCopy.checking);const timer=setTimeout(()=>controller.abort(),10000);
  try{const prefix=await verifyParcelSupportReference({target:parcelTarget,expectedUserId:owner,baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),getIdentity:()=>session.getSession(),signal:controller.signal});if(controller.signal.aborted||parcelCheck.current!==controller||session.snapshot()?.userId!==owner)return;setTopic('delivery');setCaseId(null);setMessage(prefix);setConfirmed(false);setParcelStatus(parcelCopy.verified);}
  catch{if(parcelCheck.current===controller)setParcelStatus(parcelCopy.unavailable);}finally{clearTimeout(timer);if(parcelCheck.current===controller){parcelCheck.current=null;setParcelBusy(false);}}
 };
 const confirmLabel=hi?'मैंने संवेदनशील जानकारी की जाँच की है।':'I have checked my description for sensitive information.';
 if(mode==='notifications')return <NativeSupportNotifications session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} onBack={()=>setMode('recent')} onOpenCase={id=>{setInitialCaseId(id);setMode('history');}}/>;
 if(mode==='history')return <NativeSupportHistory session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} initialCaseId={initialCaseId??undefined} backLabel={initialCaseId?(hi?'सहायता सूचनाओं पर लौटें':'Back to support notifications'):undefined} onBack={()=>{setMode(initialCaseId?'notifications':'recent');setInitialCaseId(null);}}/>;
 return <View style={styles.panel}>
  <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text><Text style={styles.body}>{copy.notice}</Text>
  <Text style={styles.body}>{hi?'सहायता टीम के अपडेट हालिया अनुरोधों में दिखाई देंगे। समाधान का चिह्न वित्तीय लेनदेन की पुष्टि नहीं है।':'Staff updates appear in recent requests. Marked resolution is a staff decision, not proof of a financial or other transaction.'}</Text>
  <Text accessibilityLiveRegion="polite" style={styles.body}>{status}</Text>
  <Pressable accessibilityRole="button" style={styles.button} onPress={()=>{host.current?.clear();setInitialCaseId(null);setMode('history');}}><Text style={styles.label}>{hi?'सभी अनुरोध और बातचीत देखें':'View all cases and conversations'}</Text></Pressable>
  <Pressable accessibilityRole="button" style={styles.button} onPress={()=>{host.current?.clear();setMode('notifications');}}><Text style={styles.label}>{hi?'सहायता सूचनाएँ':'Support notifications'}</Text></Pressable>
  {ready&&state.rows.map(row=><View key={row.caseId} style={styles.card}><Text style={styles.label}>{copy.topics[row.topic]}</Text><Text style={styles.body}>{copy.statuses[row.caseStatus]}</Text>{row.latestUpdate&&<><Text style={styles.label}>{supportCustomerUpdate(row.caseStatus)?copy.customerUpdate:copy.staffUpdate}</Text><Text style={styles.body}>{row.latestUpdate.message} · {new Date(row.latestUpdate.updatedAt).toLocaleString('en-IN')}</Text></>}<Text selectable style={styles.body}>{row.caseId} · {new Date(row.createdAt).toLocaleString('en-IN')}</Text>
   {!state.retry&&supportFollowupAllowed(row.caseStatus)&&<Pressable accessibilityRole="button" accessibilityState={{selected:caseId===row.caseId}} onPress={()=>{cancelParcel();setCaseId(row.caseId);setTopic(null);setMessage('');setConfirmed(false);}} style={[styles.button,caseId===row.caseId&&styles.selected]}><Text style={styles.label}>{row.caseStatus==='resolved'?copy.chooseReopen:copy.chooseFollowup}</Text></Pressable>}
  </View>)}
  {ready&&!state.retry&&<>
   {!!parcelTarget&&<><Pressable accessibilityRole="button" disabled={parcelBusy} accessibilityState={{disabled:parcelBusy}} style={styles.button} onPress={()=>void verifyParcel()}><Text style={styles.label}>{parcelCopy.verify}</Text></Pressable>{!!parcelStatus&&<Text accessibilityLiveRegion="polite">{parcelStatus}</Text>}</>}
   <Text style={styles.label}>{selected?(selected.caseStatus==='resolved'?copy.reopen:copy.followup)+' · '+selected.caseId:hi?'विषय चुनें':'Choose a new topic or existing case'}</Text>
   <View style={styles.topics}>{SUPPORT_TOPICS.map(t=><Pressable key={t} accessibilityRole="button" accessibilityState={{selected:topic===t}} onPress={()=>{cancelParcel();setTopic(t);setCaseId(null);setMessage('');setConfirmed(false);}} style={[styles.button,topic===t&&styles.selected]}><Text style={styles.label}>{copy.topics[t]}</Text></Pressable>)}</View>
   <Text style={styles.body}>{copy.message}</Text><TextInput accessibilityLabel={copy.message} value={message} onChangeText={value=>{if(parcelCheck.current)cancelParcel();setMessage(value);}} maxLength={500} autoCorrect={false} style={styles.input}/>
   <Pressable accessibilityRole="checkbox" accessibilityState={{checked:confirmed}} onPress={()=>setConfirmed(v=>!v)} style={styles.button}><Text style={styles.label}>{confirmed?'☑ ':'☐ '}{confirmLabel}</Text></Pressable>
   <Pressable accessibilityRole="button" disabled={!canSubmit} accessibilityState={{disabled:!canSubmit}} style={[styles.button,!canSubmit&&styles.disabled]} onPress={()=>{if(canSubmit){if(selected)void host.current?.followup(selected.caseId,message,confirmed);else if(topic)void host.current?.submit(topic,message,confirmed);}}}><Text style={styles.label}>{selected?(selected.caseStatus==='resolved'?copy.reopen:copy.followup):copy.submit}</Text></Pressable>
  </>}
  {ready&&state.retry&&<Pressable accessibilityRole="button" style={styles.button} onPress={()=>void host.current?.retry()}><Text style={styles.label}>{copy.retry}</Text></Pressable>}
  <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}} style={[styles.button,busy&&styles.disabled]} onPress={()=>void host.current?.load()}><Text style={styles.label}>{copy.refresh}</Text></Pressable>
 </View>;
}
const styles=StyleSheet.create({panel:{gap:12},title:{fontWeight:'700',fontSize:20,color:'#452779'},body:{fontSize:16,color:'#292431',lineHeight:23},input:{minHeight:48,borderWidth:1,borderColor:'#9385aa',borderRadius:8,padding:10,color:'#292431'},button:{minHeight:48,borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,justifyContent:'center'},selected:{backgroundColor:'#e8dcff'},disabled:{opacity:.5},label:{fontSize:16,fontWeight:'600',color:'#452779'},topics:{flexDirection:'row',flexWrap:'wrap',gap:8},card:{borderWidth:1,borderColor:'#e8e1ed',padding:10,borderRadius:8,gap:5}});
