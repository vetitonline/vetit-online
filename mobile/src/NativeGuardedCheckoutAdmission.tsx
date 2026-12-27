import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {createGuardedCheckoutContext,guardedCheckoutAdmissionModel,type GuardedCheckoutInput,type GuardedContextState} from '../../src/lib/commerce/guarded-checkout-context.js';
import {NativeGuardedCheckoutFlow} from './NativeGuardedCheckoutFlow';
import type {NativeModerationSession} from './moderation-session.js';
type Config=Parameters<typeof createGuardedCheckoutContext>[0]['config'];
const blank:GuardedContextState={phase:'idle',context:null};
// Explicit Test host only: the existing quote-only app does not mount this.
export function NativeGuardedCheckoutAdmission({input,config,session,language='en'}:{input:GuardedCheckoutInput|null;config:Config;session:NativeModerationSession;language?:string}){
 const key=JSON.stringify([input,config]),owner=session.snapshot()?.userId??null;
 const [foreground,setForeground]=useState(AppState.currentState==null||AppState.currentState==='active');
 const [saved,setSaved]=useState({key,session,state:blank});
 const controller=useRef<{key:string;session:NativeModerationSession;host:ReturnType<typeof createGuardedCheckoutContext>}|null>(null);
 const state=foreground&&input&&owner===input.expectedUserId&&saved.key===key&&saved.session===session?saved.state:blank;
 useEffect(()=>{
  if(!foreground||!input||owner!==input.expectedUserId)return;
  let active=true;
  const host=createGuardedCheckoutContext({config,getIdentity:async()=>session.getSession(),render:value=>{if(active)setSaved({key,session,state:value});}});
  controller.current={key,session,host};host.setInput(input);
  const unsubscribe=session.subscribe(value=>{if(value?.userId!==input.expectedUserId){host.clear();if(controller.current?.host===host)controller.current=null;}});
  return()=>{active=false;unsubscribe();host.dispose();if(controller.current?.host===host)controller.current=null;};
 },[key,session,owner,foreground]);
 useEffect(()=>{const listener=AppState.addEventListener('change',value=>{if(value!=='active'){controller.current?.host.clear();controller.current=null;setSaved({key,session,state:blank});}setForeground(value==='active');});return()=>listener.remove();},[key,session]);
 if(!input||!foreground||owner!==input.expectedUserId)return null;
 const model=guardedCheckoutAdmissionModel(state.phase,language);
 return <View style={{gap:10}}>
  {model.fallbackNotice&&<Text accessibilityLanguage="en-IN">{model.fallbackNotice}</Text>}
  <Text accessibilityLiveRegion="polite">{model.status}</Text>
  <Pressable accessibilityRole="button" accessibilityState={{disabled:model.busy,busy:model.busy}} disabled={model.busy} onPress={()=>{const current=controller.current;if(current?.key===key&&current.session===session&&session.snapshot()?.userId===input.expectedUserId)void current.host.verify();}} style={{minHeight:48,padding:12,borderWidth:1,borderRadius:10}}><Text>{model.button}</Text></Pressable>
  <NativeGuardedCheckoutFlow context={state.context} session={session} language={language}/>
 </View>;
}
