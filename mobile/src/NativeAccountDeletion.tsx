import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {createDeletionWorkspace,deletionCopy,DELETION_CONFIRMATION,WITHDRAW_CONFIRMATION,type DeletionState} from '../../src/lib/legal/account-deletion.js';

export function NativeAccountDeletion({session,apiBaseUrl,testApiOrigin,language='en'}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:'en'|'hi'}){
 const [state,setState]=useState<DeletionState>({phase:'idle'}),[confirmation,setConfirmation]=useState('');
 const host=useRef<ReturnType<typeof createDeletionWorkspace>|null>(null),copy=deletionCopy(language);
 useEffect(()=>{
  const owner=session.snapshot()?.userId;let active=true;
  const controller=createDeletionWorkspace({baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),render:s=>{if(active){setState(s);setConfirmation('');}},
   getIdentity:async signal=>{const identity=await session.getSession();if(!owner||identity.userId!==owner||signal.aborted)throw Error('Session changed');return identity;}});
  host.current=controller;void controller.load();
  const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==owner){controller.clear();}});
  const app=AppState.addEventListener('change',value=>{if(value==='active'&&session.snapshot()?.userId===owner)void controller.load();else controller.clear();});
  return()=>{active=false;unsubscribe();app.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 const ready=state.phase==='ready',withdrawing=ready&&state.value.state==='requested',busy=state.phase==='loading'||state.phase==='submitting';
 const phrase=withdrawing?WITHDRAW_CONFIRMATION:DELETION_CONFIRMATION,prompt=withdrawing?copy.withdrawConfirmation:copy.confirmation;
 const message=state.phase==='ready'?(state.value.state==='requested'?(state.value.review?.stage==='in_review'?copy.reviewing:state.value.review?.stage==='followup_required'?copy.followup:copy.received):state.value.state==='withdrawn'?copy.withdrawn:language==='hi'?'कोई अनुरोध दर्ज नहीं है।':'No request recorded.'):state.phase==='loading'?copy.loading:state.phase==='submitting'?copy.sending:state.phase==='uncertain'?copy.uncertain:state.phase==='unavailable'?copy.unavailable:'';
 return <View style={styles.panel}>
  <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text><Text style={styles.body}>{copy.notice}</Text>
  <Text style={styles.body} accessibilityLiveRegion="polite">{message}</Text>
  {state.phase==='ready'&&state.value.state!=='not_requested'&&<Text style={styles.body} selectable>Request reference: {state.value.requestId} · {new Date(state.value.requestedAt).toLocaleString('en-IN')}{state.value.state==='withdrawn'?' · '+new Date(state.value.withdrawnAt).toLocaleString('en-IN'):''}</Text>}
  {ready&&<><Text style={styles.body}>{prompt}</Text><TextInput accessibilityLabel={prompt} value={confirmation} onChangeText={setConfirmation} maxLength={32} autoCapitalize="characters" autoCorrect={false} style={styles.input}/>
   <Pressable accessibilityRole="button" disabled={confirmation!==phrase} accessibilityState={{disabled:confirmation!==phrase}} style={[styles.button,confirmation!==phrase&&styles.disabled]} onPress={()=>{if(confirmation===phrase){if(withdrawing)void host.current?.withdraw(confirmation);else void host.current?.submit(confirmation);}}}><Text style={styles.label}>{withdrawing?copy.withdraw:copy.submit}</Text></Pressable></>}
  <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}} style={[styles.button,busy&&styles.disabled]} onPress={()=>void host.current?.load()}><Text style={styles.label}>{copy.refresh}</Text></Pressable>
 </View>;
}
const styles=StyleSheet.create({panel:{gap:12},title:{fontWeight:'700',fontSize:20,color:'#452779'},body:{fontSize:16,color:'#292431',lineHeight:23},input:{minHeight:48,borderWidth:1,borderColor:'#9385aa',borderRadius:8,padding:10,color:'#292431'},button:{minHeight:48,borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,justifyContent:'center'},disabled:{opacity:.5},label:{fontSize:16,fontWeight:'600',color:'#452779'}});
