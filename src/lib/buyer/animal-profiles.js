import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {orderId} from './order-contract.js';
import {safeCommunityText} from '../community/community.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
export const ANIMAL_LIMIT=50;
export const animalProfilesEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeAnimalProfilesEnabled=(origin,flag,revision)=>animalProfilesEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
export const animalCopy='Keep private profiles for your pets or livestock. Use an individual or a group profile. Do not enter personal contact information, tag or microchip numbers, veterinary records or other medical details. These profiles are not shared with sellers or providers.';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const timestamp=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
const label=v=>typeof v==='string'&&v.trim().length>0&&[...v].length<=100;
export const indiaCurrentMonth=()=>new Date(Date.now()+19800000).toISOString().slice(0,7);
export function animalProfileFields(v){
 if(!exact(v,['name','speciesId','profileKind','animalCount','sex','breed','birthMonth'])||
 !safeCommunityText(v.name,1,80)||!(v.breed===null||safeCommunityText(v.breed,1,80))||
 !['individual','group'].includes(v.profileKind)||!['male','female','unknown','mixed'].includes(v.sex))throw Error('Invalid animal profile');
 if(v.profileKind==='individual'){
  if(v.animalCount!==1||v.sex==='mixed'||(v.birthMonth!==null&&(typeof v.birthMonth!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(v.birthMonth)||v.birthMonth<'1900-01'||v.birthMonth>indiaCurrentMonth())))throw Error('Invalid individual profile');
 }else if(!integer(v.animalCount,2,100000)||v.birthMonth!==null)throw Error('Invalid group profile');
 return {name:v.name,speciesId:orderId(v.speciesId),profileKind:v.profileKind,animalCount:v.animalCount,sex:v.sex,breed:v.breed,birthMonth:v.birthMonth};
}
export function animalProfileCommand(v){
 if(v?.action==='create'&&exact(v,['action','requestId','fields']))return {action:'create',requestId:orderId(v.requestId),fields:animalProfileFields(v.fields)};
 if(v?.action==='update'&&exact(v,['action','profileId','revision','fields'])&&integer(v.revision,1,2147483645))return {action:'update',profileId:orderId(v.profileId),revision:v.revision,fields:animalProfileFields(v.fields)};
 if(v?.action==='delete'&&exact(v,['action','profileId','revision','confirmed'])&&integer(v.revision,1,2147483645)&&v.confirmed===true)return {action:'delete',profileId:orderId(v.profileId),revision:v.revision,confirmed:true};
 throw Error('Invalid animal profile command');
}
const projectFields=v=>animalProfileFields({name:v.name,speciesId:v.speciesId,profileKind:v.profileKind,animalCount:v.animalCount,sex:v.sex,breed:v.breed,birthMonth:v.birthMonth});
export function normalizeAnimalProfile(v){
 if(!v||!integer(v.revision,1,2147483646)||!timestamp(v.createdAt)||!timestamp(v.updatedAt)||Date.parse(v.updatedAt)<Date.parse(v.createdAt)||(v.speciesLabel!==null&&!label(v.speciesLabel)))throw Error('Invalid animal profile');
 return {id:orderId(v.id),...projectFields(v),speciesLabel:v.speciesLabel,revision:v.revision,createdAt:v.createdAt,updatedAt:v.updatedAt};
}
export function normalizeAnimalProfiles(v,actor){
 if(v?.state!=='available'||v.actorId!==actor||v.limit!==ANIMAL_LIMIT||!Array.isArray(v.profiles)||v.profiles.length>ANIMAL_LIMIT||!Array.isArray(v.species)||v.species.length>500)throw Error('Animal profiles unavailable');
 const species=v.species.map(s=>{
  if(!s||!label(s.label)||typeof s.slug!=='string'||!s.slug.length||s.slug.length>200||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s.slug))throw Error('Invalid animal taxonomy');
  return {id:orderId(s.id),label:s.label,slug:s.slug};
 });
 if(new Set(species.map(x=>x.id)).size!==species.length||new Set(species.map(x=>x.slug)).size!==species.length)throw Error('Duplicate taxonomy');
 const profiles=v.profiles.map(normalizeAnimalProfile);
 if(new Set(profiles.map(x=>x.id)).size!==profiles.length||profiles.some(p=>(species.find(s=>s.id===p.speciesId)?.label??null)!==p.speciesLabel))throw Error('Invalid profile scope');
 return {state:'available',actorId:actor,limit:ANIMAL_LIMIT,species,profiles};
}
export function normalizeAnimalReceipt(v,c,actor){
 c=animalProfileCommand(c);
 if(v?.actorId!==actor||v.state!==(c.action==='delete'?'deleted':'saved'))throw Error('Unconfirmed animal profile');
 const id=orderId(v.profileId);
 if(c.action!=='create'&&(id!==c.profileId||v.revision!==c.revision+1))throw Error();
 if(c.action==='delete')return {state:'deleted',actorId:actor,profileId:id,revision:v.revision};
 const p=normalizeAnimalProfile(v.profile);
 if(p.id!==id||p.revision!==v.revision||JSON.stringify(projectFields(p))!==JSON.stringify(c.fields))throw Error();
 if(c.action==='create'&&(v.requestId!==c.requestId||v.revision!==1)||c.action==='update'&&v.requestId!==null)throw Error();
 return {state:'saved',actorId:actor,profileId:id,revision:v.revision,requestId:c.action==='create'?c.requestId:null,profile:p};
}
export const animalErrorStatus=state=>({restricted:403,not_found:404,invalid_request:400,conflict:409,not_available:409,quota:429}[state]??503);
export async function animalProfilesResponse(request,auth,enabled,invoke){
 const reply=(status,data=null)=>Response.json({apiVersion:1,data},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
 if(!enabled)return reply(404);
 if(auth.state!=='authenticated')return reply(auth.state==='unavailable'?503:401);
 const actor=auth.user.id;if(request.headers.get('x-vetit-expected-user')!==actor)return reply(401);
 if(new URL(request.url).searchParams.size)return reply(400);
 let c;
 try{
  if(request.method==='POST'){
   if(!isSameOriginMutation(request))return reply(403);
   if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return reply(415);
   const b=await readJsonBody(request,4096);if(!b.ok)return reply(b.status);c=animalProfileCommand(b.value);
  }else if(request.method!=='GET')return reply(405);
 }catch{return reply(400);}
 try{
  const {data,error}=await invoke(c??null);if(error)return reply(503);
  if(c?!['saved','deleted'].includes(data?.state):data?.state!=='available')return reply(animalErrorStatus(data?.state));
  return reply(200,c?normalizeAnimalReceipt(data,c,actor):normalizeAnimalProfiles(data,actor));
 }catch{return reply(503);}
}
export function animalProfileForm(body,actor){
 const p=new URLSearchParams(body),a=p.get('action');
 const base=a==='create'?['action','requestId']:a==='update'?['action','profileId','revision']:a==='delete'?['action','profileId','revision','confirmed']:null;
 const fields=['name','speciesId','profileKind','animalCount','sex','breed','birthMonth'];
 const keys=base&&[...base,'expectedActor',...(a==='delete'?[]:fields)];
 if(!keys||p.size!==keys.length||!keys.every(k=>p.has(k))||p.get('expectedActor')!==actor)throw Error();
 if(a!=='create'&&!/^[1-9][0-9]{0,9}$/.test(p.get('revision')))throw Error();
 if(a==='delete'){if(p.get('confirmed')!=='yes')throw Error();return animalProfileCommand({action:a,profileId:p.get('profileId'),revision:Number(p.get('revision')),confirmed:true});}
 if(!/^[1-9][0-9]{0,5}$/.test(p.get('animalCount')))throw Error();
 const data={name:p.get('name').trim(),speciesId:p.get('speciesId'),profileKind:p.get('profileKind'),animalCount:Number(p.get('animalCount')),sex:p.get('sex'),breed:p.get('breed').trim()||null,birthMonth:p.get('birthMonth')||null};
 return animalProfileCommand(a==='create'?{action:a,requestId:p.get('requestId'),fields:data}:{action:a,profileId:p.get('profileId'),revision:Number(p.get('revision')),fields:data});
}
export function createAnimalProfilesClient({session,apiBaseUrl,testApiOrigin,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 const call=async(c,signal)=>{
  const actor=session.snapshot()?.userId;if(!actor)throw Error('Sign in');
  const initial=await session.getSession();if(initial.userId!==actor||session.snapshot()?.userId!==actor||signal?.aborted)throw Error('Account changed');
  const response=await fetchImpl(base+'/api/account/animals',{method:c?'POST':'GET',headers:{Authorization:'Bearer '+initial.accessToken,'x-vetit-expected-user':actor,...(c?{'Content-Type':'application/json'}:{})},...(c?{body:JSON.stringify(animalProfileCommand(c))}:{}),credentials:'omit',cache:'no-store',redirect:'error',signal});
  if(!response.ok)throw Error('Animal profiles unavailable');
  const data=await response.json(),current=await session.getSession();
  if(signal?.aborted||current.userId!==actor||session.snapshot()?.userId!==actor||data.apiVersion!==1)throw Error('Account changed');
  return c?normalizeAnimalReceipt(data.data,c,actor):normalizeAnimalProfiles(data.data,actor);
 };
 return {read:signal=>call(null,signal),write:(c,signal)=>call(c,signal)};
}
