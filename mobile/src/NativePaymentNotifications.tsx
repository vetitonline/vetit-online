import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {NativeBuyerOrders} from './NativeBuyerOrders';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';
import {createPaymentNotificationWorkspace,paymentNotificationCopy,paymentNotificationLabel,type PaymentNotificationState} from '../../src/lib/buyer/payment-notifications.js';
export function NativePaymentNotifications({session,apiBaseUrl,testApiOrigin,language='en'}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:'en'|'hi'}){
 const source=apiBaseUrl+'|'+testApiOrigin;
 const [identity,setIdentity]=useState({session,owner:session.snapshot()?.userId??null});
 const owner=identity.session===session?identity.owner:null;
 const [foreground,setForeground]=useState(AppState.currentState==null||AppState.currentState==='active');
 const liveOwner=session.snapshot()?.userId??null;
 const [view,setView]=useState<{session:NativeModerationSession;owner:string|null;source:string;state:PaymentNotificationState}>({session,owner:null,source:'',state:{phase:'idle'}});
 const state:PaymentNotificationState=foreground&&owner&&owner===liveOwner&&view.session===session&&view.owner===owner&&view.source===source?view.state:{phase:'idle'};
 const host=useRef<ReturnType<typeof createPaymentNotificationWorkspace>|null>(null);
 const copy=paymentNotificationCopy(language);
 const [selected,setSelected]=useState<{session:NativeModerationSession;owner:string;source:string;orderId:string}|null>(null);
 const selectedOrder=foreground&&selected&&selected.session===session&&selected.owner===owner&&owner===liveOwner&&selected.source===source?selected.orderId:null;
 const scope=useRef({session,owner,source,foreground});scope.current={session,owner,source,foreground};
 const current=()=>!!owner&&scope.current.foreground&&scope.current.session===session&&scope.current.owner===owner&&scope.current.source===source&&session.snapshot()?.userId===owner;
 // Keep identity and foreground protection active even when order detail
 // replaces the inbox. Never carry an order reference into another account.
 useEffect(()=>{
  let mounted=true;
  const watch=(next:{userId:string}|null)=>{
   if(!mounted)return;
   const nextOwner=next?.userId??null;
   setIdentity(prev=>prev.session===session&&prev.owner===nextOwner?prev:{session,owner:nextOwner});
   setSelected(prev=>prev?.session===session&&prev.owner===nextOwner?prev:null);
  };
  watch(session.snapshot());const unsub=session.subscribe(watch);
  const lifecycle=AppState.addEventListener('change',value=>{const active=value==='active';scope.current.foreground=active;setForeground(active);if(!active){setSelected(null);host.current?.clear();}});
  return()=>{mounted=false;unsub();lifecycle.remove();};
 },[session]);
 useEffect(()=>{
  if(!foreground||!owner||owner!==session.snapshot()?.userId||selectedOrder)return;
  let active=true;let controller:ReturnType<typeof createPaymentNotificationWorkspace>;
  try{controller=createPaymentNotificationWorkspace({baseUrl:resolveMobileApiBase(apiBaseUrl,testApiOrigin),render:s=>{if(active&&session.snapshot()?.userId===owner)setView({session,owner,source,state:s});},getIdentity:async signal=>{
   const auth=await session.getSession();if(auth.userId!==owner||session.snapshot()?.userId!==owner||signal.aborted)throw Error('Session changed');return auth;
  }});}catch{setView({session,owner,source,state:{phase:'unavailable'}});return;}
  host.current=controller;void controller.newest();
  const unsub=session.subscribe(next=>{if(next?.userId!==owner)controller.clear();});
  return()=>{active=false;unsub();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,owner,apiBaseUrl,testApiOrigin,selectedOrder,foreground]);
 const page=state.phase==='ready'?state.page:null;
 const busy=state.phase==='loading'||state.phase==='marking';
 const status=state.phase==='loading'?copy.loading:state.phase==='marking'?copy.marking:state.phase==='uncertain'?copy.uncertain:state.phase==='unavailable'?copy.unavailable:state.phase==='ready'?(state.notice==='read'?copy.confirmed:state.notice==='unread'?copy.unconfirmed:page?.rows.length?'':copy.empty):'';
 if(selectedOrder)return <View style={styles.panel}><Pressable accessibilityRole="button" style={styles.button} onPress={()=>setSelected(null)}><Text style={styles.label}>{copy.back}</Text></Pressable><NativeBuyerOrders key={selectedOrder} session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} initialOrderId={selectedOrder}/></View>;
 return <View style={styles.panel}>
  <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text><Text style={styles.body}>{copy.notice}</Text>
  {!!status&&<Text accessibilityLiveRegion="polite" style={styles.body}>{status}</Text>}
  {page?.rows.map(row=><View key={row.source+':'+row.orderId+':'+row.referenceId} style={styles.card}>
   <Text accessibilityRole="header" style={styles.label}>{paymentNotificationLabel(row.status,language)}</Text>
   <Text style={styles.body}>{row.readAt?copy.read:copy.unread} · {new Date(row.createdAt).toLocaleString('en-IN')}</Text>
   <Text style={styles.body}>{formatWorkspaceMoney(row.amountMinor,row.currency,language)}</Text><Text style={styles.body}>{copy.order} {row.orderId}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel={copy.open+' '+row.orderId} style={styles.button} onPress={()=>{if(!current()||!owner)return;host.current?.clear();setSelected({session,owner,source,orderId:row.orderId});}}><Text style={styles.label}>{copy.open}</Text></Pressable>
   {row.readAt===null&&<Pressable accessibilityRole="button" accessibilityLabel={copy.mark+' '+row.source+' '+row.orderId+' '+row.referenceId} style={styles.button} onPress={()=>{if(current())void host.current?.markRead({source:row.source,orderId:row.orderId,referenceId:row.referenceId});}}><Text style={styles.label}>{copy.mark}</Text></Pressable>}
  </View>)}
  {state.phase==='uncertain'&&<Pressable accessibilityRole="button" style={styles.button} onPress={()=>{if(current())void host.current?.recheck();}}><Text style={styles.label}>{copy.recheck}</Text></Pressable>}
  {page?.more&&<Pressable accessibilityRole="button" style={styles.button} onPress={()=>{if(current())void host.current?.older();}}><Text style={styles.label}>{copy.older}</Text></Pressable>}
  <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}} style={styles.button} onPress={()=>{if(current())void host.current?.newest();}}><Text style={styles.label}>{copy.newest}</Text></Pressable>
 </View>;
}
const styles=StyleSheet.create({panel:{gap:12},title:{fontWeight:'700',fontSize:20,color:'#452779'},label:{fontWeight:'600',fontSize:16,color:'#452779'},body:{fontSize:16,lineHeight:23,color:'#292431'},button:{minHeight:48,borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,justifyContent:'center'},card:{borderWidth:1,borderColor:'#e8e1ed',borderRadius:8,padding:10,gap:6}});
