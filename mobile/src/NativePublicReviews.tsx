import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {requestPublicReviews,nextReviewQuery,type PublicReviewPage,type PublicReviewQuery,type ReviewKind} from '../../src/lib/buyer/verified-reviews.js';
export function NativePublicReviews({kind,targetId,apiBaseUrl,testApiOrigin}:{kind:ReviewKind;targetId:string;apiBaseUrl:string;testApiOrigin:string}){
 const source=kind+':'+targetId+':'+apiBaseUrl;
 const [query,setQuery]=useState<PublicReviewQuery|null>(null),[saved,setSaved]=useState<{source:string;page:PublicReviewPage|null;phase:string}>({source,page:null,phase:'closed'}),[retry,setRetry]=useState(0);
 const generation=useRef(0);
 useEffect(()=>{
  let active=true,controller:AbortController|null=null,timer:ReturnType<typeof setTimeout>|undefined;
  const clear=(phase:string)=>{generation.current++;controller?.abort();clearTimeout(timer);if(active)setSaved({source,page:null,phase});};
  const load=async()=>{
   if(!query||query.kind!==kind||query.targetId!==targetId){clear('closed');return;}
   clear('loading');const id=generation.current,task=new AbortController();controller=task;
   const current=()=>active&&id===generation.current&&!task.signal.aborted;
   timer=setTimeout(()=>{if(current())clear('error');},12000);
   try{const page=await requestPublicReviews({apiBaseUrl,testApiOrigin,query,signal:task.signal});if(current())setSaved({source,page,phase:'ready'});}
   catch{if(current())setSaved({source,page:null,phase:'error'});}
   finally{if(current())clearTimeout(timer);}
  };
  void load();const lifecycle=AppState.addEventListener('change',state=>{if(state==='active')void load();else clear('paused');});
  return()=>{active=false;generation.current++;controller?.abort();clearTimeout(timer);lifecycle.remove();};
 },[source,kind,targetId,apiBaseUrl,testApiOrigin,query,retry]);
 const button=(label:string,onPress:()=>void)=><Pressable accessibilityRole="button" onPress={onPress} style={{minHeight:48,justifyContent:'center'}}><Text style={{color:'#5034a0',fontWeight:'600'}}>{label}</Text></Pressable>;
 const state=saved.source===source?saved:{source,page:null,phase:'closed'};
 const page=state.page,next=page&&query?nextReviewQuery(page,query):null;
 return <View style={{gap:6}}>
  {button(query?'Close verified reviews':'Read verified reviews',()=>setQuery(q=>q?null:{kind,targetId}))}
  {query&&state.phase==='loading'&&<Text accessibilityLiveRegion="polite">Loading reviews…</Text>}
  {query&&state.phase==='error'&&<><Text>Reviews unavailable.</Text>{button('Retry reviews',()=>setRetry(r=>r+1))}</>}
  {query&&page&&<>
   <Text accessibilityRole="header">{page.count?page.average?.toFixed(1)+' out of 5 · '+page.count+' approved reviews':'No approved reviews yet.'}</Text>
   <Text>Individual experiences, not professional veterinary advice.</Text>
   {page.rows.map(r=><View key={r.id} style={{borderWidth:1,borderColor:'#e0dce7',borderRadius:8,padding:10,gap:4}}><Text style={{fontWeight:'700'}}>{r.rating} out of 5 · {kind==='product'?'Verified purchase':'Verified appointment'}</Text>{!!r.comment&&<Text>{r.comment}</Text>}<Text selectable>Reference {r.id}</Text></View>)}
   {next&&button('Older reviews',()=>setQuery(next))}
   <Text>To report a review, include its reference in an Account support request.</Text>
  </>}
 </View>;
}
