import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {createNativeSellerOperations,type SellerOperationsState} from './seller-operations.js';
import type {NativeModerationSession} from './moderation-session.js';
import {NativeInitialStock} from './NativeInitialStock';
import {NativeInventoryAdjustment} from './NativeInventoryAdjustment';
import {NativeDispatchAddress} from './NativeDispatchAddress';
import {canRevealDispatchAddress} from '../../src/lib/seller/dispatch-address.js';
import {NativeFulfilmentAction} from './NativeFulfilmentAction';
import {FULFILMENT_VIEWS,firstFulfilmentPage,exactFulfilment,olderFulfilmentPage,fulfilmentViewLabel} from '../../src/lib/seller/fulfilment-queue.js';
import {orderStatusLabel} from '../../src/lib/marketplace/workspace-copy.js';

const copy = {
 en:{heading:'Inventory and fulfilment',stock:'Recorded stock',orders:'Fulfilment queue',loading:'Loading…',signin:'Sign in to view seller operations.',error:'Seller operations are temporarily unavailable.',restricted:'An operations role is required.',unavailable:'Records could not be loaded.',empty:'No records yet.',more:'Showing the 25 most recent records.',refresh:'Refresh',onHand:'On hand',reserved:'Reserved',available:'Unreserved',defaultStock:'Default stock',order:'Order',carrier:'Carrier',tracking:'Tracking reference'},
 hi:{heading:'स्टॉक और ऑर्डर की पूर्ति',stock:'दर्ज स्टॉक',orders:'शिपमेंट सूची',loading:'लोड हो रहा है…',signin:'विक्रेता संचालन देखने के लिए साइन इन करें।',error:'विक्रेता संचालन अभी उपलब्ध नहीं है।',restricted:'संचालन की अनुमति आवश्यक है।',unavailable:'रिकॉर्ड लोड नहीं हो सके।',empty:'अभी कोई रिकॉर्ड नहीं है।',more:'25 सबसे हाल के रिकॉर्ड दिखाए जा रहे हैं।',refresh:'फिर लोड करें',onHand:'कुल स्टॉक',reserved:'आरक्षित',available:'उपलब्ध',defaultStock:'डिफ़ॉल्ट स्टॉक',order:'ऑर्डर',carrier:'वाहक',tracking:'ट्रैकिंग संदर्भ'},
};
export function NativeSellerOperations({session,apiBaseUrl,testApiOrigin,language='en',refreshToken=0}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;refreshToken?:number}){
 const c=copy[language==='hi'?'hi':'en'];
 const source=apiBaseUrl+'|'+testApiOrigin;
 const [saved,setSaved]=useState<{session:NativeModerationSession;source:string;value:SellerOperationsState}>({session,source,value:{phase:'idle'}});
 const state:SellerOperationsState=saved.session===session&&saved.source===source?saved.value:{phase:'idle'};
 const host=useRef<ReturnType<typeof createNativeSellerOperations>|null>(null);
 useEffect(()=>{
  let active=true;
  const controller=createNativeSellerOperations({session,apiBaseUrl,testApiOrigin,render:value=>{if(active)setSaved({session,source,value});}});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void controller.load();else controller.clear();});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 useEffect(()=>{if(refreshToken&&state.phase!=='updating')void host.current?.load();},[refreshToken]);
 const sectionMessage=(section:{state:string;rows:unknown[]})=>section.state==='restricted'?c.restricted:section.state==='unavailable'?c.unavailable:!section.rows.length?c.empty:null;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header">{c.heading}</Text>
  {state.phase==='loading'&&<Text accessibilityLiveRegion="polite">{c.loading}</Text>}
  {state.phase==='signin'&&<Text>{c.signin}</Text>}
  {state.phase==='updating'&&<Text accessibilityLiveRegion="polite">{language==='hi'?'स्थिति अपडेट हो रही है…':'Submitting status…'}</Text>}
  {state.phase==='uncertain'&&<Text accessibilityRole="alert">{language==='hi'?'अपडेट की पुष्टि नहीं हुई। दोबारा प्रयास करने से पहले रीफ़्रेश करें।':'Update not confirmed. Refresh and check the current status before trying again.'}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{c.error}</Text>}
  {state.phase==='refresh_required'&&<Text accessibilityRole="alert">{language==='hi'?'शिपमेंट अपडेट की पुष्टि हुई। सूची फिर लोड करें।':'Shipment update verified. Refresh the queue to see current records.'}</Text>}
  {state.phase==='ready'&&<>
   <Text accessibilityRole="header">{c.stock}</Text>
   {!state.data.inventoryActions&&<Text>{language==='hi'?'इस वातावरण में स्टॉक बदलाव चालू नहीं हैं।':'Stock adjustments are not enabled in this environment.'}</Text>}
   {sectionMessage(state.data.inventory)&&<Text>{sectionMessage(state.data.inventory)}</Text>}
   {state.data.inventory.rows.map(row=><View key={row.id} style={{gap:4}}>
    <Text>{row.seller_sku??row.product_variant_id} · {row.business_name??row.business_id}</Text>
    <Text>{row.stock_location??c.defaultStock}</Text>
    <Text>{c.onHand}: {row.quantity_on_hand} · {c.reserved}: {row.quantity_reserved} · {c.available}: {row.quantity_on_hand-row.quantity_reserved}</Text>
    {state.data.inventoryActions&&row.updated_at&&<NativeInventoryAdjustment key={row.id+row.updated_at+row.quantity_on_hand+':'+row.quantity_reserved} row={row} language={language} onConfirm={quantityOnHand=>void host.current?.adjustStock({reviewedRow:row,quantityOnHand})}/>}
   </View>)}
   {state.data.inventory.more&&<Text>{c.more}</Text>}
   {state.data.initialStock&&<View style={{gap:8}}><Text accessibilityRole="header">{language==='hi'?'शुरुआती स्टॉक':'Set initial stock'}</Text>{sectionMessage(state.data.initialStock)&&<Text>{sectionMessage(state.data.initialStock)}</Text>}{state.data.initialStock.rows.map(candidate=><NativeInitialStock key={candidate.variantId} candidate={candidate} language={language} onConfirm={quantityOnHand=>void host.current?.initializeStock({candidate,quantityOnHand})}/>)}{state.data.initialStock.more&&<Text>{language==='hi'?'पहले 25 विकल्प। अधिक देखने के लिए रीफ़्रेश करें।':'First 25 eligible variants. Refresh after setting stock to see more.'}</Text>}</View>}
   <Text accessibilityRole="header">{c.orders}</Text>
   {state.fulfilmentQuery?.kind==='exact'&&<Pressable accessibilityRole="button" onPress={()=>void host.current?.load(firstFulfilmentPage())} style={{minHeight:48,justifyContent:'center'}}><Text>{language==='hi'?'शिपमेंट सूची पर लौटें':'Back to fulfilment queue'}</Text></Pressable>}
   {state.data.fulfilments.state!=='restricted'&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{FULFILMENT_VIEWS.map(view=>{const selected=(state.fulfilmentQuery?.kind==='page'?state.fulfilmentQuery.view:'all')===view;return <Pressable key={view} accessibilityRole="button" accessibilityState={{selected}} onPress={()=>void host.current?.load(firstFulfilmentPage(view))} style={{minHeight:48,padding:8,borderWidth:1,borderColor:selected?'#5034a0':'#aaa',justifyContent:'center'}}><Text>{fulfilmentViewLabel(view,language)}</Text></Pressable>;})}</View>}
   {!state.data.forwardActions&&<Text>{language==='hi'?'इस वातावरण में शिपमेंट अपडेट चालू नहीं हैं।':'Shipment status updates are not enabled in this environment.'}</Text>}
   {sectionMessage(state.data.fulfilments)&&<Text>{sectionMessage(state.data.fulfilments)}</Text>}
   {state.data.fulfilments.rows.map(row=><View key={row.id} style={{gap:4}}>
    <Text>{c.order}: {row.order_id}</Text><Text>{row.business_name??row.business_id} · {orderStatusLabel(row.status,language)}</Text>
    {row.carrier&&<Text>{c.carrier}: {row.carrier}</Text>}
    {row.tracking_reference&&<Text>{c.tracking}: {row.tracking_reference}</Text>}
    {state.fulfilmentQuery?.kind!=='exact'&&row.packing_list.state==='unavailable'&&<Pressable accessibilityRole="button" onPress={()=>void host.current?.load(exactFulfilment(row.id))} style={{minHeight:48,justifyContent:'center'}}><Text>{language==='hi'?'इस शिपमेंट की अलग से समीक्षा करें':'Review this parcel separately'}</Text></Pressable>}
    <Text accessibilityRole="header">{language==='hi'?'पैकिंग सूची':'Packing list'}</Text>
    {row.packing_list.state==='available'?row.packing_list.items.map(item=><View key={item.id}><Text>{item.title}</Text><Text>{item.sku??item.variantId??(language==='hi'?'मूल उत्पाद':'Base product')} · {language==='hi'?'मात्रा':'Qty'} {item.quantity}</Text></View>):<Text>{row.packing_list.state==='unallocated'?(language==='hi'?'इस शिपमेंट में अभी कोई वस्तु आवंटित नहीं है।':'No items allocated to this shipment yet.'):(language==='hi'?'पैकिंग सूची उपलब्ध नहीं है। रीफ़्रेश करें।':'Packing list unavailable; refresh to verify.')}</Text>}
    {state.data.dispatchAddress&&canRevealDispatchAddress(row)&&<NativeDispatchAddress fulfilmentId={row.id} session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language}/>}
    {state.data.forwardActions&&row.packing_list.state==='available'&&<NativeFulfilmentAction key={row.id+row.status} status={row.status} language={language} onConfirm={(carrier,trackingReference)=>void host.current?.advance({fulfilmentId:row.id,expectedStatus:row.status,carrier,trackingReference})} />}
   </View>)}
   {state.data.fulfilments.more&&olderFulfilmentPage(state.fulfilmentQuery,state.data.fulfilments)&&<Pressable accessibilityRole="button" onPress={()=>{const next=olderFulfilmentPage(state.fulfilmentQuery,state.data.fulfilments);if(next)void host.current?.load(next);}} style={{minHeight:48,justifyContent:'center'}}><Text>{language==='hi'?'पुराने शिपमेंट':'Older fulfilments'}</Text></Pressable>}
   {state.fulfilmentQuery?.kind==='page'&&state.fulfilmentQuery.beforeAt&&<Pressable accessibilityRole="button" onPress={()=>void host.current?.load(firstFulfilmentPage(state.fulfilmentQuery?.kind==='page'?state.fulfilmentQuery.view:'all'))} style={{minHeight:48,justifyContent:'center'}}><Text>{language==='hi'?'पहला पेज':'First page'}</Text></Pressable>}
  </>}
  <Pressable accessibilityRole="button" disabled={state.phase==='loading'||state.phase==='updating'} accessibilityState={{disabled:state.phase==='loading'||state.phase==='updating'}} style={{minHeight:48,justifyContent:'center'}} onPress={()=>void host.current?.load()}><Text>{c.refresh}</Text></Pressable>
 </View>;
}
