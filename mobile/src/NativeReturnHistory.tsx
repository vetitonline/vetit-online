import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,StyleSheet,Text,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {NativeBuyerOrders} from './NativeBuyerOrders';
import {returnHistoryCopy,returnHistoryRowCopy} from '../../src/lib/buyer/return-history.js';
import {createNativeReturnHistory,type NativeReturnHistoryState} from './return-history.js';

type Selection={session:NativeModerationSession;owner:string;source:string;orderId:string};
export function NativeReturnHistory({session,apiBaseUrl,testApiOrigin,language='en'}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:'en'|'hi'}){
 const source=JSON.stringify([apiBaseUrl,testApiOrigin]),copy=returnHistoryCopy(language);
 const [identity,setIdentity]=useState({session,owner:session.snapshot()?.userId??null});
 const owner=identity.session===session?identity.owner:null,liveOwner=session.snapshot()?.userId??null;
 const [foreground,setForeground]=useState(AppState.currentState==null||AppState.currentState==='active');
 const [lifecycleVersion,setLifecycleVersion]=useState(0);
 const [view,setView]=useState<{session:NativeModerationSession;owner:string|null;source:string;state:NativeReturnHistoryState}>({session,owner:null,source:'',state:{phase:'idle'}});
 const [selected,setSelected]=useState<Selection|null>(null);
 const state:NativeReturnHistoryState=foreground&&owner&&owner===liveOwner&&view.session===session&&view.owner===owner&&view.source===source?view.state:{phase:'idle'};
 const selectedOrder=foreground&&selected&&selected.session===session&&selected.owner===owner&&owner===liveOwner&&selected.source===source?selected.orderId:null;
 const host=useRef<ReturnType<typeof createNativeReturnHistory>|null>(null);
 const scope=useRef({session,owner,source,foreground});scope.current={session,owner,source,foreground};
 const current=()=>!!owner&&scope.current.session===session&&scope.current.owner===owner&&scope.current.source===source&&scope.current.foreground&&session.snapshot()?.userId===owner;
 useEffect(()=>{
  let mounted=true;
  const watch=(next:{userId:string}|null)=>{
   if(!mounted)return;
   const nextOwner=next?.userId??null;
   if(scope.current.session===session&&scope.current.owner!==nextOwner){
    scope.current.owner=nextOwner;host.current?.clear();setSelected(null);
   }
   setIdentity(prev=>prev.session===session&&prev.owner===nextOwner?prev:{session,owner:nextOwner});
  };
  watch(session.snapshot());const unsub=session.subscribe(watch);
  const lifecycle=AppState.addEventListener('change',value=>{
   if(!mounted)return;
   const active=value==='active';scope.current.foreground=active;setForeground(active);setLifecycleVersion(v=>v+1);
   if(!active){setSelected(null);host.current?.clear();}
  });
  return()=>{mounted=false;unsub();lifecycle.remove();};
 },[session]);
 useEffect(()=>{setSelected(null);},[session,source]);
 useEffect(()=>{
  if(!foreground||!owner||owner!==session.snapshot()?.userId||selectedOrder)return;
  let mounted=true,controller:ReturnType<typeof createNativeReturnHistory>;
  try{controller=createNativeReturnHistory({session,owner,apiBaseUrl,testApiOrigin,isCurrent:current,render:s=>{
   if(mounted&&session.snapshot()?.userId===owner)setView({session,owner,source,state:s});
  }});}catch{setView({session,owner,source,state:{phase:'unavailable'}});return;}
  host.current=controller;void controller.newest();
  return()=>{mounted=false;controller.dispose();if(host.current===controller)host.current=null;};
 },[session,owner,apiBaseUrl,testApiOrigin,selectedOrder,foreground,lifecycleVersion]);

 const page=state.phase==='ready'?state.page:null;
 const busy=state.phase==='loading';
 const status=busy?copy.loading:state.phase==='unavailable'?copy.unavailable:page&&!page.rows.length?copy.empty:'';
 if(selectedOrder)return <View style={styles.panel}>
  <Pressable accessibilityRole="button" style={styles.button} onPress={()=>{if(current())setSelected(null);}}><Text style={styles.label}>{copy.back}</Text></Pressable>
  <NativeBuyerOrders key={owner+':'+selectedOrder} session={session} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin} language={language} initialOrderId={selectedOrder}/>
 </View>;
 return <View style={styles.panel}>
  <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text>
  <Text style={styles.body}>{copy.intro}</Text>
  {!!status&&<Text accessibilityLiveRegion="polite" style={styles.body}>{status}</Text>}
  {page?.rows.map(row=>{
   const labels=returnHistoryRowCopy(row,language);
   return <View key={row.requestId} style={styles.card}>
    <Text accessibilityRole="header" style={styles.label}>{labels.reason}</Text>
    <Text style={styles.body}>{copy.quantity}: {row.quantity} · {new Date(row.requestedAt).toLocaleString(language==='hi'?'hi-IN':'en-IN',{timeZone:'Asia/Kolkata',timeZoneName:'short'})}</Text>
    <Text style={styles.body}>{labels.status}</Text>
    <Text selectable style={styles.body}>{copy.orderReference}: {row.orderId}</Text>
    <Text selectable style={styles.body}>{copy.requestReference}: {row.requestId}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={copy.order+' · '+row.requestId} style={styles.button} onPress={()=>{
     if(!current()||!owner||!page)return;const orderId=host.current?.orderFor(row.requestId,page);if(!orderId)return;
     host.current?.clear();setSelected({session,owner,source,orderId});
    }}><Text style={styles.label}>{copy.order}</Text></Pressable>
   </View>;
  })}
  {page?.more&&<Pressable accessibilityRole="button" style={styles.button} onPress={()=>{if(current()&&page)void host.current?.older(page);}}><Text style={styles.label}>{copy.older}</Text></Pressable>}
  <Pressable accessibilityRole="button" disabled={busy||!foreground||!owner||owner!==liveOwner} accessibilityState={{disabled:busy||!foreground||!owner||owner!==liveOwner}} style={styles.button} onPress={()=>{if(current())void host.current?.newest();}}><Text style={styles.label}>{copy.newest}</Text></Pressable>
 </View>;
}
const styles=StyleSheet.create({panel:{gap:12},title:{fontWeight:'700',fontSize:20,color:'#452779'},label:{fontWeight:'600',fontSize:16,color:'#452779'},body:{fontSize:16,lineHeight:23,color:'#292431'},button:{minHeight:48,borderWidth:1,borderColor:'#6339a8',borderRadius:8,padding:10,justifyContent:'center'},card:{borderWidth:1,borderColor:'#e8e1ed',borderRadius:8,padding:10,gap:6}});
