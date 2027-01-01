import {normalizeCatalogueSave,canonicalCatalogueProduct} from './catalogue-contract.js';
import {isSellerUuid,slugifySellerProduct} from './validation.js';
import {validCatalogueReceipt} from './catalogue-revision.js';
import {requestSellerCatalogue} from './catalogue-client.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';

export const CATALOGUE_CSV_HEADER='title,description,category,species,price_inr';
export const CATALOGUE_CSV_LIMIT=25;
export const CATALOGUE_CSV_SIZE=65536;
const key=s=>s.normalize('NFKC').trim().toLowerCase();
const id=v=>typeof v==='string'&&isSellerUuid(v);
const list=(value,max)=>{if(!Array.isArray(value)||value.length>max)throw Error('catalogue_unavailable');return value;};
const unique=rows=>{if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('catalogue_unavailable');return rows;};
const label=v=>typeof v==='string'&&v.trim().length>0&&v.length<=160;
const scoped=(data,businessId)=>{
 const businesses=unique(list(data?.businesses,100));
 if(businesses.some(b=>!id(b?.id)||!label(b.name)))throw Error('catalogue_unavailable');
 const business=businesses.find(b=>b.id===businessId);if(!business)throw Error('catalogue_unavailable');
 const animals=unique(list(data.animals,200));const categories=unique(list(data.categories,500));
 if(animals.some(a=>!id(a?.id)||!label(a.label))||categories.some(c=>!id(c?.id)||!label(c.label)||list(c.species,200).some(v=>!id(v))))throw Error('catalogue_unavailable');
 const products=unique(list(data.products,100));if(products.some(p=>!id(p?.id)||!businesses.some(b=>b.id===p.businessId)||typeof p.fields?.title!=='string'))throw Error('catalogue_unavailable');
 return {business,animals,categories,products};
};
function csvRecords(source){
 if(typeof source!=='string'||source.length>CATALOGUE_CSV_SIZE||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(source))throw Error('csv_format');
 const text=source.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\r/g,'\n');
 let records=[],row=[],field='',mode='start';
 function pushField(){row.push(field);if(row.length>5)throw Error('csv_format');field='';mode='start';}
 function pushRow(){pushField();if(row.some(v=>v.trim()!=='')){records.push(row);if(records.length>CATALOGUE_CSV_LIMIT+1)throw Error('csv_limit');}row=[];}
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(mode==='quoted'){
   if(ch==='"'){if(text[i+1]==='"'){field+='"';i++;}else mode='closed';}else field+=ch;
  }else if(ch===',')pushField();
  else if(ch==='\n')pushRow();
  else if(mode==='closed')throw Error('csv_format');
  else if(ch==='"'){if(mode!=='start')throw Error('csv_format');mode='quoted';}
  else{field+=ch;mode='plain';}
  if(field.length>5000)throw Error('csv_format');
 }
 if(mode==='quoted')throw Error('csv_format');
 if(field||row.length||mode==='closed')pushRow();
 if(records[0]?.length!==5||records[0].some((v,i)=>v!==CATALOGUE_CSV_HEADER.split(',')[i])||records.length<2)throw Error('csv_header');
 return records.slice(1);
}
const oneLabel=(items,value)=>{const hits=items.filter(x=>key(x.label)===key(value));return hits.length===1?hits[0]:null;};
function validated(fields,scope,businessId){
 const command={action:'save',businessId,listingId:null,fields};
 const normalized=normalizeCatalogueSave(command,scope.categories);
 if(normalized.product.speciesIds.some(v=>!scope.animals.some(a=>a.id===v)))throw Error('species');
 if(scope.products.some(p=>p.businessId===businessId&&slugifySellerProduct(p.fields.title)===normalized.product.slug))throw Error('duplicate');
 return {command,slug:normalized.product.slug,canonical:canonicalCatalogueProduct(command,scope.categories)};
}
/** CSV is local text, never formulas, URLs, commands or a spreadsheet engine.
 * Resolve actual active taxonomy; no category/species IDs or business IDs accepted from CSV. */
export function previewCatalogueCsv(source,data,businessId){
 const scope=scoped(data,businessId);
 const rows=csvRecords(source).map((cells,i)=>{
  const index=i+1,invalid=error=>({index,status:'invalid',error});
  if(cells.length!==5)return invalid('columns');
  const [title,description,categoryLabel,speciesLabel,price]=cells.map(s=>s.trim());
  const category=oneLabel(scope.categories,categoryLabel);if(!category)return invalid('category');
  const names=speciesLabel.split('|').map(s=>s.trim());
  if(names.length>8||names.some(n=>!n)||new Set(names.map(key)).size!==names.length)return invalid('species');
  const species=names.map(n=>oneLabel(scope.animals,n));
  if(species.some(a=>!a||category.species.length&&!category.species.includes(a.id)))return invalid('species');
  const fields={title,description,category_id:category.id,base_amount_minor:price,species_ids:species.map(a=>a.id),variant_sku:[],variant_name:[],variant_value:[],variant_amount_minor:[]};
  try{
   const {slug}=validated(fields,scope,businessId);
   return {index,status:'ready',title,description,category:category.label,species:species.map(a=>a.label),price,fields,slug};
  }catch(e){return invalid(e.message==='duplicate'?'duplicate':e.fieldIssue?.field==='base_amount_minor'?'price':'fields');}
 });
 const slugs=new Map();for(const r of rows)if(r.status==='ready')slugs.set(r.slug,(slugs.get(r.slug)??0)+1);
 return rows.map(r=>r.status==='ready'&&slugs.get(r.slug)>1?{index:r.index,status:'invalid',error:'duplicate'}:r);
}
/** A single confirmed draft at a time. Any post-dispatch ambiguity stops the
 * entire batch; no retry or inferred success from another seller session. */
