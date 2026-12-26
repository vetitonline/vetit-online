import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {NativePublicReviews} from './NativePublicReviews';
import {requestProviderProfile,type PublicProviderProfile} from '../../src/lib/services/provider-profile.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {formatWorkspaceMoney} from '../../src/lib/marketplace/workspace-copy.js';

type Phase='loading'|'ready'|'not_found'|'error'|'paused';
const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export function NativeProviderProfile({businessId,apiBaseUrl,testApiOrigin,language='en',onClose,renderBooking,onFavourite,reviews=false}:{businessId:string;apiBaseUrl:string;testApiOrigin:string;language?:string;onClose:()=>void;onFavourite?:()=>void;reviews?:boolean;renderBooking?:(serviceId:string,close:()=>void)=>React.ReactNode}){
 const source=businessId+'|'+apiBaseUrl+'|'+testApiOrigin;
 const [saved,setSaved]=useState<{source:string;phase:Phase;data:PublicProviderProfile|null}>({source,phase:'loading',data:null});
 const state=saved.source===source?saved:{source,phase:'loading' as const,data:null};
 const [chosen,setChosen]=useState<{source:string;id:string}|null>(null);
 const [revision,setRevision]=useState(0);
 const epoch=useRef(0);
 useEffect(()=>{
  let active=true,request:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const clear=(phase:Phase)=>{
   epoch.current++;request?.abort();clearTimeout(timer);setChosen(null);
   if(active)setSaved({source,phase,data:null});
  };
  const load=async()=>{
   clear('loading');const generation=epoch.current;const task=new AbortController();request=task;
   const current=()=>active&&epoch.current===generation&&!task.signal.aborted;
   timer=setTimeout(()=>{if(current())clear('error');},12000);
   try{
    const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
    const data=await requestProviderProfile({baseUrl,businessId,signal:task.signal});
    if(current())setSaved(data.state==='available'?{source,phase:'ready',data}:{source,phase:'not_found',data:null});
   }catch{if(current())setSaved({source,phase:'error',data:null});}
   finally{if(current())clearTimeout(timer);}
  };
  void load();
  const lifecycle=AppState.addEventListener('change',value=>{if(value==='active')void load();else clear('paused');});
  return()=>{active=false;epoch.current++;request?.abort();clearTimeout(timer);lifecycle.remove();};
 },[source,businessId,apiBaseUrl,testApiOrigin,revision]);
 const button=(label:string,onPress:()=>void)=><Pressable accessibilityRole="button" onPress={onPress} style={{minHeight:48,justifyContent:'center'}}><Text>{label}</Text></Pressable>;
 const data=state.data;
 return <View style={{gap:12}}>
  {button('Back to services',onClose)}
  {state.phase==='loading'&&<Text accessibilityLiveRegion="polite">Loading provider details…</Text>}
  {state.phase==='paused'&&<Text>Provider details will refresh when the app returns.</Text>}
  {state.phase==='not_found'&&<Text accessibilityRole="alert">This provider is not public or could not be found.</Text>}
  {state.phase==='error'&&<><Text accessibilityRole="alert">Provider details are temporarily unavailable.</Text>{button('Try again',()=>setRevision(r=>r+1))}</>}
  {data&&<>
   <Text accessibilityRole="header" style={{fontSize:22,fontWeight:'700'}}>{data.business.display_name}</Text>
   <Text>Verified provider · {data.profile.provider_type.replaceAll('_',' ')}</Text>
   {onFavourite&&button("♡ Favourite provider",onFavourite)}
   {!!data.profile.biography&&<Text>{data.profile.biography}</Text>}
   <Text accessibilityRole="header">Location</Text>
   {data.locations.length?data.locations.map((row,i)=><Text key={i}>{[row.address_line1,row.locality,row.city].filter(Boolean).join(', ')||'Location details not listed'}</Text>):<Text>Location details have not been published.</Text>}
   <Text accessibilityRole="header">Public contact details</Text>
   {!!data.profile.contact_phone&&<Text selectable>{data.profile.contact_phone}</Text>}
   {!!data.profile.contact_email&&<Text selectable>{data.profile.contact_email}</Text>}
   {!data.profile.contact_phone&&!data.profile.contact_email&&<Text>No public contact details listed.</Text>}
   <Text accessibilityRole="header">Services offered</Text>
   {!data.listings.length&&<Text>No public services are available for this provider yet.</Text>}
   {data.listings.map(item=><View key={item.id} style={{gap:5,borderWidth:1,borderColor:'#ddd',borderRadius:10,padding:12}}>
    <Text style={{fontWeight:'700'}}>{item.title}</Text><Text>{item.category}</Text>
    <Text>{item.amountMinor===null?'Price not listed':formatWorkspaceMoney(item.amountMinor,item.currencyCode,language)}</Text>
    {item.duration!==null&&<Text>{item.duration} minutes</Text>}
    {data.availability.filter(r=>r.service_listing_id===item.id).map((r,i)=><Text key={i}>{weekdays[r.weekday]} · {r.start_local_time.slice(0,5)}–{r.end_local_time.slice(0,5)} ({r.timezone})</Text>)}
    {!data.availability.some(r=>r.service_listing_id===item.id)&&<Text>Weekly hours not listed.</Text>}
    {item.appointmentRequired&&renderBooking&&button('Appointments and waiting list',()=>setChosen({source,id:item.id}))}
    {chosen?.source===source&&chosen.id===item.id&&renderBooking?.(item.id,()=>setChosen(null))}
   </View>)}
   {data.truncated&&<Text>Showing a limited set of published service details.</Text>}
   <Text>Weekly hours do not confirm appointment availability.</Text>{reviews?<NativePublicReviews kind="provider" targetId={businessId} apiBaseUrl={apiBaseUrl} testApiOrigin={testApiOrigin}/>:<Text>Ratings and reviews are not available yet.</Text>}
   {button('Refresh provider details',()=>setRevision(r=>r+1))}
  </>}
 </View>;
}
