import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {createRepeatBasketReview,repeatBasketAllowed,repeatBasketCopy,type RepeatBasketState} from '../../src/lib/buyer/order-repeat-basket.js';
import {requestCheckoutQuote} from '../../src/lib/commerce/quote-client.js';
import {stockReviewLabel} from '../../src/lib/commerce/stock-review.js';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import type {NativeModerationSession} from './moderation-session.js';
import type {CheckoutQuoteResponse,QuoteRequestLine} from '../../src/lib/commerce/checkout-quote.js';
export function NativeRepeatBasket({lines,actorId,session,apiBaseUrl,testApiOrigin,language='en',onAdd}:{lines:QuoteRequestLine[];actorId:string;session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;onAdd:(quote:CheckoutQuoteResponse)=>boolean}){
 const c=repeatBasketCopy(language),key=JSON.stringify([apiBaseUrl,testApiOrigin,actorId,lines]);
 const [saved,setState]=useState<{key:string;session:NativeModerationSession;state:RepeatBasketState}>({key,session,state:{phase:'idle'}});
 const state=saved.key===key&&saved.session===session&&session.snapshot()?.userId===actorId?saved.state:{phase:'idle' as const};
 const host=useRef<ReturnType<typeof createRepeatBasketReview>|null>(null);
 const commit=useRef(onAdd);commit.current=onAdd;
 useEffect(()=>{let controller:ReturnType<typeof createRepeatBasketReview>;
  try{const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
   controller=createRepeatBasketReview({lines,actorId,getIdentity:async()=>{const auth=await session.getSession();if(session.snapshot()?.userId!==actorId)throw Error();return auth;},request:(input,options)=>requestCheckoutQuote(input,{...options,baseUrl}),commit:quote=>session.snapshot()?.userId===actorId&&commit.current(quote),render:value=>setState({key,session,state:value})});
  }catch{setState({key,session,state:{phase:'error'}});return;}
  host.current=controller;const clear=()=>controller.clear(),unsubscribe=session.subscribe(identity=>{if(identity?.userId!==actorId)clear();});
  const lifecycle=AppState.addEventListener('change',value=>{if(value!=='active')clear();});
  return()=>{unsubscribe();lifecycle.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,key]);
 const button=(label:string,onPress:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={{minHeight:48,justifyContent:'center'}} onPress={onPress}><Text style={{fontWeight:'600',color:'#5034a0'}}>{label}</Text></Pressable>;
 const money=(n:number)=>formatWorkspaceMoney(n,'INR',language);
 return <View style={{gap:8,borderWidth:1,borderColor:'#e0dce7',padding:12,borderRadius:10}}>
  <Text accessibilityRole="header" style={{fontWeight:'700'}}>{c.heading}</Text><Text>{c.intro}</Text>
  {button(c.review,()=>void host.current?.review(),['loading','confirming','added'].includes(state.phase))}
  {state.phase==='ready'?<View style={{gap:8}}>{state.quote.lines.map(line=><View key={line.listingId+':'+(line.variantId??'')}><Text style={{fontWeight:'600'}}>{line.title}{line.variantLabel?' · '+line.variantLabel:''}</Text><Text>{line.quantity} × {money(line.unitAmountMinor)} = {money(line.lineAmountMinor)}</Text><Text>{stockReviewLabel(line.stockAvailability,language)}</Text></View>)}
   <Text style={{fontWeight:'700'}}>{c.subtotal}: {money(state.quote.subtotalMinor)}</Text>{repeatBasketAllowed(state.quote)?button(c.confirm,()=>void host.current?.confirm()):<Text>{c.insufficient}</Text>}</View>:state.phase==='idle'?null:<Text accessibilityLiveRegion="polite">{c[state.phase]}</Text>}
 </View>;
}
