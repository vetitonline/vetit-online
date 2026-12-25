import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {createDispatchAddressReveal,dispatchAddressLines,requestDispatchAddress,type DispatchAddressState} from '../../src/lib/seller/dispatch-address.js';
export function NativeDispatchAddress({fulfilmentId,session,apiBaseUrl,testApiOrigin,language='en'}:{fulfilmentId:string;session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string}){
 const scope=fulfilmentId+'|'+apiBaseUrl+'|'+testApiOrigin;
 const owner=session.snapshot()?.userId??null;
 const [saved,setSaved]=useState<{scope:string;owner:string|null;session:NativeModerationSession;value:DispatchAddressState}>({scope,owner,session,value:{phase:'hidden'}});
 const state=saved.scope===scope&&saved.owner===owner&&saved.session===session?saved.value:{phase:'hidden'} as DispatchAddressState;
 const current=useRef<ReturnType<typeof createDispatchAddressReveal>|null>(null);
 useEffect(()=>{
  let active=true;
  const reveal=createDispatchAddressReveal({
   load:async signal=>{
    if(!owner)throw Error('Sign in required');
    const auth=await session.getSession();
    if(signal.aborted||auth.userId!==owner)throw Error('Session changed');
    const value=await requestDispatchAddress({baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),expectedUserId:owner,fulfilmentId,accessToken:auth.accessToken,signal});
    const verified=await session.getSession();
    if(signal.aborted||verified.userId!==owner)throw Error('Session changed');
    return value;
   },render:value=>{if(active)setSaved({scope,owner,session,value});}
  });
  current.current=reveal;
  const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==owner)reveal.clear();});
  const app=AppState.addEventListener('change',value=>{if(value!=='active')reveal.clear();});
  return()=>{active=false;reveal.dispose();unsubscribe();app.remove();if(current.current===reveal)current.current=null;};
 },[scope,session,owner]);
 const hi=language==='hi';
 return <View style={{gap:4}}>
  {state.phase!=='ready'&&<Pressable accessibilityRole="button" accessibilityState={{disabled:state.phase==='loading'}} disabled={state.phase==='loading'} style={{minHeight:44,justifyContent:'center'}} onPress={()=>void current.current?.show()}><Text>{hi?'डिलीवरी का पता देखें':'View delivery address'}</Text></Pressable>}
  {state.phase!=='hidden'&&<Pressable accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}} onPress={()=>current.current?.clear()}><Text>{hi?'पता छिपाएँ':'Hide address'}</Text></Pressable>}
  {state.phase==='loading'&&<Text accessibilityLiveRegion="polite">{hi?'पहुँच की जाँच हो रही है…':'Checking shipment access…'}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{hi?'डिलीवरी का पता उपलब्ध नहीं है। रीफ़्रेश करें।':'Delivery address unavailable. Refresh and check this shipment.'}</Text>}
  {state.phase==='ready'&&<View><Text>{hi?'केवल इस शिपमेंट के लिए। एक मिनट में अपने आप छिप जाएगा।':'For this shipment only. Hidden automatically after one minute.'}</Text>{dispatchAddressLines(state.value.address).map((line,index)=><Text key={index}>{line}</Text>)}</View>}
 </View>;
}
