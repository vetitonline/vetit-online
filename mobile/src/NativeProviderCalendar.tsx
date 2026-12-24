import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createProviderCalendarController,calendarSlotAction,indiaDate,type ProviderCalendarState} from '../../src/lib/services/provider-availability.js';
import {getProviderCalendar,sendAppointmentCommand} from '../../src/lib/services/appointment-lifecycle-client.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import type {NativeModerationSession} from './moderation-session.js';
const blank:ProviderCalendarState={phase:'idle',page:null,pageNumber:1,operation:null,message:''};
const time=(v:string)=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v));
export function NativeProviderCalendar({session,apiBaseUrl,testApiOrigin,businessId,externalBusy,onBusy,refreshKey=0}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;businessId:string;externalBusy:boolean;onBusy:(busy:boolean)=>void;refreshKey?:number}){
 const [state,setState]=useState<ProviderCalendarState>(blank),[day,setDay]=useState(()=>indiaDate());
 const host=useRef<ReturnType<typeof createProviderCalendarController>|null>(null),latest=useRef(onBusy);latest.current=onBusy;
 useEffect(()=>{
  const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
  const requireActor=async(expected?:string)=>{const auth=await session.getSession();if(expected&&auth.userId!==expected)throw Object.assign(Error('Account changed.'),{status:401});return auth;};
  let active=true;
  const controller=createProviderCalendarController({
   read:async(id,query,expected,signal)=>{const auth=await requireActor(expected);if(signal.aborted)throw Error('Cancelled');const result=await getProviderCalendar(id,query,{baseUrl,accessToken:auth.accessToken,expectedUserId:auth.userId,signal});await requireActor(auth.userId);return result;},
   send:async(command,actorId,signal)=>{const auth=await requireActor(actorId);if(signal.aborted)throw Error('Cancelled');return sendAppointmentCommand(command,{baseUrl,accessToken:auth.accessToken,expectedUserId:actorId,signal});},
   render:value=>{if(active)setState(value);}
  });
  host.current=controller;const today=indiaDate();setDay(today);void controller.load(businessId,today,session.snapshot()?.userId);
  let identity=session.snapshot()?.userId??null;
  const unsubscribe=session.subscribe(value=>{const next=value?.userId??null;if(next!==identity){identity=next;controller.clear();}});
  const listener=AppState.addEventListener('change',value=>{if(value!=='active')controller.clear();else if(session.snapshot()?.userId){const today=indiaDate();setDay(today);void controller.load(businessId,today,session.snapshot()?.userId);}});
  return()=>{active=false;unsubscribe();listener.remove();controller.dispose();host.current=null;latest.current(false);};
 },[session,apiBaseUrl,testApiOrigin,businessId]);
 useEffect(()=>{if(refreshKey>0)void host.current?.refresh();},[refreshKey]);
 const locked=['confirm','saving','uncertain','rejected'].includes(state.phase),loading=state.phase==='loading',disabled=locked||loading||externalBusy;
 useEffect(()=>{latest.current(locked);},[locked]);
 const page=state.page?.businessId===businessId?state.page:null;
 const button=(label:string,action:()=>void,off=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled:off}} disabled={off} onPress={action} style={{borderWidth:1,borderColor:'#8a9d90',borderRadius:8,padding:9,opacity:off ? 0.5 : 1}}><Text>{label}</Text></Pressable>;
 return <View style={{borderWidth:1,borderColor:'#d8dcd9',borderRadius:12,padding:12,gap:10}}>
  <Text accessibilityRole="header" style={{fontSize:18,fontWeight:'600'}}>Daily appointment calendar</Text>
  <Text>India standard time. Choose a day and page through all available, held, booked or closed slots.</Text>
  <Text>Calendar date (YYYY-MM-DD)</Text><TextInput accessibilityLabel="Calendar date (YYYY-MM-DD)" value={day} onChangeText={setDay} editable={!disabled} maxLength={10} style={{borderWidth:1,borderColor:'#b8bac2',borderRadius:8,padding:10}}/>
  {button('Load calendar day',()=>void host.current?.load(businessId,day,session.snapshot()?.userId),disabled)}
  {loading&&<Text accessibilityLiveRegion="polite">Loading daily calendar…</Text>}
  {page&&!loading&&<View style={{gap:8}}>
   <Text>{page.localDate+' IST · Page '+state.pageNumber+' · '+page.slots.length+' slots'}</Text>
   {!page.slots.length&&<Text>No appointment slots on this page.</Text>}
   {page.slots.map(slot=>{const action=calendarSlotAction(slot);return <View key={slot.id} style={{borderWidth:1,borderColor:'#ddd',padding:9,borderRadius:8,gap:4}}><Text style={{fontWeight:'600'}}>{slot.title}</Text><Text>{time(slot.startsAt)+'–'+time(slot.endsAt)+' IST · '+slot.resourceKey+' · '+(slot.status==='cancelled'?'Closed':slot.status)}</Text>{action&&button((action==='blockSlot'?'Review closing ':'Review reopening ')+slot.resourceKey+' at '+time(slot.startsAt),()=>host.current?.prepare(slot.id),disabled)}</View>;})}
   <View style={{flexDirection:'row',gap:10,flexWrap:'wrap'}}>{button('Previous calendar page',()=>void host.current?.previous(),disabled||state.pageNumber<=1)}{button('Next calendar page',()=>void host.current?.next(),disabled||!page.hasMore)}</View>
  </View>}
  {state.phase==='confirm'&&state.operation&&<View style={{gap:8}}><Text accessibilityRole="header">Confirm slot change</Text><Text>{(state.operation.action==='blockSlot'?'Close ':'Reopen ')+state.operation.slot.title+' · '+time(state.operation.slot.startsAt)+' IST · '+state.operation.slot.resourceKey}</Text><Text>Closing a held slot may withdraw its waiting-list offer. Booked slots cannot be closed here.</Text>{button('Apply slot change',()=>void host.current?.confirm(),externalBusy)}{button('Keep slot unchanged',()=>host.current?.cancel(),externalBusy)}</View>}
  {state.phase==='saving'&&<Text accessibilityLiveRegion="polite">Saving and verifying slot…</Text>}
  {!!state.message&&<Text accessibilityRole={['error','rejected','uncertain'].includes(state.phase)?'alert':undefined} accessibilityLiveRegion="polite">{state.message}</Text>}
  {['uncertain','rejected'].includes(state.phase)&&button('Check current slot',()=>void host.current?.reconcile(),externalBusy)}
 </View>;
}
