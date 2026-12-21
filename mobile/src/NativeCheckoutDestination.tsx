import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {createDeliveryReview,type DeliveryReviewState} from '../../src/lib/commerce/delivery-review.js';
import {requestBuyerAddresses} from '../../src/lib/buyer/address-book.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import type {NativeModerationSession} from './moderation-session.js';
const blank:DeliveryReviewState={phase:'idle',choices:[],selectedId:null};
export function NativeCheckoutDestination({session,apiBaseUrl,testApiOrigin,cartKey,language='en',onManageAddresses}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;cartKey:string;language?:string;onManageAddresses?:()=>void}){
 const [saved,setSaved]=useState({session,cartKey,value:blank});
 const state=saved.session===session&&saved.cartKey===cartKey?saved.value:blank;
 const host=useRef<ReturnType<typeof createDeliveryReview>|null>(null);
 const hi=language==='hi',copy=(en:string,hindi:string)=>hi?hindi:en;
 useEffect(()=>{
  let active=true;
  try{
   const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
   const controller=createDeliveryReview({getIdentity:()=>session.getSession(),read:options=>requestBuyerAddresses({...options,baseUrl}),render:value=>{if(active)setSaved({session,cartKey,value});}});
   host.current=controller;
   let owner=session.snapshot()?.userId??null;
   const unsubscribe=session.subscribe(identity=>{const next=identity?.userId??null;if(next!==owner){if(owner!==null||next===null)controller.clear();owner=next;}});
   const listener=AppState.addEventListener('change',value=>{if(value!=='active')controller.clear();});
   return()=>{active=false;unsubscribe();listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
  }catch{setSaved({session,cartKey,value:{...blank,phase:'error'}});return()=>{active=false;};}
 },[session,apiBaseUrl,testApiOrigin,cartKey]);
 const busy=state.phase==='loading';
 const button=(label:string,onPress:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={{minHeight:48,padding:12,borderRadius:10,backgroundColor:disabled?'#666':'#452779',justifyContent:'center'}}><Text style={{color:'#fff',fontWeight:'700'}}>{label}</Text></Pressable>;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{fontSize:18,fontWeight:'700'}}>{copy('Review delivery destination','डिलीवरी पते की समीक्षा करें')}</Text>
  {button(busy?copy('Checking addresses…','पते जाँच रहे हैं…'):copy('View saved delivery addresses','सहेजे गए डिलीवरी पते देखें'),()=>void host.current?.load(),busy)}
  {state.phase==='signin'&&<Text accessibilityRole="alert">{copy('Sign in to review your addresses.','पते देखने के लिए साइन इन करें।')}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{copy('Delivery address review is unavailable. Try again.','डिलीवरी पता उपलब्ध नहीं है। फिर प्रयास करें।')}</Text>}
  {state.phase==='empty'&&<Text>{copy('No complete India delivery address is saved.','भारत का पूरा डिलीवरी पता सहेजा नहीं गया है।')}</Text>}
  {state.phase==='changed'&&<Text accessibilityRole="alert">{copy('This address changed. Choose a current address again.','पता बदल गया है। वर्तमान पता फिर चुनें।')}</Text>}
  {state.choices.map(choice=><Pressable key={choice.id} accessibilityRole="radio" accessibilityState={{checked:state.selectedId===choice.id}} onPress={()=>void host.current?.choose(choice.id)} style={{minHeight:48,borderWidth:1,borderColor:state.selectedId===choice.id?'#452779':'#e8e1ed',borderRadius:10,padding:12,gap:4}}>
   <Text style={{fontWeight:'700'}}>{choice.label}{choice.isDefault?' · '+copy('Default','डिफ़ॉल्ट'):''}</Text><Text>{choice.recipient} · {choice.summary}</Text>
   <Text>{state.selectedId===choice.id?copy('Selected for review','समीक्षा के लिए चुना गया'):copy('Choose address','पता चुनें')}</Text>
  </Pressable>)}
  {!!onManageAddresses&&button(copy('Manage delivery addresses','डिलीवरी पते प्रबंधित करें'),onManageAddresses,busy)}
  <Text>{copy('Delivery availability and charges are not calculated. No order will be placed.','डिलीवरी की उपलब्धता और शुल्क की गणना नहीं हुई है। कोई ऑर्डर नहीं होगा।')}</Text>
 </View>;
}
