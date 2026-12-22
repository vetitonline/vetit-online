import {normalizeAssistantRequest} from './catalogue-assistant.js';
import {GLOBAL_LANGUAGE_CODES} from '../i18n/global-locales.js';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const blank=phase=>({phase,destination:null});
export const assistantLanguages=GLOBAL_LANGUAGE_CODES.map(code=>{
 let label=code;try{label=new Intl.DisplayNames(['en'],{type:'language'}).of(code)||code;}catch{}
 return {code,label};
});
export function assistantPreviewLines(destination,taxonomy){
 const f=destination.filters;
 const animal=taxonomy.animals.find(row=>row.slug===f.animal)?.label;
 const category=taxonomy.categories.find(row=>row.slug===f.category)?.label;
 const sort={newest:'Newest','price-asc':'Price: low to high','price-desc':'Price: high to low',name:'Name'}[f.sort]??'Newest';
 return [f.query&&'Search: '+f.query,animal&&'Animal: '+animal,category&&'Category: '+category,
 f.minPriceRupees!=null&&'Minimum: ₹'+f.minPriceRupees,f.maxPriceRupees!=null&&'Maximum: ₹'+f.maxPriceRupees,'Sort: '+sort].filter(Boolean);
}
/** Ephemeral consented preview; never changes filters until explicit confirmation. */
export function createAssistantPreview({getIdentity,read,render,onApply,timeoutMs=10000}){
 let state=blank('idle'),principal=null,active=null,generation=0,disposed=false;
 const emit=value=>{state=value;if(!disposed)render(value);};
 const clear=()=>{generation++;active?.abort();active=null;principal=null;emit(blank('idle'));};
 async function work(task){
  if(disposed||active)return;
  const version=++generation,controller=new AbortController();active=controller;
  const current=()=>!disposed&&version===generation&&!controller.signal.aborted;
  const identity=async()=>{if(!current())throw Error('Cancelled');const i=await getIdentity(controller.signal);if(!current()||typeof i?.userId!=='string'||!UUID.test(i.userId))throw Object.assign(Error('Session unavailable'),{status:401});return i;};
  let timer;
  try{
   await Promise.race([task({identity,current,signal:controller.signal}),new Promise((_,reject)=>{
    timer=setTimeout(()=>{controller.abort();reject(Error('Timeout'));},timeoutMs);
    controller.signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
   })]);
  }catch(e){if(!disposed&&version===generation){principal=null;emit(blank(e?.status===401?'signin':'unavailable'));}}
  finally{clearTimeout(timer);if(active===controller)active=null;}
 }
 return {
  submit(input){
   if(disposed||active)return Promise.resolve();
   try{normalizeAssistantRequest(input);}catch{principal=null;emit(blank('invalid'));return Promise.resolve();}
   principal=null;emit(blank('loading'));
   return work(async({identity,current,signal})=>{
    const before=await identity();const result=await read(input,{identity:before,signal});
    const after=await identity();if(!current()||after.userId!==before.userId)throw Object.assign(Error('Session changed'),{status:401});
    if(result.state==='suggested'&&result.destination){principal=before.userId;emit({phase:'preview',destination:result.destination});}
    else emit(blank(['signin','unsupported','unavailable'].includes(result.state)?result.state:'unavailable'));
   });
  },
  apply(){
   if(disposed||active||state.phase!=='preview'||!principal)return Promise.resolve();
   const destination=state.destination,owner=principal;emit(blank('loading'));
   return work(async({identity,current})=>{
    const latest=await identity();if(!current()||latest.userId!==owner)throw Object.assign(Error('Session changed'),{status:401});
    principal=null;emit(blank('idle'));onApply(destination);
   });
  },clear,dispose(){disposed=true;clear();}
 };
}
export const assistantMessages={
 idle:'Describe the product you want. Ordinary search remains available.',
 loading:'Checking…',invalid:'Enter a short product search, a supported language code and consent.',
 preview:'Review these suggested filters before applying them.',
 signin:'Sign in to use AI search.',unsupported:'This request is outside product search. Use ordinary search or browse services.',
 unavailable:'AI search is unavailable. You can still use ordinary search.'
};
