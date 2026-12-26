import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {orderId} from './order-contract.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
export const favouritesEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeFavouritesEnabled=(origin,flag,revision)=>favouritesEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const kind=v=>{if(!['product','provider'].includes(v))throw Error('Invalid kind');return v;};
const time=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
export function favouriteQuery(input){
 const v=input instanceof URLSearchParams?Object.fromEntries(input):input;
 if(input instanceof URLSearchParams&&input.size!==Object.keys(v).length)throw Error('Duplicate query');
 if(!v||typeof v!=='object')throw Error();
 if(v.view==='target'&&exact(v,['view','kind','targetId']))return {view:'target',kind:kind(v.kind),targetId:orderId(v.targetId)};
 if(v.view==='list'&&['all','product','provider'].includes(v.kind)){
  if(exact(v,['view','kind']))return {view:'list',kind:v.kind};
  if(exact(v,['view','kind','beforeAt','beforeKind','beforeId'])&&time(v.beforeAt)&&(v.kind==='all'||v.kind===v.beforeKind))return {view:'list',kind:v.kind,beforeAt:v.beforeAt,beforeKind:kind(v.beforeKind),beforeId:orderId(v.beforeId)};
 }
 throw Error('Invalid favourites query');
}
export function favouriteCommand(v){
 if(!exact(v,['kind','targetId','saved'])||typeof v.saved!=='boolean')throw Error('Invalid favourite');
 return {kind:kind(v.kind),targetId:orderId(v.targetId),saved:v.saved};
}
export const favouriteQueryString=q=>new URLSearchParams(favouriteQuery(q)).toString();
export const favouriteTargetHref=(kind,targetId)=>'/favourites?'+favouriteQueryString({view:'target',kind,targetId});
export const favouriteHref=e=>e.available?(e.kind==='product'?'/products/'+encodeURIComponent(e.slug||e.targetId):'/providers/'+encodeURIComponent(e.targetId)):null;
export function normalizeFavouritePage(v,q,actor){
 q=favouriteQuery(q);
 if(v?.state!=='available'||v.actorId!==actor||v.view!==q.view)throw Error('Unconfirmed favourites');
 const project=e=>{
  if(!e||typeof e.saved!=='boolean'||typeof e.available!=='boolean'||(e.saved?!time(e.savedAt):e.savedAt!==null)||(!e.available&&(!e.saved||e.title!==null||e.slug!==null))||(e.available&&(typeof e.title!=='string'||!e.title.trim()||e.title.length>160))||(e.slug!==null&&(e.kind!=='product'||typeof e.slug!=='string'||e.slug.length>150||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(e.slug))))throw Error('Invalid entry');
  return {kind:kind(e.kind),targetId:orderId(e.targetId),title:e.title,slug:e.slug,saved:e.saved,available:e.available,savedAt:e.savedAt};
 };
 if(q.view==='target'){
  const e=project(v.entry);if(e.kind!==q.kind||e.targetId!==q.targetId)throw Error();
  return {state:'available',actorId:actor,view:'target',entry:e};
 }
 if(!Array.isArray(v.rows)||v.rows.length>25||typeof v.more!=='boolean'||v.more&&v.rows.length!==25)throw Error();
 const rows=v.rows.map(project);if(rows.some(e=>!e.saved||(q.kind!=='all'&&q.kind!==e.kind))||new Set(rows.map(e=>e.kind+e.targetId)).size!==rows.length)throw Error();
 return {state:'available',actorId:actor,view:'list',rows,more:v.more};
}
export function normalizeFavouriteReceipt(v,c,actor){
 c=favouriteCommand(c);if(v?.state!==(c.saved?'saved':'removed')||v.actorId!==actor||v.kind!==c.kind||v.targetId!==c.targetId||v.saved!==c.saved)throw Error('Unconfirmed favourite');
 return {state:v.state,actorId:actor,...c};
}
export function nextFavouriteQuery(page,q){
 if(page.view!=='list'||!page.more||!page.rows.length||q.view!=='list')return null;
 const last=page.rows.at(-1);return favouriteQuery({view:'list',kind:q.kind,beforeAt:last.savedAt,beforeKind:last.kind,beforeId:last.targetId});
}
export async function favouriteResponse(request,auth,enabled,invoke){
 const reply=(status,data=null)=>Response.json({apiVersion:1,data},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
 if(!enabled)return reply(404);
 if(auth.state!=='authenticated')return reply(auth.state==='unavailable'?503:401);
 const actor=auth.user.id;if(request.headers.get('x-vetit-expected-user')!==actor)return reply(401);
 let q,c;try{
  const params=new URL(request.url).searchParams;
  if(request.method==='GET')q=favouriteQuery(params);
  else if(request.method==='POST'){
   if(params.size)return reply(400);if(!isSameOriginMutation(request))return reply(403);
   if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return reply(415);
   const b=await readJsonBody(request,1024);if(!b.ok)return reply(b.status);c=favouriteCommand(b.value);
  }else return reply(405);
 }catch{return reply(400);}
 try{
  const {data,error}=await invoke(c||q,!!c);if(error)return reply(503);
  if(data?.state==='not_found')return reply(404);
  if(['not_available','quota'].includes(data?.state))return reply(409);
  if(data?.state==='restricted')return reply(403);
  if(data?.state==='invalid_request')return reply(400);
  return reply(200,c?normalizeFavouriteReceipt(data,c,actor):normalizeFavouritePage(data,q,actor));
 }catch{return reply(503);}
}
export function favouriteForm(body,actor){
 const p=new URLSearchParams(body),keys=['expectedActor','kind','targetId','saved'];
 if(p.size!==keys.length||!keys.every(k=>p.has(k))||p.get('expectedActor')!==actor||!['true','false'].includes(p.get('saved')))throw Error();
 return favouriteCommand({kind:p.get('kind'),targetId:p.get('targetId'),saved:p.get('saved')==='true'});
}
export function createFavouritesClient({session,apiBaseUrl,testApiOrigin,fetchImpl=fetch}){
 const request=async(value,write=false,signal)=>{
  const actor=session.snapshot()?.userId;if(!actor)throw Error('Sign in');
  const initial=await session.getSession();if(!initial||initial.userId!==actor||session.snapshot()?.userId!==actor)throw Error('Account changed');
  const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin),url=base+'/api/buyer/favourites'+(write?'':'?'+favouriteQueryString(value));
  const response=await fetchImpl(url,{method:write?'POST':'GET',headers:{Authorization:'Bearer '+initial.accessToken,'x-vetit-expected-user':actor,...(write?{'Content-Type':'application/json'}:{})},...(write?{body:JSON.stringify(favouriteCommand(value))}:{}),signal,credentials:'omit',cache:'no-store',redirect:'error'});
  if(!response.ok)throw Error('Favourites unavailable');
  const data=await response.json();const current=await session.getSession();
  if(signal?.aborted||!current||current.userId!==actor||session.snapshot()?.userId!==actor||data.apiVersion!==1)throw Error('Account changed');
  return write?normalizeFavouriteReceipt(data.data,value,actor):normalizeFavouritePage(data.data,value,actor);
 };
 return {read:(q,signal)=>request(q,false,signal),write:(c,signal)=>request(c,true,signal)};
}
