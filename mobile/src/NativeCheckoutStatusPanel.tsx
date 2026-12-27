import React,{useEffect,useRef,useState} from 'react';
import {AppState,Text,View,Pressable} from 'react-native';
import {blankCheckoutStatus,checkoutStatusContextKey,checkoutStatusPanelModel,createCheckoutStatusPanel,type CheckoutStatusContext,type CheckoutStatusPanelState} from '../../src/lib/commerce/checkout-status-panel.js';
import type {NativeModerationSession} from './moderation-session.js';
// Recovery may be checked after hold expiry; no payment/checkout action.
export function NativeCheckoutStatusPanel({context,session,language='en'}:{context:CheckoutStatusContext|null;session:NativeModerationSession;language?:string}){
 const key=checkoutStatusContextKey(context),owner=session.snapshot()?.userId??null;
 const [saved,setSaved]=useState<{session:NativeModerationSession;key:string|null;state:CheckoutStatusPanelState}>({session,key,state:blankCheckoutStatus});
 const host=useRef<{key:string;session:NativeModerationSession;controller:ReturnType<typeof createCheckoutStatusPanel>}|null>(null);
 const foreground=useRef(AppState.currentState==null||AppState.currentState==='active');
 const current=key&&context?.expectedUserId===owner&&saved.session===session&&saved.key===key?saved.state:blankCheckoutStatus;
 const rendered=useRef(current);rendered.current=current;
 useEffect(()=>{
  if(!key||!context||owner!==context.expectedUserId){setSaved({session,key,state:blankCheckoutStatus});return;}
  let active=true;const publish=(state:CheckoutStatusPanelState)=>{if(active)setSaved({session,key,state});};
  let controller:ReturnType<typeof createCheckoutStatusPanel>;
  try{controller=createCheckoutStatusPanel({context,getIdentity:async()=>{if(session.snapshot()?.userId!==context.expectedUserId)throw Error('Account changed');return session.getSession();},render:publish});}catch{publish({phase:'unavailable'});return;}
  host.current={key,session,controller};publish(blankCheckoutStatus);
  const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==context.expectedUserId)controller.clear();});
  const lifecycle=AppState.addEventListener('change',state=>{foreground.current=state==='active';if(!foreground.current)controller.clear();});
  return()=>{active=false;unsubscribe();lifecycle.remove();controller.dispose();if(host.current?.controller===controller)host.current=null;};
 },[key,session,owner]);
 if(!key||!context||owner!==context.expectedUserId)return null;
 const model=checkoutStatusPanelModel(current,language);
 const check=()=>{const h=host.current;if(rendered.current===current&&foreground.current&&h?.key===key&&h.session===session&&session.snapshot()?.userId===context.expectedUserId)void h.controller.check();};
 return <View style={{gap:12}}>
  <Text accessibilityRole="header" style={{fontWeight:'700',fontSize:18}}>{model.heading}</Text>
  {model.fallbackNotice&&<Text accessibilityLanguage="en-IN">{model.fallbackNotice}</Text>}
  <Text>{model.notice}</Text><Text accessibilityLiveRegion="polite">{model.status}</Text><Text>{model.caution}</Text>
  <Pressable accessibilityRole="button" accessibilityState={{disabled:!model.canCheck,busy:model.busy}} disabled={!model.canCheck} onPress={check} style={{padding:12,minHeight:48,borderWidth:1,borderRadius:10,opacity:model.canCheck?1:0.5}}><Text>{model.checkLabel}</Text></Pressable>
 </View>;
}
