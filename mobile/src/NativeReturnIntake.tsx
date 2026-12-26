import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {createReturnIntake,returnCopy,returnReasons,returnReceiptMessage,type ReturnRow,type ReturnReason,type ReturnUIState} from '../../src/lib/buyer/return-intake.js';
export function NativeReturnIntake({row,orderId,title,session,apiBaseUrl,testApiOrigin,language='en'}:{row:ReturnRow;orderId:string;title:string;session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string}){
 const copy=returnCopy(language);
 const [quantity,setQuantity]=useState('1'),[reason,setReason]=useState<ReturnReason|null>(null),[confirmed,setConfirmed]=useState(false),[result,setResult]=useState<ReturnUIState|null>(null),[visible,setVisible]=useState(true);
 const host=useRef<ReturnType<typeof createReturnIntake>|null>(null);
 useEffect(()=>{
  const owner=session.snapshot()?.userId;let active=true;setVisible(Boolean(owner));
  let controller:ReturnType<typeof createReturnIntake>;
  try{controller=createReturnIntake({orderId,orderItemId:row.orderItemId,baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),getIdentity:async signal=>{
   const identity=await session.getSession();if(!owner||identity.userId!==owner||session.snapshot()?.userId!==owner||signal.aborted)throw Error('Account changed');return identity;
  },render:state=>{if(active)setResult(state);}});}catch{setVisible(false);return;}
  host.current=controller;
  const clear=()=>{active=false;controller.dispose();setVisible(false);setResult(null);setQuantity('1');setReason(null);setConfirmed(false);};
  const unsub=session.subscribe(identity=>{if(identity?.userId!==owner)clear();});
  const app=AppState.addEventListener('change',state=>{if(state!=='active')clear();});
  return()=>{active=false;controller.dispose();unsub();app.remove();if(host.current===controller)host.current=null;};
 },[orderId,row.orderItemId,session,apiBaseUrl,testApiOrigin]);
 if(!visible)return null;
 const receipt=row.request??(result?.phase==='requested'?result.value:null);
 const count=Number(quantity),valid=/^[1-9]\d{0,2}$/.test(quantity)&&count<=row.recordedDeliveredQuantity;
 const disabled=!!result;
 return <View style={{gap:8,borderWidth:1,borderColor:'#e8e1ed',borderRadius:8,padding:12}}>
  <Text accessibilityRole="header" style={{fontWeight:'600'}}>{title}</Text>
  {receipt?<><Text accessibilityLiveRegion="polite">{returnReceiptMessage(receipt,language)}</Text><Text>{copy.quantity}: {receipt.quantity} · {copy.reasons[receipt.reason]}</Text><Text selectable>{receipt.requestId}</Text></>:row.recordedDeliveredQuantity>0?<>
   <Text>{copy.delivered}: {row.recordedDeliveredQuantity}</Text>
   <Text>{copy.quantity}</Text><TextInput accessibilityLabel={copy.quantity} keyboardType="number-pad" maxLength={3} value={quantity} editable={!disabled} onChangeText={v=>{setQuantity(v);setConfirmed(false);}} style={{borderWidth:1,padding:8,borderRadius:6,minHeight:44}}/>
   <Text>{copy.choose}</Text>{returnReasons.map(v=><Pressable key={v} accessibilityRole="radio" accessibilityState={{checked:reason===v,disabled}} disabled={disabled} onPress={()=>{setReason(v);setConfirmed(false);}} style={{minHeight:44,justifyContent:'center'}}><Text>{reason===v?'● ':'○ '}{copy.reasons[v]}</Text></Pressable>)}
   <Pressable accessibilityRole="checkbox" accessibilityState={{checked:confirmed,disabled}} disabled={disabled} onPress={()=>setConfirmed(!confirmed)} style={{minHeight:44}}><Text>{confirmed?'✓ ':''}{copy.confirm}</Text></Pressable>
   <Pressable accessibilityRole="button" accessibilityState={{disabled:!valid||!reason||!confirmed||disabled}} disabled={!valid||!reason||!confirmed||disabled} style={{minHeight:48,justifyContent:'center'}} onPress={()=>{if(valid&&reason&&confirmed)void host.current?.submit(count,reason);}}><Text>{copy.submit}</Text></Pressable>
   {result&&<Text accessibilityLiveRegion="polite">{result.phase==='submitting'?copy.submitting:copy.uncertain}</Text>}
  </>:<Text>{copy.unavailable}</Text>}
 </View>;
}
