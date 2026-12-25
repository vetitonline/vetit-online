import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {cancellationCopy,cancellationRequestMessage,cancellationReasons,createCancellationIntake,type CancellationReason,type CancellationState,type CancellationUIState} from '../../src/lib/buyer/cancellation-intake.js';
export function NativeCancellationIntake({status,orderId,session,apiBaseUrl,testApiOrigin,language='en'}:{status:CancellationState;orderId:string;session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string}){
 const copy=cancellationCopy(language);
 const [reason,setReason]=useState<CancellationReason|null>(null),[confirmed,setConfirmed]=useState(false),[result,setResult]=useState<CancellationUIState|null>(null);
 const host=useRef<ReturnType<typeof createCancellationIntake>|null>(null);
 useEffect(()=>{
  const owner=session.snapshot()?.userId;let active=true;
  const controller=createCancellationIntake({orderId,baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),
   getIdentity:async signal=>{const identity=await session.getSession();if(!owner||identity.userId!==owner||signal.aborted)throw Error('Session changed');return identity;},
   render:state=>{if(active)setResult(state);}});
  host.current=controller;
  const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==owner){active=false;controller.dispose();setResult(null);setReason(null);setConfirmed(false);}});
  const app=AppState.addEventListener('change',value=>{if(value!=='active'){active=false;controller.dispose();setResult(null);setReason(null);setConfirmed(false);}});
  return()=>{active=false;controller.dispose();unsubscribe();app.remove();if(host.current===controller)host.current=null;};
 },[orderId,session,apiBaseUrl,testApiOrigin]);
 const state=result?.phase==='requested'?'requested':status.state;
 return <View style={{gap:8}}>
  <Text accessibilityRole="header">{copy.title}</Text>
  {state==='requested'?<Text accessibilityLiveRegion="polite">{cancellationRequestMessage(result?.phase==='requested'?result.value:status,language)}</Text>:state==='unavailable'?<Text>{copy.unavailable}</Text>:state==='not_eligible'?<Text>{copy.notEligible}</Text>:<>
   <Text>{copy.intro}</Text>
   <Text>{copy.choose}</Text>
   {cancellationReasons.map(v=><Pressable key={v} accessibilityRole="radio" accessibilityState={{checked:reason===v,disabled:!!result}} disabled={!!result} style={{minHeight:44,justifyContent:'center'}} onPress={()=>setReason(v)}><Text>{reason===v?'● ':'○ '}{copy.reasons[v]}</Text></Pressable>)}
   <Pressable accessibilityRole="checkbox" accessibilityState={{checked:confirmed,disabled:!!result}} disabled={!!result} style={{minHeight:44}} onPress={()=>setConfirmed(!confirmed)}><Text>{confirmed?'✓ ':''}{copy.confirm}</Text></Pressable>
   <Pressable accessibilityRole="button" accessibilityState={{disabled:!confirmed||!reason||!!result}} disabled={!confirmed||!reason||!!result} style={{minHeight:48}} onPress={()=>{if(reason&&confirmed)void host.current?.submit(reason);}}><Text>{copy.submit}</Text></Pressable>
   {result&&<Text accessibilityLiveRegion="polite">{result.phase==='submitting'?copy.submitting:copy.uncertain}</Text>}
  </>}
 </View>;
}
