import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createProviderBatchPlanner,indiaDate,summarizeProviderBatch,type BatchState} from '../../src/lib/services/provider-availability.js';
import {getProviderAvailability,probeProviderAvailabilityBatch,sendAppointmentCommand} from '../../src/lib/services/appointment-lifecycle-client.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import type {NativeModerationSession} from './moderation-session.js';
const weekdays=[{value:1,label:'Mon'},{value:2,label:'Tue'},{value:3,label:'Wed'},{value:4,label:'Thu'},{value:5,label:'Fri'},{value:6,label:'Sat'},{value:0,label:'Sun'}];
const blank:BatchState={phase:'idle',context:null,plan:null,message:'',count:0};
const tomorrow=()=>indiaDate(Date.now()+86400000);
export function NativeAvailabilityBatch({session,apiBaseUrl,testApiOrigin,businessId,externalBusy,onBusy,onVerified=()=>{}}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;businessId:string;externalBusy:boolean;onBusy:(busy:boolean)=>void;onVerified?:()=>void}){
 const [state,setState]=useState<BatchState>(blank),[service,setService]=useState(''),[first,setFirst]=useState(tomorrow),[last,setLast]=useState(tomorrow),[days,setDays]=useState([0,1,2,3,4,5,6]),[start,setStart]=useState('09:00'),[end,setEnd]=useState('17:00'),[resource,setResource]=useState('default');
 const host=useRef<ReturnType<typeof createProviderBatchPlanner>|null>(null);
 const latest=useRef(onBusy);latest.current=onBusy;
 const verified=useRef(onVerified);verified.current=onVerified;
 useEffect(()=>{
  const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
  const requireActor=async(expected?:string)=>{const auth=await session.getSession();if(expected&&auth.userId!==expected)throw Object.assign(Error('Account changed.'),{status:401});return auth;};
  let active=true;
  const planner=createProviderBatchPlanner({
   read:async(id,expected,signal)=>{const auth=await requireActor(expected);if(signal.aborted)throw Error('Cancelled');const data=await getProviderAvailability(id,{baseUrl,accessToken:auth.accessToken,expectedUserId:auth.userId,signal});await requireActor(auth.userId);return data;},
   probe:async(id,command,actorId,signal)=>{const auth=await requireActor(actorId);if(signal.aborted)throw Error('Cancelled');const data=await probeProviderAvailabilityBatch(id,command,{baseUrl,accessToken:auth.accessToken,expectedUserId:actorId,signal});await requireActor(actorId);return data;},
   send:async(command,actorId,signal)=>{const auth=await requireActor(actorId);if(signal.aborted)throw Error('Cancelled');return sendAppointmentCommand(command,{baseUrl,accessToken:auth.accessToken,expectedUserId:actorId,signal});},
   render:value=>{if(active){setState(value);if(value.phase==='success')verified.current();}}
  });
  host.current=planner;setService('');void planner.load(businessId,session.snapshot()?.userId);
  let identity=session.snapshot()?.userId??null;
  const unsubscribe=session.subscribe(value=>{const next=value?.userId??null;if(identity!==next){identity=next;planner.clear();setService('');}});
  const listener=AppState.addEventListener('change',value=>{if(value!=='active'){planner.clear();setService('');}else if(session.snapshot()?.userId){void planner.load(businessId,session.snapshot()?.userId);}});
  return()=>{active=false;listener.remove();unsubscribe();planner.dispose();host.current=null;latest.current(false);};
 },[session,apiBaseUrl,testApiOrigin,businessId]);
 const locked=['loading','confirm','saving','uncertain','rejected'].includes(state.phase);
 useEffect(()=>{latest.current(locked);},[locked]);
 const field=(label:string,value:string,change:(value:string)=>void,maxLength:number)=><View style={{gap:4}}><Text>{label}</Text><TextInput style={{borderWidth:1,borderColor:'#b8bac2',borderRadius:8,padding:10}} accessibilityLabel={label} value={value} onChangeText={change} editable={!locked&&!externalBusy} maxLength={maxLength} autoCapitalize="none"/></View>;
 const button=(label:string,run:()=>void,disabled=false,primary=false)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={{borderWidth:1,borderColor:'#7c8a80',borderRadius:8,padding:10,opacity:disabled ? 0.5 : 1,backgroundColor:primary?'#dcece1':'transparent'}} onPress={run}><Text>{label}</Text></Pressable>;
 const context=state.context?.businessId===businessId?state.context:null,selected=context?.services.find(s=>s.id===service&&s.canSchedule);
 return <View style={{gap:10,borderWidth:1,borderColor:'#d8dcd9',borderRadius:12,padding:12}}>
  <Text accessibilityRole="header" style={{fontSize:18,fontWeight:'600'}}>Publish appointment availability</Text>
  <Text>India standard time (IST). Choose dates within the next 30 days; each batch covers up to 14 days and 100 slots.</Text>
  {state.phase==='loading'&&<Text accessibilityLiveRegion="polite">Loading approved services…</Text>}
  {context&&!context.servicesTruncated&&<View style={{gap:8}}>
   <Text>Choose an approved service</Text>
   {context.services.map(s=><Pressable key={s.id} accessibilityRole="button" accessibilityState={{selected:s.id===service,disabled:locked||externalBusy||!s.canSchedule}} disabled={locked||externalBusy||!s.canSchedule} onPress={()=>setService(s.id)} style={{padding:10,borderWidth:1,borderColor:s.id===service?'#177448':'#c8cec9',borderRadius:8,opacity:s.canSchedule?1:.6}}><Text>{s.title+' · '+(s.canSchedule?s.durationMinutes+' min':'Not ready for booking')+(s.id===service?' · Selected':'')}</Text></Pressable>)}
   {!context.services.some(s=>s.canSchedule)&&<Text>Complete provider verification and service approval before opening appointments.</Text>}
   {!!selected&&<View style={{gap:8}}>
    {field('First date (YYYY-MM-DD)',first,setFirst,10)}{field('Last date (YYYY-MM-DD)',last,setLast,10)}
    <Text>Days to include</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{weekdays.map(d=><Pressable key={d.value} accessibilityRole="checkbox" accessibilityState={{checked:days.includes(d.value),disabled:locked||externalBusy}} disabled={locked||externalBusy} onPress={()=>setDays(old=>old.includes(d.value)?old.filter(n=>n!==d.value):[...old,d.value])} style={{padding:10,borderWidth:1,borderColor:'#8b9d91',borderRadius:8,backgroundColor:days.includes(d.value)?'#dcece1':'transparent'}}><Text>{d.label}</Text></Pressable>)}</View>
    {field('Start time (HH:MM IST)',start,setStart,5)}{field('End time (HH:MM IST)',end,setEnd,5)}{field('Resource key',resource,setResource,80)}
    <Text>Use the same resource key for services sharing a clinician, room or groomer. Each resource admits one appointment at a time.</Text>
    {button('Review availability',()=>host.current?.prepare({serviceListingId:service,firstDate:first,lastDate:last,weekdays:days,startLocalTime:start,endLocalTime:end,resourceKey:resource}),locked||externalBusy,true)}
   </View>}
  </View>}
  {state.phase==='confirm'&&state.plan&&<View style={{gap:8}}><Text accessibilityRole="header">Confirm new availability</Text><Text>{summarizeProviderBatch(state.plan)}</Text><Text>All slots are saved together or none are. Waiting-list offers may hold some slots.</Text>{button('Publish all reviewed slots',()=>void host.current?.confirm(),externalBusy,true)}{button('Keep schedule unchanged',()=>host.current?.cancel(),externalBusy)}</View>}
  {state.phase==='saving'&&<Text accessibilityLiveRegion="polite">Saving and verifying availability…</Text>}
  {!!state.message&&<Text accessibilityRole={['error','invalid','rejected','uncertain'].includes(state.phase)?'alert':undefined} accessibilityLiveRegion="polite">{state.message}{state.phase==='success'?' '+state.count+' slots verified.':''}</Text>}
  {['uncertain','rejected'].includes(state.phase)&&button('Check current availability',()=>void host.current?.reconcile(),externalBusy)}
  {['ready','success','invalid','error','idle'].includes(state.phase)&&button('Refresh availability',()=>void host.current?.load(businessId,session.snapshot()?.userId),externalBusy)}
 </View>;
}
