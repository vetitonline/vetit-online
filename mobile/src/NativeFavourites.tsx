import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,View} from 'react-native';
import {createFavouritesClient,nextFavouriteQuery,type FavouriteTarget,type FavouriteCommand,type FavouritePage,type FavouriteQuery} from '../../src/lib/buyer/favourites.js';
import type {NativeModerationSession} from './moderation-session.js';
const all:FavouriteQuery={view:'list',kind:'all'};
export function NativeFavourites({session,apiBaseUrl,testApiOrigin,language,initialTarget,onOpenTarget}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language:'en'|'hi';initialTarget?:FavouriteTarget;onOpenTarget?:(target:FavouriteTarget)=>void}){
 const owner=session.snapshot()?.userId;
 const [query,setQuery]=useState<FavouriteQuery>(initialTarget?{view:'target',...initialTarget}:all);
 const [page,setPage]=useState<FavouritePage|null>(null);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const task=useRef<AbortController|null>(null);
 const generation=useRef(0);
 const hi=language==='hi';
 const client=()=>createFavouritesClient({session,apiBaseUrl,testApiOrigin});
 const clear=()=>{generation.current++;task.current?.abort();task.current=null;setPage(null);setBusy(false);setNotice('');};
 const run=async(q:FavouriteQuery,command?:FavouriteCommand)=>{
  if(task.current||!owner||session.snapshot()?.userId!==owner)return;
  const controller=new AbortController();task.current=controller;const id=++generation.current;
  const current=()=>generation.current===id&&session.snapshot()?.userId===owner;
  const timeout=setTimeout(()=>controller.abort(),12000);
  setBusy(true);setPage(null);setNotice('');
  try{
   if(command){await client().write(command,controller.signal);if(current()&&q.view==='target'&&!command.saved&&!controller.signal.aborted){setQuery(all);return;}}
   if(!current()||controller.signal.aborted)throw Error();
   const next=await client().read(q,controller.signal);
   if(current()&&!controller.signal.aborted){setPage(next);if(command)setNotice(command.saved?'Saved to favourites.':'Removed from favourites.');}
  }catch{if(current())setNotice(hi?'पसंदीदा की पुष्टि नहीं हुई। रीफ़्रेश करें।':'Favourites could not be confirmed. Refresh before trying again.');}
  finally{clearTimeout(timeout);if(generation.current===id){task.current=null;setBusy(false);}}
 };
 useEffect(()=>{
  clear();void run(query);
  const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==owner)clear();});
  const lifecycle=AppState.addEventListener('change',state=>{clear();if(state==='active')void run(query);});
  return()=>{generation.current++;task.current?.abort();task.current=null;unsubscribe();lifecycle.remove();};
 },[session,owner,apiBaseUrl,testApiOrigin,query]);
 const button=(label:string,onPress:()=>void,disabled=busy)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={{minHeight:48,justifyContent:'center',paddingHorizontal:8}}><Text style={{fontWeight:'600',color:'#5034a0'}}>{label}</Text></Pressable>;
 const visible=page?.actorId===owner&&session.snapshot()?.userId===owner?page:null;
 const rows=visible?.view==='target'?[visible.entry]:visible?.rows??[];
 const next=visible?nextFavouriteQuery(visible,query):null;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{fontSize:22,fontWeight:'700'}}>{hi?'पसंदीदा':'Favourites'}</Text>
  <Text>{hi?'बाद के लिए उत्पाद और सत्यापित सेवा प्रदाता सहेजें।':'Save products and verified providers for later. This does not reserve stock, prices or appointments. Up to 100 saved items.'}</Text>
  {query.view==='target'?button('Back to favourites',()=>setQuery(all)):<View style={{flexDirection:'row',flexWrap:'wrap'}}>{button('All',()=>setQuery({view:'list',kind:'all'}))}{button('Products',()=>setQuery({view:'list',kind:'product'}))}{button('Providers',()=>setQuery({view:'list',kind:'provider'}))}</View>}
  {busy&&<Text accessibilityLiveRegion="polite">Loading favourites…</Text>}
  {!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
  {visible&&rows.length===0&&<Text>No saved items yet.</Text>}
  {rows.map(entry=><View key={entry.kind+entry.targetId} style={{borderWidth:1,borderColor:'#e0dce7',borderRadius:12,padding:12,gap:4}}>
   <Text style={{fontWeight:'700'}}>{entry.available?entry.title:entry.kind==='product'?'Saved product no longer available':'Saved provider no longer available'}</Text>
   <Text>{entry.kind==='product'?'Product':'Provider'}</Text>
   {entry.available&&onOpenTarget&&button('Open '+entry.kind,()=>onOpenTarget({kind:entry.kind,targetId:entry.targetId}))}
   {(entry.saved||entry.available)&&button(entry.saved?'Remove from favourites':'Save to favourites',()=>void run(query,{kind:entry.kind,targetId:entry.targetId,saved:!entry.saved}))}
  </View>)}
  {next&&button('Next page',()=>setQuery(next))}
  {button('Refresh favourites',()=>void run(query))}
 </View>;
}
