import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {createCheckoutHoldWorkspace,type HoldWorkspaceState} from '../../src/lib/commerce/checkout-hold-workspace.js';
import type {CheckoutQuoteResponse} from '../../src/lib/commerce/checkout-quote.js';
import type {NativeModerationSession} from './moderation-session.js';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';

const blank:HoldWorkspaceState={phase:'idle',receipt:null,review:null,canReserve:false};
export function NativeCheckoutHold({session,apiBaseUrl,testApiOrigin,quote,language}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;quote:CheckoutQuoteResponse|null;language:string}){
 const source=apiBaseUrl+'|'+testApiOrigin,hi=language==='hi',t=(en:string,hindi:string)=>hi?hindi:en;
 const [saved,setSaved]=useState({session,source,state:blank});
 const state=saved.session===session&&saved.source===source?saved.state:blank;
 const host=useRef<ReturnType<typeof createCheckoutHoldWorkspace>|null>(null);
 const currentQuote=useRef(quote);currentQuote.current=quote;
 useEffect(()=>{
  let mounted=true;let owner=session.snapshot()?.userId??null;
  try{
   const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
   const controller=createCheckoutHoldWorkspace({baseUrl,makeAttemptId:randomUUID,getIdentity:()=>session.getSession(),render:value=>{if(mounted)setSaved({session,source,state:value});}});
   host.current=controller;controller.setQuote(currentQuote.current);if(owner)void controller.load();
   const unsubscribe=session.subscribe(identity=>{const next=identity?.userId??null;if(owner!==next){owner=next;controller.clear();if(next)void controller.load();}});
   const listener=AppState.addEventListener('change',value=>{if(value==='active'){if(owner)void controller.load();}else controller.clear();});
   return()=>{mounted=false;unsubscribe();listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
  }catch{return()=>{mounted=false;};}
 },[session,source]);
 useEffect(()=>{host.current?.setQuote(quote);},[quote]);
 if(['idle','signin','disabled'].includes(state.phase))return null;
 const busy=['checking','submitting'].includes(state.phase);
 const button=(label:string,run:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={run} style={{minHeight:48,justifyContent:'center'}}><Text>{label}</Text></Pressable>;
 const money=(n:number)=>formatWorkspaceMoney(n,'INR',language);
 const receipt=state.receipt?.state==='none'?null:state.receipt;
 const review=state.review?.command.action==='reserve'&&(!quote||quote.holdReviewOwnerId!==state.review.command.expectedActorId||quote.subtotalMinor!==state.review.subtotalMinor||quote.lines.length!==state.review.lines.length||state.review.lines.some(l=>!quote.lines.some(q=>q.listingId===l.listingId&&q.variantId===l.variantId&&q.quantity===l.quantity&&q.unitAmountMinor===l.unitAmountMinor)))?null:state.review;
 const labels={held:t('Stock held temporarily at last check','पिछली जाँच पर स्टॉक अस्थायी रूप से आरक्षित'),expired:t('Hold expired; release or check again.','आरक्षण समाप्त; जारी करें या फिर जाँचें।'),released:t('Stock released','स्टॉक जारी किया गया'),closed:t('Hold closed','आरक्षण बंद')};
 return <View style={{gap:6,paddingVertical:10}}>
  <Text accessibilityRole="header">{t('Stock reservation','स्टॉक आरक्षण')}</Text>
  <Text>{t('A temporary stock hold is separate from your cart. No order or payment is created.','अस्थायी आरक्षण कार्ट से अलग है। ऑर्डर या भुगतान नहीं होता।')}</Text>
  {busy&&<Text accessibilityLiveRegion="polite">{t('Checking reservation…','आरक्षण जाँचा जा रहा है…')}</Text>}
  {state.phase==='unavailable'&&<Text accessibilityRole="alert">{t('Reservation status unavailable.','आरक्षण स्थिति उपलब्ध नहीं है।')}</Text>}
  {state.phase==='uncertain'&&<Text accessibilityRole="alert">{t('Change not confirmed. Check reservation before another action.','बदलाव की पुष्टि नहीं हुई। फिर आरक्षण जाँचें।')}</Text>}
  {state.receipt?.state==='none'&&<Text>{t('No current reservation.','कोई मौजूदा आरक्षण नहीं।')}</Text>}
  {receipt&&<View><Text>{labels[receipt.state]}</Text><Text>{t('Expiry','समाप्ति')}: {new Date(receipt.expiresAt).toLocaleString(language==='hi'?'hi-IN':'en-IN')}</Text>
   {receipt.lines.map(line=><Text key={line.listingId+line.variantId}>{t('Product option','उत्पाद विकल्प')} {line.variantId.slice(-8)} · {line.quantity} × {money(line.unitAmountMinor)}</Text>)}
   <Text>{t('Held items subtotal','आरक्षित वस्तुओं का मूल्य')}: {money(receipt.subtotalMinor)}</Text></View>}
  {state.canReserve&&quote&&button(t('Review stock hold','स्टॉक आरक्षण देखें'),()=>{host.current?.setQuote(currentQuote.current);host.current?.stageReserve();})}
  {state.phase==='ready'&&receipt&&['held','expired'].includes(receipt.state)&&button(t('Review release','जारी करने की समीक्षा'),()=>host.current?.stageRelease())}
  {review&&<View><Text accessibilityRole="header">{state.phase==='review_reserve'?t('Confirm temporary stock hold','अस्थायी आरक्षण की पुष्टि'):t('Confirm release of held stock','आरक्षित स्टॉक जारी करने की पुष्टि')}</Text>
   {review.lines.map(line=><Text key={line.listingId+line.variantId}>{line.title??t('Product option','उत्पाद विकल्प')+' '+line.variantId?.slice(-8)}{line.variantLabel?' · '+line.variantLabel:''} · {line.quantity} × {money(line.unitAmountMinor)}</Text>)}
   <Text>{t('Items subtotal','वस्तुओं का मूल्य')}: {money(review.subtotalMinor)}</Text>
   {button(state.phase==='review_reserve'?t('Confirm stock hold','आरक्षण की पुष्टि करें'):t('Confirm release','जारी करने की पुष्टि करें'),()=>{host.current?.setQuote(currentQuote.current);void host.current?.confirm();})}
   {button(t('Back','वापस'),()=>host.current?.back())}</View>}
  {button(t('Check reservation status','आरक्षण स्थिति जाँचें'),()=>void host.current?.load(),busy)}
 </View>;
}
