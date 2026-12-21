import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {requestSavedCart} from '../../src/lib/buyer/saved-cart.js';
import {createSavedCartWorkspace,type BasketIntent,type SavedCartState} from '../../src/lib/buyer/saved-cart-workspace.js';
import {requestCheckoutQuote} from '../../src/lib/commerce/quote-client.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';
import type {NativeModerationSession} from './moderation-session.js';

type Preview={listingId:string;variantId?:string|null;quantity:number;title:string};
export function NativeSavedCart({session,apiBaseUrl,testApiOrigin,preview,language,onSignIn}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;preview:Preview[];language:string;onSignIn:()=>void}){
 const hi=language==='hi',t=(en:string,hindi:string)=>hi?hindi:en;
 const [verified,setVerified]=useState({session,owner:session.snapshot()?.userId??null});
 const owner=verified.session===session?verified.owner:null;
 const [saved,setSaved]=useState<{session:NativeModerationSession;owner:string|null;source:string;state:SavedCartState}>({session,owner:null,source:'',state:{phase:'idle'}});
 const source=apiBaseUrl+'|'+testApiOrigin;
 const state=saved.session===session&&saved.owner===owner&&saved.source===source?saved.state:{phase:'idle'} as const;
 const [review,setReview]=useState<{intent:BasketIntent;label:string;owner:string;source:string}|null>(null);
 const host=useRef<ReturnType<typeof createSavedCartWorkspace>|null>(null);
 useEffect(()=>{
  let mounted=true;const unsubscribe=session.subscribe(identity=>{if(mounted){setVerified({session,owner:identity?.userId??null});setReview(null);}});
  void session.refresh().catch(()=>{});
  return()=>{mounted=false;unsubscribe();};
 },[session]);
 useEffect(()=>{
  if(!owner)return;
  let mounted=true;
  try{
   const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
   const workspace=createSavedCartWorkspace({userId:owner,getIdentity:()=>session.getSession(),
    request:options=>requestSavedCart({...options,baseUrl}),quote:(lines,options)=>requestCheckoutQuote(lines,{...options,baseUrl}),render:value=>{if(mounted)setSaved({session,owner,source,state:value});}});
   host.current=workspace;void workspace.load();
   const lifecycle=AppState.addEventListener('change',phase=>{setReview(null);if(phase==='active')void workspace.load();else workspace.clear();});
   return()=>{mounted=false;lifecycle.remove();workspace.dispose();if(host.current===workspace)host.current=null;};
  }catch{setSaved({session,owner,source,state:{phase:'error'}});return()=>{mounted=false;};}
 },[session,owner,apiBaseUrl,testApiOrigin]);
 const button=(label:string,press:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={press} style={{minHeight:48,justifyContent:'center'}}><Text>{label}</Text></Pressable>;
 const prepare=(intent:BasketIntent,label:string)=>{if(owner)setReview({intent,label,owner,source});};
 const activeReview=review?.owner===owner&&review?.source===source?review:null;
 return <View style={{gap:8,paddingVertical:12}}>
  <Text accessibilityRole="header">{t('Saved account basket','खाते में सहेजी कार्ट')}</Text>
  <Text>{t('Separate from this device’s preview. Nothing is automatically merged.','इस डिवाइस की कार्ट से अलग। कुछ भी अपने आप नहीं जुड़ता।')}</Text>
  {!owner?button(t('Sign in to see saved basket','सहेजी कार्ट देखने के लिए साइन इन करें'),onSignIn):<>
   {(state.phase==='loading'||state.phase==='saving')&&<Text accessibilityLiveRegion="polite">{t('Working…','लोड हो रहा है…')}</Text>}
   {state.phase==='error'&&<Text accessibilityRole="alert">{t('Saved basket unavailable.','सहेजी कार्ट उपलब्ध नहीं है।')}</Text>}
   {state.phase==='uncertain'&&<Text accessibilityRole="alert">{t('Change not confirmed. Refresh before trying again.','बदलाव की पुष्टि नहीं हुई। फिर कोशिश करने से पहले रीफ़्रेश करें।')}</Text>}
   {state.phase==='ready'&&<>
    {!state.data.items.length&&<Text>{t('No saved items.','कोई सहेजी वस्तु नहीं है।')}</Text>}
    {state.data.items.map(item=><View key={item.id} style={{gap:3}}>
     <Text>{item.title??item.listingId}{item.variantLabel?' · '+item.variantLabel:''} · {item.quantity}</Text>
     {!item.title&&<Text>{t('Product details unavailable','उत्पाद विवरण उपलब्ध नहीं है')}</Text>}
     {state.data.writeEnabled&&state.data.cartId&&<View>
      {button(t('Increase quantity','मात्रा बढ़ाएँ'),()=>prepare({action:'quantity',cartId:state.data.cartId!,itemId:item.id,expectedUpdatedAt:item.updatedAt,quantity:item.quantity+1},t('Increase quantity','मात्रा बढ़ाएँ')),item.quantity>=99)}
      {button(t('Decrease quantity','मात्रा घटाएँ'),()=>prepare({action:'quantity',cartId:state.data.cartId!,itemId:item.id,expectedUpdatedAt:item.updatedAt,quantity:item.quantity-1},t('Decrease quantity','मात्रा घटाएँ')),item.quantity<=1||item.quantity>100)}
      {button(t('Remove saved item','सहेजी वस्तु हटाएँ'),()=>prepare({action:'remove',cartId:state.data.cartId!,itemId:item.id,expectedUpdatedAt:item.updatedAt},t('Remove saved item','सहेजी वस्तु हटाएँ')))}
     </View>}
    </View>)}
    {state.price?<Text>{t('Current items subtotal','वस्तुओं का मौजूदा मूल्य')}: {formatWorkspaceMoney(state.price.subtotalMinor,'INR',language)}</Text>:!!state.data.items.length&&<Text>{t('Current prices unavailable; review your saved items.','मौजूदा कीमतें उपलब्ध नहीं हैं।')}</Text>}
    {!state.data.writeEnabled&&<Text>{t('Saving and editing are not enabled in this environment.','इस वातावरण में सहेजना और संपादन चालू नहीं है।')}</Text>}
    {state.data.writeEnabled&&preview.filter(line=>!state.data.items.some(item=>item.listingId===line.listingId&&item.variantId===(line.variantId??null))).map(line=><View key={line.listingId+':'+(line.variantId??'')}>
      {button(t('Save to account: ','खाते में सहेजें: ')+line.title+' × '+line.quantity,()=>prepare({action:'add',listingId:line.listingId,variantId:line.variantId,quantity:line.quantity},line.title+' × '+line.quantity))}
    </View>)}
    {activeReview&&<View><Text>{t('Confirm change: ','बदलाव की पुष्टि करें: ')}{activeReview.label}</Text>
     {button(t('Confirm','पुष्टि करें'),()=>{setReview(null);const intent=activeReview.intent;if(intent.action==='add'&&!preview.some(line=>line.listingId===intent.listingId&&(line.variantId??null)===(intent.variantId??null)&&line.quantity===intent.quantity))return;void host.current?.apply(intent);})}
     {button(t('Cancel','रद्द करें'),()=>setReview(null))}
    </View>}
   </>}
   {button(t('Refresh saved basket','सहेजी कार्ट रीफ़्रेश करें'),()=>{setReview(null);void host.current?.load();},state.phase==='loading'||state.phase==='saving')}
  </>}
 </View>;
}