export function createCatalogueImport({session,apiBaseUrl,testApiOrigin,businessId,render,request=requestSellerCatalogue,timeoutMs=10000}){
 const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin),owner=session.snapshot()?.userId;
 if(!id(owner)||!id(businessId)||!Number.isFinite(timeoutMs)||timeoutMs<1||timeoutMs>20000)throw Error('catalogue_unavailable');
 let data=null,rows=[],phase='loading',error=null,active=null,epoch=0,disposed=false;
 const emit=()=>{if(!disposed)render({phase,error,rows:JSON.parse(JSON.stringify(rows)),businessName:data?.business?.name??'',categories:data?.categories?.map(c=>c.label)??[],animals:data?.animals?.map(a=>a.label)??[]});};
 const clear=()=>{epoch++;active?.abort();active=null;data=null;rows=[];phase='closed';error=null;emit();};
 const unsub=session.subscribe(identity=>{if(identity?.userId!==owner)clear();});
 async function withOperation(kind,work,onError){
  if(disposed||active||session.snapshot()?.userId!==owner)return;
  let timer;const generation=++epoch,controller=new AbortController();active=controller;phase=kind;error=null;emit();
  const current=()=>!disposed&&generation===epoch&&!controller.signal.aborted&&session.snapshot()?.userId===owner;
  const check=()=>{if(!current())throw Error('account_changed');};
  const identity=async()=>{check();const auth=await session.getSession();check();if(auth.userId!==owner){clear();throw Error('account_changed');}if(typeof auth.accessToken!=='string'||!auth.accessToken)throw Error('account_changed');return auth;};
  const read=async()=>{const auth=await identity();const result=await request({baseUrl,accessToken:auth.accessToken,signal:controller.signal});await identity();return {raw:result,scope:scoped(result,businessId)};};
  try{
   await Promise.race([work({check,identity,read,signal:controller.signal}),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},timeoutMs);})]);
  }catch(e){if(!disposed&&generation===epoch&&session.snapshot()?.userId===owner)onError(e);}
  finally{clearTimeout(timer);if(!disposed&&generation===epoch){active=null;controller.abort();if(session.snapshot()?.userId!==owner)clear();else emit();}}
 }
 function load(){if(!['loading','closed','unavailable'].includes(phase))return Promise.resolve();
  return withOperation('loading',async({read,check})=>{const {scope,raw}=await read();check();data={...scope,raw};phase='ready';},()=>{data=null;rows=[];phase='unavailable';error='catalogue_unavailable';});
 }
 function preview(source){
  if(disposed||session.snapshot()?.userId!==owner||phase!=='ready'||active||!data||rows.some(r=>r.status==='saved'))return false;
  try{rows=previewCatalogueCsv(source,data.raw,businessId);error=null;emit();return true;}catch(e){rows=[];error=['csv_format','csv_limit','csv_header'].includes(e.message)?e.message:'catalogue_unavailable';emit();return false;}
 }
 async function save(index){
  if(disposed||phase!=='ready'||active)return;
  const row=rows.find(r=>r.index===index&&r.status==='ready');if(!row)return;
  let dispatched=false;
  await withOperation('saving',async({read,identity,signal,check})=>{
   const fresh=await read();check();if(fresh.scope.products.length>=100)throw Error('catalogue_limit');
   const {command,canonical}=validated(row.fields,fresh.scope,businessId);
   // Never silently remap or save a row whose reviewed taxonomy labels changed.
   if(fresh.scope.categories.find(c=>c.id===row.fields.category_id)?.label!==row.category||
     row.fields.species_ids.some((v,i)=>fresh.scope.animals.find(a=>a.id===v)?.label!==row.species[i]))throw Error('catalogue_changed');
   const before=new Set(fresh.scope.products.map(p=>p.id));
   const auth=await identity();check();dispatched=true;
   const ack=await request({baseUrl,accessToken:auth.accessToken,signal,command});check();
   if(!validCatalogueReceipt({apiVersion:2,...ack},null,null)||before.has(ack.listingId))throw Error('unconfirmed');
   const after=await read();check();const saved=after.scope.products.find(p=>p.id===ack.listingId);
   if(!saved||saved.businessId!==businessId||saved.status!=='draft'||saved.revision!==ack.revision||
     canonicalCatalogueProduct({businessId,fields:saved.fields},after.scope.categories)!==canonical)throw Error('unconfirmed');
   rows=rows.map(r=>r.index===index?{...r,status:'saved',listingId:saved.id}:r);
   data={...after.scope,raw:after.raw};phase='ready';
  },e=>{phase='blocked';error=dispatched?'unconfirmed':e.message==='duplicate'?'duplicate':e.message==='catalogue_limit'?'catalogue_limit':'catalogue_changed';
   rows=rows.map(r=>r.index===index?{...r,status:dispatched?'uncertain':'invalid',error}:r);
  });
 }
 function clearPreview(){if(!disposed&&phase==='ready'&&!active&&!rows.some(r=>r.status==='saved')){rows=[];error=null;emit();}}
 return {load,preview,clearPreview,save,clear,dispose(){disposed=true;clear();unsub();}};
}
