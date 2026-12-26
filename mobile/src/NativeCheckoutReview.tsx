import React,{useEffect,useRef,useState} from 'react';import {AppState,Text,Pressable,View} from 'react-native';
import {NativeCheckoutHold} from './NativeCheckoutHold';
import {NativeCheckoutDestination} from './NativeCheckoutDestination';
import {createNativeCheckoutReview,type NativeQuoteState} from './checkout-review.js';
import type {NativeModerationSession} from './moderation-session.js';import type {QuoteRequestLine} from '../../src/lib/commerce/checkout-quote.js';
import {returnPolicyPreviewCopy} from '../../src/lib/commerce/return-policy-preview.js';
import {stockReviewLabel} from '../../src/lib/commerce/stock-review.js';
import {workspaceCopy,formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';
export function NativeCheckoutReview({session,apiBaseUrl,testApiOrigin,lines,language='en',onManageAddresses}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;lines:QuoteRequestLine[];language?:string;onManageAddresses?:()=>void}){
 const copy=workspaceCopy(language),key=JSON.stringify([apiBaseUrl,testApiOrigin,lines]);const blank:NativeQuoteState={phase:'idle',quote:null};
 const [saved,setState]=useState({session,key,value:blank});const state=saved.session===session&&saved.key===key?saved.value:blank;
 const host=useRef<ReturnType<typeof createNativeCheckoutReview>|null>(null);
 useEffect(()=>{let active=true;if(!lines.length)return;try{const controller=createNativeCheckoutReview({session,apiBaseUrl,testApiOrigin,lines,render:value=>{if(active)setState({session,key,value});}});host.current=controller;const listener=AppState.addEventListener('change',value=>{if(value!=='active')controller.clear();});return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};}catch{setState({session,key,value:{phase:'error',quote:null}});return()=>{active=false;};}},[session,apiBaseUrl,testApiOrigin,key]);
 const policyCopy=returnPolicyPreviewCopy(language);
 const busy = state.phase === 'loading';
 const disabled = busy || !lines.length;
 const money = (amount: number) => formatWorkspaceMoney(amount, 'INR', language);
 const checkLabel = language === 'hi' ? 'मौजूदा कीमतें जाँचें' : 'Check current prices';
 return (
  <View style={{gap: 12}}>
   {!!lines.length&&<Pressable
    accessibilityRole="button"
    accessibilityState={{busy, disabled}}
    disabled={disabled}
    onPress={() => void host.current?.run()}
    style={{minHeight: 48, padding: 12, borderRadius: 12, alignItems: 'center',
      justifyContent: 'center', backgroundColor: disabled ? '#645d70' : '#452779'}}>
    <Text style={{color: '#fff', fontWeight: '700'}}>
     {busy ? copy.loading : state.phase === 'error' ? copy.retry : checkLabel}
    </Text>
   </Pressable>}
   {state.phase === 'signin' && <Text accessibilityRole="alert">{copy.signin}</Text>}
   {state.phase === 'error' && <Text accessibilityRole="alert">{copy.error}</Text>}
   {state.quote && <View style={{gap: 10}}>
    {state.quote.lines.map(line => (
     <View key={`${line.listingId}:${line.variantId ?? ''}`} style={{gap: 4, paddingBottom: 10, borderBottomWidth: 1, borderColor: '#e8e1ed'}}>
      <Text style={{fontWeight: '700'}}>{line.title}</Text>
      {line.variantLabel && <Text>{line.variantLabel}</Text>}
      <Text>{line.sellerName}</Text>
      <Text>{line.quantity} × {money(line.unitAmountMinor)} = {money(line.lineAmountMinor)}</Text>
      <Text>{stockReviewLabel(line.stockAvailability,language)}</Text>
      {line.returnPolicyPreview&&<View style={{gap:4,paddingVertical:4}}><Text accessibilityRole="header" style={{fontWeight:'700'}}>{policyCopy.heading}</Text>
       {line.returnPolicyPreview.state==='released'?<><Text>{policyCopy.released} · {line.returnPolicyPreview.policyRevision}</Text><Text selectable>{line.returnPolicyPreview.disclosureText}</Text></>:<Text>{policyCopy.review_required}</Text>}
       <Text>{policyCopy.note}</Text></View>}
     </View>
    ))}
    <Text accessibilityLiveRegion="polite" style={{fontWeight: '700'}}>
     {copy.subtotal}: {money(state.quote.subtotalMinor)}
    </Text>
   </View>}
   <NativeCheckoutHold session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} quote={state.quote} language={language}/>
   {!!lines.length&&<NativeCheckoutDestination session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} cartKey={key} language={language} onManageAddresses={onManageAddresses}/>}
   {!!lines.length&&<Text>{copy.unknownTotal} {copy.unavailable}</Text>}
  </View>
 );
}
