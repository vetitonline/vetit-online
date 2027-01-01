import React,{useEffect,useRef,useState} from 'react';
import {AppState,Share,Pressable,Text,View} from 'react-native';
import {NativeReturnIntake} from './NativeReturnIntake';
import {returnCopy} from '../../src/lib/buyer/return-intake.js';
import {NativeCancellationIntake} from './NativeCancellationIntake';
import {buildOrderSummaryExport,orderSummaryExportCopy,authorizeOrderSummaryExport} from '../../src/lib/buyer/order-summary-export.js';
import {wholeOrderLines,repeatBasketLabels,repeatBasketCopy} from '../../src/lib/buyer/order-repeat-basket.js';
import type {CheckoutQuoteResponse} from '../../src/lib/commerce/checkout-quote.js';
import {NativeRepeatBasket} from './NativeRepeatBasket';
import {repeatTarget,repeatCopy,type RepeatTarget} from '../../src/lib/buyer/order-repeat.js';
import {parcelSupportTarget,parcelSupportCopy,type ParcelSupportTarget} from '../../src/lib/support/parcel-context.js';
import {buyerParcelLines} from '../../src/lib/buyer/order-parcels.js';
import {createNativeBuyerOrders} from './buyer-orders.js';
import type {NativeModerationSession} from './moderation-session.js';
import type {OrderWorkspaceState} from '../../src/lib/buyer/order-workspace.js';
import {workspaceCopy,orderStatusLabel,formatWorkspaceMoney,recordedPaymentCopy} from '../../src/lib/marketplace/workspace-copy.js';
export function NativeBuyerOrders({session,apiBaseUrl,testApiOrigin,language='en',initialOrderId,onReview,onBuyAgain,onAddWholeOrder,onParcelSupport}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;initialOrderId?:string;onReview?:(id:string)=>void;onBuyAgain?:(target:RepeatTarget)=>void;onAddWholeOrder?:(quote:CheckoutQuoteResponse)=>boolean;onParcelSupport?:(target:ParcelSupportTarget)=>void}){
 const copy=workspaceCopy(language);
 const owner=session.snapshot()?.userId;
 const date=(value:string)=>new Date(value).toLocaleString(language==='hi'?'hi-IN':'en-IN');
 const blank:OrderWorkspaceState={phase:'idle',mode:'list',orders:[],detail:null,nextCursor:null};
 const sourceKey=apiBaseUrl+'|'+testApiOrigin+'|'+(initialOrderId??'');
 const startOrder=useRef(initialOrderId);
 const [saved,setState]=useState({source:session,sourceKey,owner,value:blank});
 const state=saved.source===session&&saved.sourceKey===sourceKey&&saved.owner===owner?saved.value:blank;
 const repeatLines=state.detail?wholeOrderLines(state.detail):null;
 const summary=state.detail?buildOrderSummaryExport(state.detail,language):null;
 const exportCopy=orderSummaryExportCopy(language);
 const exportScope=useRef({session,owner,sourceKey,detail:state.detail});exportScope.current={session,owner,sourceKey,detail:state.detail};
 const exporting=useRef(false);
 const [exportError,setExportError]=useState<NonNullable<OrderWorkspaceState['detail']>|null>(null);
 const shareSummary=async()=>{
  const detail=state.detail;if(!detail||!summary||!owner||exporting.current)return;
  const current=()=>exportScope.current.session===session&&exportScope.current.owner===owner&&exportScope.current.sourceKey===sourceKey&&exportScope.current.detail===detail&&session.snapshot()?.userId===owner;
  if(!current())return;exporting.current=true;setExportError(null);
  try{const ok=await authorizeOrderSummaryExport({summary,actorId:owner,getIdentity:()=>session.getSession(),isCurrent:current,emit:value=>Share.share({message:value.text})});
    if(!ok&&current())setExportError(detail);
  }finally{exporting.current=false;}
 };

 const payment=recordedPaymentCopy(state.detail?.payment,language);
 const host=useRef<ReturnType<typeof createNativeBuyerOrders>|null>(null);
 useEffect(()=>{let active=true;const controller=createNativeBuyerOrders({session,apiBaseUrl,testApiOrigin,render:value=>{if(active){exportScope.current.detail=null;setState({source:session,sourceKey,owner:session.snapshot()?.userId,value});}}});host.current=controller;startOrder.current=initialOrderId;const loadStart=()=>controller.load(startOrder.current?{orderId:startOrder.current}:{});void loadStart();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void loadStart();else {exportScope.current.detail=null;controller.clear();}});
  return()=>{active=false;exportScope.current.detail=null;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin,initialOrderId]);
 const button=(label:string,onPress:()=>void)=><Pressable accessibilityRole="button" style={{minHeight:48,justifyContent:'center'}} disabled={state.phase==='loading'} onPress={onPress}><Text>{label}</Text></Pressable>;
 return <View style={{gap:12}}><Text accessibilityRole="header">{copy.orders}</Text><Text>{copy.ordersIntro}</Text>
  {state.phase==='loading'&&<Text accessibilityLiveRegion="polite">{copy.loading}</Text>}
  {state.phase==='signin'&&<Text>{copy.signin}</Text>}
  {state.phase==='empty'&&<Text>{copy.empty}</Text>}
  {state.phase==='notfound'&&<Text>{copy.notfound}</Text>}
  {state.phase==='error'&&<Text accessibilityRole="alert">{copy.error}</Text>}
  {state.mode==='list'&&state.orders.map(order=><View key={order.id} style={{gap:6}}><Text>{orderStatusLabel(order.order_status,language)} · {formatWorkspaceMoney(order.total_minor,order.currency_code,language)}</Text><Text>{copy.date}: {date(order.created_at)}</Text>{button(copy.view,()=>void host.current?.load({orderId:order.id}))}</View>)}
  {state.detail&&<View style={{gap:6}}><Text>{orderStatusLabel(state.detail.order.order_status,language)}</Text><Text>{copy.date}: {date(state.detail.order.created_at)}</Text>
   <Text>{copy.subtotal}: {formatWorkspaceMoney(state.detail.order.subtotal_minor,state.detail.order.currency_code,language)}</Text>
   <Text>{copy.delivery}: {formatWorkspaceMoney(state.detail.order.delivery_minor,state.detail.order.currency_code,language)}</Text>
   <Text>{copy.tax}: {formatWorkspaceMoney(state.detail.order.tax_minor,state.detail.order.currency_code,language)}</Text>
   <Text>{copy.total}: {formatWorkspaceMoney(state.detail.order.total_minor,state.detail.order.currency_code,language)}</Text>
   {summary&&owner&&<View><Text>{exportCopy.notInvoice}</Text><Text>{exportCopy.notice}</Text>{button(exportCopy.share,()=>void shareSummary())}{exportError===state.detail&&<Text accessibilityRole="alert">{exportCopy.unavailable}</Text>}</View>}
   {payment&&<View><Text accessibilityRole="header">{payment.title}</Text><Text>{payment.status}</Text><Text>{payment.note}</Text></View>}
   <Text>{copy.items}</Text>{state.detail.items.length?state.detail.items.map(item=>{const target=repeatTarget(state.detail!.order,item);return <View key={item.id}><Text>{item.title_snapshot} · {copy.qty}: {item.quantity} × {formatWorkspaceMoney(item.unit_price_minor,item.currency_code,language)} = {formatWorkspaceMoney(item.quantity*item.unit_price_minor,item.currency_code,language)}</Text>{onBuyAgain&&target&&button(repeatCopy(language).action,()=>{if(owner&&session.snapshot()?.userId===owner)onBuyAgain(target);})}{onReview&&state.detail?.fulfilments.some(f=>f.status==='delivered'&&f.contents?.items.some(line=>line.orderItemId===item.id))&&button('Check review eligibility',()=>onReview(item.id))}</View>;}):<Text>{copy.noItems}</Text>}
   {onAddWholeOrder&&owner&&(repeatLines?<NativeRepeatBasket key={state.detail.order.id+':'+owner} lines={repeatLines} labels={repeatBasketLabels(state.detail,repeatLines)??undefined} actorId={owner} session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} onAdd={onAddWholeOrder}/>:state.detail.items.some(item=>repeatTarget(state.detail!.order,item))?<Text>{repeatBasketCopy(language).unavailable}</Text>:null)}
   <Text>{copy.tracking}</Text>{state.detail.fulfilments.length?state.detail.fulfilments.map(item=>{const lines=buyerParcelLines(item,state.detail!.items),parcelTarget=parcelSupportTarget(state.detail!.order,item);return <View key={item.id} style={{gap:4}}><Text>{orderStatusLabel(item.status,language)}</Text>{item.shipped_at&&<Text>{copy.shipped}: {date(item.shipped_at)}</Text>}
    {item.delivered_at&&<Text>{copy.delivered}: {date(item.delivered_at)}</Text>}
    {item.carrier&&<Text>{copy.carrier}: {item.carrier}</Text>}{item.tracking_reference&&<Text>{copy.reference}: {item.tracking_reference}</Text>}
    <Text accessibilityRole="header">{copy.parcelItems}</Text>{lines.length?lines.map(line=><Text key={line.id}>{line.title} · {copy.qty}: {line.quantity}</Text>):<Text>{item.contents?.state==='unallocated'?copy.parcelUnallocated:copy.parcelUnavailable}</Text>}{onParcelSupport&&parcelTarget&&owner&&!state.detail!.truncated&&button(parcelSupportCopy(language).report,()=>{if(session.snapshot()?.userId===owner)onParcelSupport(parcelTarget);})}</View>;}):<Text>{copy.noTracking}</Text>}
   {state.detail.returns&&<View style={{gap:8}}><Text accessibilityRole="header">{returnCopy(language).title}</Text><Text>{returnCopy(language).intro}</Text>{state.detail.returns.state==='unavailable'?<Text>{returnCopy(language).unavailable}</Text>:
    state.detail.returns.rows.some(row=>row.request||row.recordedDeliveredQuantity>0)?state.detail.returns.rows.filter(row=>row.request||row.recordedDeliveredQuantity>0).map(row=><NativeReturnIntake key={state.detail!.order.id+':'+row.orderItemId} row={row} orderId={state.detail!.order.id} title={state.detail!.items.find(i=>i.id===row.orderItemId)?.title_snapshot??row.orderItemId} session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language}/>):<Text>{returnCopy(language).unavailable}</Text>}</View>}
   {state.detail.truncated&&<Text>{copy.partial}</Text>}{state.detail.cancellation&&<NativeCancellationIntake key={state.detail.order.id} status={state.detail.cancellation} orderId={state.detail.order.id} session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language}/>} {button(copy.back,()=>{startOrder.current=undefined;void host.current?.load();})}
  </View>}
  {state.mode==='list'&&state.nextCursor&&button(copy.more,()=>void host.current?.load({more:true}))}
  {state.phase==='error'&&button(copy.retry,()=>void host.current?.retry())}
  {state.mode==='detail'&&!state.detail&&state.phase!=='loading'&&state.phase!=='signin'&&button(copy.back,()=>{startOrder.current=undefined;void host.current?.load();})}
  {['ready','empty'].includes(state.phase)&&button(copy.refresh,()=>void host.current?.load(state.detail?{orderId:state.detail.order.id}:{}))}
 </View>;
}
