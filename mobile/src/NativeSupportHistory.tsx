import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {supportCopy,supportMessageValid} from '../../src/lib/support/intake.js';
import {createSupportHistoryWorkspace,supportEventAuthor,historyFollowupAllowed,type SupportHistoryState} from '../../src/lib/support/history.js';
export function NativeSupportHistory({session,apiBaseUrl,testApiOrigin,language='en',onBack,initialCaseId,backLabel}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:'en'|'hi';onBack:()=>void;initialCaseId?:string;backLabel?:string}){
 const [state,setState]=useState<SupportHistoryState>({phase:'idle'}),host=useRef<ReturnType<typeof createSupportHistoryWorkspace>|null>(null);
 const startCase=useRef<string|null>(initialCaseId??null);
 const [message,setMessage]=useState(''),[confirmed,setConfirmed]=useState(false);
 const hi=language==='hi',copy=supportCopy(language);
 useEffect(()=>{
  const owner=session.snapshot()?.userId;let active=true;
  const controller=createSupportHistoryWorkspace({baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),render:s=>{if(active){setMessage('');setConfirmed(false);setState(s);}},getIdentity:async signal=>{
   const identity=await session.getSession();if(!owner||identity.userId!==owner||signal.aborted)throw Error('Session changed');return identity;
  }});
  host.current=controller;startCase.current=initialCaseId??null;const load=()=>startCase.current?controller.openExact(startCase.current):controller.list();void load();
  const unsub=session.subscribe(identity=>{if(identity?.userId!==owner)controller.clear();});
  const sub=AppState.addEventListener('change',value=>{if(value==='active'&&session.snapshot()?.userId===owner)void load();else controller.clear();});
  return()=>{active=false;unsub();sub.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin,initialCaseId]);
 const page=state.phase==='ready'?state.page:null;
 const canSend=confirmed&&supportMessageValid(message);
 const date=(v:string)=>new Date(v).toLocaleString('en-IN');
 return <View style={styles.panel}>
  <Pressable accessibilityRole="button" style={styles.button} onPress={onBack}><Text style={styles.label}>{backLabel??(hi?'सहायता अनुरोध पर लौटें':'‹ Back to support requests')}</Text></Pressable>
  <Text accessibilityRole="header" style={styles.title}>{hi?'सहायता का इतिहास':'Support case history'}</Text>
  {state.phase==='loading'&&<Text accessibilityLiveRegion="polite" style={styles.body}>{copy.loading}</Text>}
  {state.phase==='submitting'&&<Text accessibilityLiveRegion="polite" style={styles.body}>{copy.sending}</Text>}
  {state.phase==='uncertain'&&<><Text accessibilityRole="alert" style={styles.body}>{hi?'उत्तर की पुष्टि नहीं हुई। दूसरा उत्तर भेजने से पहले अनुरोध जाँचें।':'Follow-up not confirmed. Check this case before sending another reply.'}</Text><Pressable accessibilityRole="button" style={styles.button} onPress={()=>void host.current?.recheck()}><Text style={styles.label}>{hi?'अनुरोध जाँचें':'Check this case'}</Text></Pressable></>}
  {state.phase==='ready'&&state.notice&&<Text accessibilityLiveRegion="polite" style={styles.body}>{state.notice==='sent'?(hi?'बातचीत में उत्तर की पुष्टि हुई।':'Follow-up confirmed in the conversation.'):copy.limited}</Text>}
  {state.phase==='unavailable' &&<Text accessibilityRole="alert" style={styles.body}>{copy.unavailable}</Text>}
  {page?.kind==='list'&&<>{page.rows.length===0&&<Text style={styles.body}>{hi?'कोई अनुरोध नहीं':'No cases on this page.'}</Text>}{page.rows.map(row=><View key={row.caseId} style={styles.card}>
   <Text style={styles.label}>{copy.topics[row.topic]}</Text><Text style={styles.body}>{copy.statuses[row.caseStatus]} · {date(row.createdAt)}</Text><Text selectable style={styles.body}>{row.caseId}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel={(hi?'बातचीत देखें ':'View conversation for ')+row.caseId} style={styles.button} onPress={()=>void host.current?.open(row.caseId)}><Text style={styles.label}>{hi?'बातचीत देखें':'View case conversation'}</Text></Pressable>
  </View>)}</>}
  {page?.kind==='case'&&<>
   <Text style={styles.title}>{copy.topics[page.topic]}</Text><Text style={styles.body}>{copy.statuses[page.caseStatus]}</Text><Text selectable style={styles.body}>{page.caseId}</Text>
   <View style={styles.card}><Text style={styles.label}>{hi?'मूल अनुरोध':'Original request'}</Text><Text style={styles.body}>{date(page.createdAt)}</Text><Text style={styles.body}>{page.initialMessage}</Text></View>
   {historyFollowupAllowed(page)&&<View style={styles.card}>
    <Text accessibilityRole="header" style={styles.label}>{page.caseStatus==='resolved'?copy.reopen:copy.followup}</Text>
    <Text style={styles.body}>{copy.notice}</Text>
    <TextInput accessibilityLabel={copy.message} placeholder={copy.message} value={message} onChangeText={value=>{setMessage(value);setConfirmed(false);}} maxLength={500} autoCorrect={false} style={styles.input}/>
    <Pressable accessibilityRole="checkbox" accessibilityState={{checked:confirmed}} onPress={()=>setConfirmed(v=>!v)} style={styles.button}><Text style={styles.label}>{confirmed?'☑ ':'☐ '}{page.caseStatus==='resolved'?(hi?'फिर खोलने की पुष्टि करें':'Confirm reopening this case'):(hi?'उत्तर भेजने की पुष्टि करें':'Confirm sending this reply')}</Text></Pressable>
    <Pressable accessibilityRole="button" accessibilityState={{disabled:!canSend}} disabled={!canSend} style={[styles.button,!canSend&&styles.disabled]} onPress={()=>{if(canSend)void host.current?.followup(page.caseId,page.caseVersion,message,true);}}><Text style={styles.label}>{page.caseStatus==='resolved'?copy.reopen:copy.followup}</Text></Pressable>
   </View>}
   <Text style={styles.label}>{hi?'बातचीत — नवीनतम पहले':'Conversation — newest updates first'}</Text>
   {!page.events.length&&<Text style={styles.body}>{hi?'अभी कोई अपडेट नहीं':'No updates yet.'}</Text>}
   {page.events.map(event=><View key={event.version} style={styles.card}><Text style={styles.label}>{supportEventAuthor(event.status,language)} · {copy.statuses[event.status]}</Text><Text style={styles.body}>{date(event.createdAt)}</Text><Text style={styles.body}>{event.message}</Text></View>)}
   <Pressable accessibilityRole="button" style={styles.button} onPress={()=>void host.current?.newest()}><Text style={styles.label}>{hi?'नवीनतम संदेश':'Newest messages'}</Text></Pressable>
  </>}
  {page?.more&&<Pressable accessibilityRole="button" style={styles.button} onPress={()=>void host.current?.older()}><Text style={styles.label}>{page.kind==='case'?(hi?'पुराने संदेश':'Older messages'):(hi?'पुराने अनुरोध':'Older cases')}</Text></Pressable>}
  <Pressable accessibilityRole="button" disabled={state.phase==='loading'||state.phase==='submitting'} accessibilityState={{disabled:state.phase==='loading'||state.phase==='submitting'}} style={styles.button} onPress={()=>{startCase.current=null;void host.current?.list();}}><Text style={styles.label}>{hi?'सभी अनुरोध':'All cases'}</Text></Pressable>
 </View>;
}
const styles=StyleSheet.create({panel:{gap:12},title:{fontWeight:'700',fontSize:20,color:'#452779'},label:{fontWeight:'600',fontSize:16,color:'#452779'},body:{fontSize:16,lineHeight:23,color:'#292431'},button:{minHeight:48,borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,justifyContent:'center'},disabled:{opacity:.5},input:{borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,fontSize:16,minHeight:48,color:'#292431'},card:{borderWidth:1,borderColor:'#e8e1ed',borderRadius:8,padding:10,gap:6}});
