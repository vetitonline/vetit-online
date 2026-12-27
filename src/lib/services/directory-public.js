import {directoryCategories,directoryStates} from './directory-candidates.js';
export {directoryCategories,directoryStates};
export const directoryCategoryLabels=Object.freeze({'veterinary-clinic':'Veterinary clinic','animal-hospital':'Animal hospital',grooming:'Grooming',daycare:'Daycare',boarding:'Boarding','dog-walking':'Dog walking','pet-training':'Pet training','livestock-veterinary':'Livestock veterinary care'});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plain=(v,max)=>typeof v==='string'&&v.length<=max&&v.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fields=['state','city','category','after','limit'];
const invalid=()=>{throw Error('Invalid contact-directory search or response.');};
const fold=v=>v.normalize('NFC').trim().toLowerCase();
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
function website(v){
 if(v===null)return true;
 if(!plain(v,2048)||/\s/.test(v))return false;
 try{
  const u=new URL(v),host=u.hostname.toLowerCase().replace(/\.$/,'');
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&host.includes('.')&&!/^\d+(?:\.\d+){3}$/.test(host)&&!/(^|\.)(localhost|local|internal|onion)$/.test(host);
 }catch{return false;}
}
export function normalizeDirectoryContactQuery(input){
 let raw;
 if(input instanceof URLSearchParams){
  const seen=new Set();
  for(const [key] of input){if(!fields.includes(key)||seen.has(key))invalid();seen.add(key);}
  raw=Object.fromEntries(input);
 }else if(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(k=>fields.includes(k)))raw=input;
 else invalid();
 if(!plain(raw.state,100)||!plain(raw.city,100))invalid();
 const state=directoryStates.find(s=>fold(s)===fold(raw.state));
 const city=raw.city.normalize('NFC').trim().replace(/\s+/gu,' ');
 const category=raw.category==null||raw.category===''?null:raw.category;
 const after=raw.after==null||raw.after===''?null:raw.after;
 const limit=raw.limit==null?12:typeof raw.limit==='string'&&/^[1-9][0-9]?$/.test(raw.limit)?Number(raw.limit):raw.limit;
 if(!state||category!==null&&!directoryCategories.includes(category)||after!==null&&!uuid(after)||!Number.isInteger(limit)||limit<1||limit>20)invalid();
 return {state,city,category,after,limit};
}
export function directoryContactQueryString(input){
 const q=normalizeDirectoryContactQuery(input),params=new URLSearchParams({state:q.state,city:q.city,limit:String(q.limit)});
 if(q.category)params.set('category',q.category);if(q.after)params.set('after',q.after);
 return '?'+params.toString();
}
const keys=['directoryId','name','category','city','state','countryCode','businessPhone','website','checkedOn','kind','providerVerified','bookingEnabled'];
/** Accept only the distinct contact-only contract; never coerce a service listing. */
export function projectDirectoryContactPage(value,input){
 const q=normalizeDirectoryContactQuery(input);
 if(!exact(value,['state','items','hasMore'])||value.state!=='available'||!Array.isArray(value.items)||value.items.length>q.limit||typeof value.hasMore!=='boolean'||value.hasMore&&value.items.length!==q.limit)invalid();
 let previous=q.after;
 const items=value.items.map(row=>{
  if(!exact(row,keys)||!uuid(row.directoryId)||(previous!==null&&row.directoryId<=previous)||!plain(row.name,160)||!directoryCategories.includes(row.category)||
    q.category!==null&&row.category!==q.category||!plain(row.city,100)||fold(row.city)!==fold(q.city)||row.state!==q.state||row.countryCode!=='IN'||
    !(row.businessPhone===null||typeof row.businessPhone==='string'&&/^\+91[1-9][0-9]{9}$/.test(row.businessPhone))||!website(row.website)||
    row.businessPhone===null&&row.website===null||!date(row.checkedOn)||row.kind!=='contact-only'||row.providerVerified!==false||row.bookingEnabled!==false)invalid();
  previous=row.directoryId;
  return Object.fromEntries(keys.map(k=>[k,row[k]]));
 });
 return {state:'available',items,hasMore:value.hasMore};
}
