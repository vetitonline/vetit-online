import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {createGuardedCheckoutFlow,guardedCheckoutFlowKey,guardedCheckoutFlowModel,type GuardedCheckoutContext,type GuardedCheckoutState} from '../../src/lib/commerce/guarded-checkout-flow.js';
import {NativePayablePolicyPanel} from './NativePayablePolicyPanel';
import {NativeCheckoutStatusPanel} from './NativeCheckoutStatusPanel';
import type {NativeModerationSession} from './moderation-session.js';
// Trusted Test host only; never enable on the quote-only checkout.
export function NativeGuardedCheckoutFlow({context,session,language='en'}:{context:GuardedCheckoutContext|null;session:NativeModerationSession;language?:string}){
 const key=guardedCheckoutFlowKey(context),owner=session.snapshot()?.userId??null;
 const [saved,setSaved]=useState<{key:string|null;session:NativeModerationSession;state:GuardedCheckoutState|null}>({key,session,state:null});
 const [foreground,setForeground]=useState(AppState.currentState==null||AppState.currentState==='active');
 const host=useRef<{key:string;session:NativeModerationSession;flow:ReturnType<typeof createGuardedCheckoutFlow>}|null>(null);
 const state=key&&saved.key===key&&saved.session===session&&owner===context?.expectedUserId&&foreground?saved.state:null;
 const rendered=useRef(state);rendered.current=state;
 useEffect(()=>{
  if(!key||!context||owner!==context.expectedUserId||!foreground){setSaved({key,session,state:null});return;}
  let active=true;const publish=(value:GuardedCheckoutState)=>{if(active)setSaved({key,session,state:value});};
  let flow:ReturnType<typeof createGuardedCheckoutFlow>;
  try{flow=createGuardedCheckoutFlow({context,getIdentity:async()=>{if(session.snapshot()?.userId!==context.expectedUserId)throw Error('Account changed');return session.getSession();},render:publish});}catch{return;}
  host.current={key,session,flow};
  const unsubscribe=session.subscribe(v=>{if(v?.userId!==context.expectedUserId){flow.dispose();if(host.current?.flow===flow)host.current=null;setSaved({key,session,state:null});}});
  return()=>{active=false;unsubscribe();flow.dispose();if(host.current?.flow===flow)host.current=null;};
 },[key,session,owner,foreground]);
 useEffect(()=>{const l=AppState.addEventListener('change',value=>{if(value!=='active'){host.current?.flow.dispose();host.current=null;setSaved({key,session,state:null});}setForeground(value==='active');});return()=>l.remove();},[key,session]);
 if(!key||!context||owner!==context.expectedUserId||!foreground)return null;
 const model=guardedCheckoutFlowModel(state,language);
 return <View style={{gap:12}}>
  <Text accessibilityRole="header" style={{fontWeight:'700',fontSize:18}}>{model.heading}</Text>
  {model.fallbackNotice&&<Text accessibilityLanguage="en-IN">{model.fallbackNotice}</Text>}
  <Text accessibilityLiveRegion="polite">{model.status}</Text>
  <Pressable accessibilityRole="button" accessibilityState={{disabled:!state||!model.canPrepare,busy:model.busy}} disabled={!state||!model.canPrepare} onPress={()=>{const h=host.current;if(rendered.current===state&&h?.key===key&&h.session===session&&session.snapshot()?.userId===context.expectedUserId)void h.flow.prepare();}} style={{minHeight:48,padding:12,borderWidth:1,borderRadius:10}}><Text>{model.prepareLabel}</Text></Pressable>
  <NativePayablePolicyPanel session={session} context={state?.consentContext??null} language={language}/>
  <NativeCheckoutStatusPanel session={session} context={state?.statusContext??null} language={language}/>
 </View>;
}
