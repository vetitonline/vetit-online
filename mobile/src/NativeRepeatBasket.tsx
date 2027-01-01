import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {createRepeatBasketReview,repeatBasketAllowed,repeatBasketCopy,type RepeatBasketState} from '../../src/lib/buyer/order-repeat-basket.js';
import {requestCheckoutQuote} from '../../src/lib/commerce/quote-client.js';
import {stockReviewLabel} from '../../src/lib/commerce/stock-review.js';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import type {NativeModerationSession} from './moderation-session.js';
import type {CheckoutQuoteResponse,QuoteRequestLine} from '../../src/lib/commerce/checkout-quote.js';
export function NativeRepeatBasket({lines,labels,actorId,session,apiBaseUrl,testApiOrigin,language='en',onAdd}:{lines:QuoteRequestLine[];labels?:string[];actorId:string;session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;onAdd:(quote:CheckoutQuoteResponse)=>boolean}){
 const c=repeatBasketCopy(language),selectable=Array.isArray(labels)&&labels.length===lines.length,key=JSON.stringify([apiBaseUrl,testApiOrigin,actorId,lines,labels]);
 const [saved,setState]=useState<{key:string;session:NativeModerationSession;state:RepeatBasketState}>({key,session,state:{phase:'idle'}});
 const state:RepeatBasketState=saved.key===key&&saved.session===session&&session.snapshot()?.userId===actorId?saved.state:{phase:'idle' as const};
 const host=useRef<ReturnType<typeof createRepeatBasketReview>|null>(null);
 const commit=useRef(onAdd);commit.current=onAdd;
 useEffect(()=>{let controller:ReturnType<typeof createRepeatBasketReview>;
  try{const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
   controller=createRepeatBasketReview({lines,actorId,selectable,getIdentity:async()=>{const auth=await session.getSession();if(session.snapshot()?.userId!==actorId)throw Error();return auth;},request:(input,options)=>requestCheckoutQuote(input,{...options,baseUrl}),commit:quote=>session.snapshot()?.userId===actorId&&commit.current(quote),render:value=>setState({key,session,state:value})});
  }catch{setState({key,session,state:{phase:'error'}});return;}
  host.current=controller;const clear=()=>controller.clear(),unsubscribe=session.subscribe(identity=>{if(identity?.userId!==actorId)clear();});
  const lifecycle=AppState.addEventListener('change',value=>{if(value!=='active')clear();});
  return()=>{unsubscribe();lifecycle.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,key]);
 const button=(label:string,onPress:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={{minHeight:48,justifyContent:'center'}} onPress={onPress}><Text style={{fontWeight:'600',color:'#5034a0'}}>{label}</Text></Pressable>;
 const money=(n:number)=>formatWorkspaceMoney(n,'INR',language);
 const selected=state.selectedIndices??lines.map((_,i)=>i),allSelected=selected.length===lines.length;
 const locked=['loading','confirming','added'].includes(state.phase);
 return <View style={{gap:8,borderWidth:1,borderColor:'#e0dce7',padding:12,borderRadius:10}}>
  <Text accessibilityRole="header" style={{fontWeight:'700'}}>{selectable?c.selectionHeading:c.heading}</Text><Text>{selectable?c.selectionIntro:c.intro}</Text>
  {selectable&&labels?.map((label,i)=>{const checked=selected.includes(i);return <Pressable key={lines[i].listingId+':'+(lines[i].variantId??'')} accessibilityRole="checkbox" accessibilityState={{checked,disabled:locked}} disabled={locked} onPress={()=>host.current?.toggleSelection(i)} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:10}}><Text accessibilityElementsHidden importantForAccessibility="no" style={{fontSize:21,color:'#5034a0'}}>{checked?'☑':'☐'}</Text><View style={{flex:1}}><Text style={{fontWeight:'600'}}>{label}</Text><Text>{c.previousQuantity}: {lines[i].quantity}</Text></View></Pressable>;})}
  {selected.length===0?<Text accessibilityLiveRegion="polite">{c.noneSelected}</Text>:null}
  {button(allSelected?c.review:c.reviewSelected,()=>void host.current?.review(),locked||selected.length===0)}
  {state.phase==='ready'?<View style={{gap:8}}>{state.quote.lines.map(line=><View key={line.listingId+':'+(line.variantId??'')}><Text style={{fontWeight:'600'}}>{line.title}{line.variantLabel?' · '+line.variantLabel:''}</Text><Text>{line.quantity} × {money(line.unitAmountMinor)} = {money(line.lineAmountMinor)}</Text><Text>{stockReviewLabel(line.stockAvailability,language)}</Text></View>)}
   <Text style={{fontWeight:'700'}}>{c.subtotal}: {money(state.quote.subtotalMinor)}</Text>{repeatBasketAllowed(state.quote)?button(allSelected?c.confirm:c.confirmSelected,()=>void host.current?.confirm(state.quote)):<Text>{selectable?c.selectionInsufficient:c.insufficient}</Text>}</View>:state.phase==='idle'?null:<Text accessibilityLiveRegion="polite">{!allSelected&&state.phase==='error'?c.selectionError:!allSelected&&state.phase==='cart_conflict'?c.selectionConflict:c[state.phase]}</Text>}
 </View>;
}
