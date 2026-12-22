import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import type {NativeModerationSession} from './moderation-session.js';
import {createNativeAppointmentNotifications,notificationCopy,notificationLabel,type NativeNotificationState} from './appointment-notifications.js';
const blank:NativeNotificationState={phase:'idle',notifications:[],truncated:false};
export function NativeAppointmentNotifications({session,apiBaseUrl,testApiOrigin,language='en'}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string}){
 const c=notificationCopy(language),source=apiBaseUrl+'|'+testApiOrigin;
 const [saved,setSaved]=useState({session,source,value:blank});
 const state=saved.session===session&&saved.source===source?saved.value:blank;
 const host=useRef<ReturnType<typeof createNativeAppointmentNotifications>|null>(null);
 useEffect(()=>{
  let active=true;
  const controller=createNativeAppointmentNotifications({session,apiBaseUrl,testApiOrigin,render:value=>{if(active)setSaved({session,source,value});}});
  host.current=controller;void controller.load();
  const listener=AppState.addEventListener('change',value=>{if(value==='active')void controller.load();else controller.clear();});
  return()=>{active=false;listener.remove();controller.dispose();if(host.current===controller)host.current=null;};
 },[session,apiBaseUrl,testApiOrigin]);
 const busy=state.phase==='loading'||state.phase==='updating';
 const button=(label:string,onPress:()=>void)=><Pressable accessibilityRole="button" accessibilityState={{disabled:busy}} disabled={busy} onPress={onPress} style={{minHeight:48,justifyContent:'center'}}><Text>{label}</Text></Pressable>;
 const time=(value:string)=>new Intl.DateTimeFormat(language.startsWith('hi')?'hi-IN':'en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(value));
 return <View style={{gap:12}}>
  <Text>{c.note}</Text>
  {state.phase!=='ready'&&state.phase!=='idle'&&<Text accessibilityLiveRegion="polite" accessibilityRole={['error','uncertain'].includes(state.phase)?'alert':undefined}>{c[state.phase]}</Text>}
  {state.phase==='ready'&&!state.notifications.length&&<Text>{c.empty}</Text>}
  {state.notifications.map(n=><View key={n.id} style={{gap:4}}>
   <Text accessibilityRole="header">{notificationLabel(n.event_type,language)}</Text>
   <Text>{time(n.created_at)} · IST</Text><Text>{n.read_at?c.read:c.unread}</Text>
   {!n.read_at&&button(c.mark,()=>void host.current?.markRead(n.id))}
  </View>)}
  {state.truncated&&<Text>{c.more}</Text>}
  {button(c.refresh,()=>void host.current?.load())}
 </View>;
}
