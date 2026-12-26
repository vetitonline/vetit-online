import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {NativeBuyerOrders} from './NativeBuyerOrders';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';
import {createPaymentNotificationWorkspace,paymentNotificationCopy,paymentNotificationLabel,type PaymentNotificationState} from '../../src/lib/buyer/payment-notifications.js';
export function NativePaymentNotifications({session,apiBaseUrl,testApiOrigin,language='en'}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:'en'|'hi'}){
 const [state,setState]=useState<PaymentNotificationState>({phase:'idle'}),host=useRef<ReturnType<typeof createPaymentNotificationWorkspace>|null>(null);
 const copy=paymentNotificationCopy(language);
 const [selectedOrder,setSelectedOrder]=useState<string|null>(null);
 useEffect(()=>{
  if(selectedOrder)return;
  const owner=session.snapshot()?.userId;let active=true;
  const controller=createPaymentNotificationWorkspace({baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),render:s=>{if(active)setState(s);},getIdentity:async signal=>{
   const identity=await session.getSession();if(!owner||identity.userId!==owner||signal.aborted)throw Error('Session changed');return identity;
  }});
  host.current=controller;void controller.newest();
  const unsub=session.subscribe(identity=>{if(identity?.userId!==owner)controller.clear();});
  const sub=AppState.addEventListener('change',value=>{if(value==='active'&&session.snapshot()?.userId===owner)void controller.newest();else controller.clear();});
  return()=>{active=false;unsub();sub.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin,selectedOrder]);
 const page=state.phase==='ready'?state.page:null;
 const busy=state.phase==='loading'||state.phase==='marking';
 const status=state.phase==='loading'?copy.loading:state.phase==='marking'?copy.marking:state.phase==='uncertain'?copy.uncertain:state.phase==='unavailable'?copy.unavailable:state.phase==='ready'?(state.notice==='read'?copy.confirmed:state.notice==='unread'?copy.unconfirmed:page?.rows.length?'':copy.empty):'';
 if(selectedOrder)return <View style={styles.panel}><Pressable accessibilityRole="button" style={styles.button} onPress={()=>setSelectedOrder(null)}><Text style={styles.label}>{copy.back}</Text></Pressable><NativeBuyerOrders key={selectedOrder} session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} initialOrderId={selectedOrder}/></View>;
 return <View style={styles.panel}>
  <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text><Text style={styles.body}>{copy.notice}</Text>
  {!!status&&<Text accessibilityLiveRegion="polite" style={styles.body}>{status}</Text>}
  {page?.rows.map(row=><View key={row.source+':'+row.orderId+':'+row.referenceId} style={styles.card}>
   <Text accessibilityRole="header" style={styles.label}>{paymentNotificationLabel(row.status,language)}</Text>
   <Text style={styles.body}>{row.readAt?copy.read:copy.unread} · {new Date(row.createdAt).toLocaleString('en-IN')}</Text>
   <Text style={styles.body}>{formatWorkspaceMoney(row.amountMinor,row.currency,language)}</Text><Text style={styles.body}>{copy.order} {row.orderId}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel={copy.open+' '+row.orderId} style={styles.button} onPress={()=>{host.current?.clear();setSelectedOrder(row.orderId);}}><Text style={styles.label}>{copy.open}</Text></Pressable>
   {row.readAt===null&&<Pressable accessibilityRole="button" accessibilityLabel={copy.mark+' '+row.source+' '+row.orderId+' '+row.referenceId} style={styles.button} onPress={()=>void host.current?.markRead({source:row.source,orderId:row.orderId,referenceId:row.referenceId})}><Text style={styles.label}>{copy.mark}</Text></Pressable>}
  </View>)}
  {state.phase==='uncertain'&&<Pressable accessibilityRole="button" style={styles.button} onPress={()=>void host.current?.recheck()}><Text style={styles.label}>{copy.recheck}</Text></Pressable>}
  {page?.more&&<Pressable accessibilityRole="button" style={styles.button} onPress={()=>void host.current?.older()}><Text style={styles.label}>{copy.older}</Text></Pressable>}
  <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}} style={styles.button} onPress={()=>void host.current?.newest()}><Text style={styles.label}>{copy.newest}</Text></Pressable>
 </View>;
}
const styles=StyleSheet.create({panel:{gap:12},title:{fontWeight:'700',fontSize:20,color:'#452779'},label:{fontWeight:'600',fontSize:16,color:'#452779'},body:{fontSize:16,lineHeight:23,color:'#292431'},button:{minHeight:48,borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,justifyContent:'center'},card:{borderWidth:1,borderColor:'#e8e1ed',borderRadius:8,padding:10,gap:6}});
