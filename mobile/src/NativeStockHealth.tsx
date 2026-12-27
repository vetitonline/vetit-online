import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,Text,TextInput,View} from 'react-native';
import {createStockHealthClient,stockHealthCopy,stockSkuFilter,stockThresholdInput,stockThresholdCommand,type StockHealthQuery,type StockHealthPage,type StockHealthRow} from '../../src/lib/seller/stock-health.js';
import {NativeBulkStock} from './NativeBulkStock';
import {requestNativeBulkStock,bulkStockCopy,type BulkStockCommand} from '../../src/lib/seller/bulk-stock.js';
import type {NativeModerationSession} from './moderation-session.js';
const start:StockHealthQuery={view:'attention',after:null};
export function NativeStockHealth({session,apiBaseUrl,testApiOrigin,language='en',refreshToken=0}:{session:NativeModerationSession;apiBaseUrl:string;testApiOrigin:string;language?:string;refreshToken?:number}){
 const c=stockHealthCopy(language),owner=session.snapshot()?.userId;
 const [savedQuery,setSavedQuery]=useState({owner,session,query:start}),[savedSku,setSavedSku]=useState({owner,session,value:''});
 const query=savedQuery.owner===owner&&savedQuery.session===session?savedQuery.query:start;
 const skuDraft=savedSku.owner===owner&&savedSku.session===session?savedSku.value:'';
 const setQuery=(value:StockHealthQuery)=>setSavedQuery({owner,session,query:value});
 const setSkuDraft=(value:string)=>setSavedSku({owner,session,value});
 const [page,setPage]=useState<StockHealthPage|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[edit,setEdit]=useState<{id:string;value:string}|null>(null);
 const task=useRef<AbortController|null>(null),generation=useRef(0),pageQuery=useRef<StockHealthQuery|null>(null);
 const clear=()=>{generation.current++;task.current?.abort();task.current=null;pageQuery.current=null;setPage(null);setBusy(false);setNotice('');setEdit(null);};
 const run=async(q:StockHealthQuery,row?:StockHealthRow,value?:string,batch?:BulkStockCommand)=>{
  if(task.current||!owner||session.snapshot()?.userId!==owner)return;
  let command;try{if(row&&value!==undefined)command=stockThresholdCommand({stockId:row.id,expectedThreshold:row.threshold,expectedUpdatedAt:row.updatedAt,threshold:stockThresholdInput(value),confirmed:true});}catch{setNotice(c.invalid);return;}
  const controller=new AbortController();task.current=controller;const g=++generation.current,current=()=>generation.current===g&&session.snapshot()?.userId===owner;
  const timer=setTimeout(()=>controller.abort(),12000);setBusy(true);pageQuery.current=null;setPage(null);setEdit(null);setNotice('');
  try{
   const client=createStockHealthClient({session,apiBaseUrl,testApiOrigin});
   if(command)await client.write(command,controller.signal);
   if(batch)await requestNativeBulkStock(batch,{session,apiBaseUrl,testApiOrigin,signal:controller.signal});
   if(!current()||controller.signal.aborted)throw Error();
   const data=await client.read(q,controller.signal);
   if(current()&&!controller.signal.aborted){pageQuery.current=q;setPage(data);if(command)setNotice(c.saved);if(batch)setNotice(bulkStockCopy(language).confirmed);}
  }catch{if(current())setNotice(c.error);}
  finally{clearTimeout(timer);if(generation.current===g){task.current=null;setBusy(false);}}
 };
 useEffect(()=>{clear();void run(query);const unsubscribe=session.subscribe(identity=>{if(identity?.userId!==owner){clear();setSavedQuery({owner:identity?.userId,session,query:start});setSavedSku({owner:identity?.userId,session,value:''});}});
  const lifecycle=AppState.addEventListener('change',state=>{clear();if(state==='active')void run(query);});
  return()=>{generation.current++;task.current?.abort();task.current=null;unsubscribe();lifecycle.remove();};
 },[session,owner,apiBaseUrl,testApiOrigin,query,refreshToken]);
 const visible=page?.actorId===owner&&session.snapshot()?.userId===owner&&pageQuery.current===query&&page?.view===query.view&&page?.skuFilter===query.sku?page:null;
 const button=(label:string,onPress:()=>void,disabled=busy)=><Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} style={{minHeight:48,justifyContent:'center',paddingHorizontal:8}} onPress={onPress}><Text style={{fontWeight:'600',color:'#5034a0'}}>{label}</Text></Pressable>;
 return <View style={{gap:10}}><Text accessibilityRole="header" style={{fontSize:20,fontWeight:'700'}}>{c.heading}</Text><Text>{c.intro}</Text>
  <View style={{flexDirection:'row',flexWrap:'wrap'}}>{button(c.attention,()=>setQuery({...query,view:'attention',after:null}))}{button(c.all,()=>setQuery({...query,view:'all',after:null}))}</View>
  {busy&&<Text accessibilityLiveRegion="polite">{c.loading}</Text>}{!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
  {owner&&(visible?.state==='available'||query.sku!==undefined)&&<View style={{gap:5}}><Text>{c.skuSearch}</Text><TextInput accessibilityLabel={c.skuSearch} value={skuDraft} onChangeText={setSkuDraft} maxLength={128} autoCapitalize="none" autoCorrect={false} style={{borderWidth:1,borderColor:'#908a9a',borderRadius:8,padding:10}}/>{button(c.search,()=>{try{const sku=stockSkuFilter(skuDraft);setQuery({view:query.view,after:null,...(sku===null?{}:{sku})});}catch{setNotice(c.invalidSku);}})}{query.sku!==undefined&&button(c.clearSearch,()=>{setSkuDraft('');setQuery({view:query.view,after:null});})}</View>}
  {visible?.state==='restricted'&&<Text>{c.restricted}</Text>}{visible?.state==='available'&&!visible.rows.length&&<Text>{c.empty}</Text>}
  {owner&&visible?.state==='available'&&visible.batchEnabled&&visible.rows.length>0&&<NativeBulkStock rows={visible.rows} actorId={owner} language={language} onConfirm={batch=>{if(page===visible&&pageQuery.current===query&&session.snapshot()?.userId===owner)void run(query,undefined,undefined,batch);}}/>}
  {visible?.rows.map(row=><View key={row.id} style={{borderWidth:1,borderColor:'#e0dce7',borderRadius:10,padding:10,gap:4}}>
   <Text style={{fontWeight:'700'}}>{row.title} · {row.sku}</Text><Text>{row.businessName} · {row.location??c.defaultLocation}</Text>
   <Text style={{fontWeight:'600'}}>{c[row.status]}</Text><Text>{c.onHand}: {row.onHand} · {c.reserved}: {row.reserved} · {c.unreserved}: {row.unreserved}</Text><Text>{c.threshold}: {row.threshold??'—'}</Text>
   {edit?.id===row.id?<><TextInput accessibilityLabel={c.threshold} keyboardType="number-pad" value={edit.value} onChangeText={value=>setEdit({id:row.id,value})} maxLength={10} style={{borderWidth:1,borderColor:'#908a9a',borderRadius:8,padding:10}} />
    {button(c.save,()=>{if(page===visible&&pageQuery.current===query&&session.snapshot()?.userId===owner)void run(query,row,edit.value);},busy||stockThresholdInput(edit.value)===undefined||stockThresholdInput(edit.value)===row.threshold)}{button(c.cancel,()=>setEdit(null))}
   </>:button(c.edit,()=>setEdit({id:row.id,value:row.threshold===null?'':String(row.threshold)}))}
  </View>)}
  {visible?.nextAfter&&button(c.next,()=>setQuery({...query,after:visible.nextAfter}))}
  {button(c.refresh,()=>{if(query.after)setQuery({...query,after:null});else void run(query);})}
 </View>;
}
