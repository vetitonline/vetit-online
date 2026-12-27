import React,{useState,useRef,useEffect} from 'react';
import {AppState,Text,Pressable,View} from 'react-native';
import {createPayablePolicyConsent,type PayablePolicyStatus} from '../../src/lib/commerce/payable-policy-client.js';
import {blankPayablePolicyPanel,payablePolicyContextKey,payablePolicyPanelModel,type PayablePolicyContext} from '../../src/lib/commerce/payable-policy-panel.js';
import type {NativeModerationSession} from './moderation-session.js';
// Only a trusted checkout host may supply a verified payable hold/context. Not mounted on the quote-only screen.
export function NativePayablePolicyPanel({session,context,language='en'}:{session:NativeModerationSession;context:PayablePolicyContext|null;language?:string}){
 const key=payablePolicyContextKey(context), owner=session.snapshot()?.userId??null;
 const [saved,setSaved]=useState<{session:NativeModerationSession;key:string|null;state:PayablePolicyStatus}>({session,key,state:blankPayablePolicyPanel});
 const foreground=useRef(AppState.currentState==null||AppState.currentState==='active');
 const host=useRef<{key:string;session:NativeModerationSession;controller:ReturnType<typeof createPayablePolicyConsent>}|null>(null);
 const current=key&&context?.expectedUserId===owner&&saved.session===session&&saved.key===key?saved.state:blankPayablePolicyPanel;
 const rendered=useRef(current);rendered.current=current;
 useEffect(()=>{
  if(!key||!context||owner!==context.expectedUserId){setSaved({session,key,state:blankPayablePolicyPanel});return;}
  let active=true;const publish=(state:PayablePolicyStatus)=>{if(active)setSaved({session,key,state});};
  let controller:ReturnType<typeof createPayablePolicyConsent>;
  try{controller=createPayablePolicyConsent({...context,...(context.expiresAtMs!==undefined?{expectedManifestDigest:context.contextRevision,expectedExpiresAtMs:context.expiresAtMs}:{}),getIdentity:async()=>{if(session.snapshot()?.userId!==context.expectedUserId)throw Object.assign(Error('Account changed'),{status:401});return session.getSession();},render:publish});}catch{publish({...blankPayablePolicyPanel,phase:'disabled'});return;}
  host.current={key,session,controller};publish(blankPayablePolicyPanel);
  const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==context.expectedUserId)controller.clear();});
  const lifecycle=AppState.addEventListener('change',state=>{foreground.current=state==='active';if(!foreground.current)controller.clear();});
  return()=>{active=false;unsubscribe();lifecycle.remove();controller.dispose();if(host.current?.controller===controller)host.current=null;};
 },[key,session,owner]);
 if(!key||!context||owner!==context.expectedUserId)return null;
 const model=payablePolicyPanelModel(current,language);
 const invoke=(action:'review'|'accept')=>{const h=host.current;if(rendered.current===current&&foreground.current&&h?.key===key&&h.session===session&&session.snapshot()?.userId===context.expectedUserId)void h.controller[action]();};
 return <View style={{gap:12}}>
  <Text accessibilityRole="header" style={{fontWeight:'700',fontSize:18}}>{model.heading}</Text>{model.fallbackNotice&&<Text accessibilityLanguage="en-IN">{model.fallbackNotice}</Text>}<Text>{model.notice}</Text>
  <Text accessibilityLiveRegion="polite">{model.status}</Text>
  {model.lines.map(line=><View key={line.key} style={{gap:4,paddingBottom:10,borderBottomWidth:1,borderColor:'#e8e1ed'}}><Text style={{fontWeight:'700'}}>{line.title}</Text><Text>{line.sku}</Text><Text>{line.amount}</Text><Text>{line.version}</Text><Text>{line.locale}</Text><Text selectable accessibilityLanguage="en-IN">{line.disclosureText}</Text></View>)}
  {model.totals.map(total=><View key={total.label} style={{flexDirection:'row',justifyContent:'space-between',gap:8}}><Text>{total.label}</Text><Text style={{fontWeight:'700'}}>{total.value}</Text></View>)}
  <Pressable accessibilityRole="button" accessibilityState={{disabled:!model.canReview,busy:model.busy}} disabled={!model.canReview} onPress={()=>invoke('review')} style={{padding:12,minHeight:48,borderWidth:1,borderRadius:10,opacity:model.canReview?1:0.5}}><Text>{model.reviewLabel}</Text></Pressable>
  {model.canAccept&&<Pressable accessibilityRole="button" onPress={()=>invoke('accept')} style={{padding:12,minHeight:48,backgroundColor:'#452779',borderRadius:10}}><Text style={{color:'#fff',fontWeight:'700'}}>{model.acceptLabel}</Text></Pressable>}
 </View>;
}
