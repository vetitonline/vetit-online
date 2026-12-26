import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {orderId} from './order-contract.js';
import {safeCommunityText} from '../community/community.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
export const reminderCategories={vet_visit:'Vet visit',grooming:'Grooming',food_stock:'Food and supplies check',routine_care:'Routine care',other:'Other'};
export const reminderRepeats={none:'One time',daily:'Daily',weekly:'Weekly',monthly:'Monthly'};
export const reminderCopy='Set your own care dates in India Standard Time. These reminders are visible when you open your Vetit account; push, SMS and email alerts are not enabled. Use a date you choose or have agreed with your veterinarian; these are not treatment instructions or veterinary advice.';
export const remindersEnabled=(origin,flag,profilesFlag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true'&&profilesFlag==='true';
export const nativeRemindersEnabled=(origin,flag,profilesFlag,revision)=>remindersEnabled(origin,flag,profilesFlag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const time=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
export const validReminderDate=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(v)&&v>='1900-01-01'&&v<='2100-12-31'&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function reminderFields(v){
 if(!exact(v,['profileId','category','label','dueOn','repeat'])||!Object.hasOwn(reminderCategories,v.category)||!Object.hasOwn(reminderRepeats,v.repeat)||
 !(v.label===null||safeCommunityText(v.label,1,80))||!validReminderDate(v.dueOn))throw Error('Invalid care reminder');
 return {profileId:orderId(v.profileId),category:v.category,label:v.label,dueOn:v.dueOn,repeat:v.repeat};
}
const project=v=>reminderFields({profileId:v.profileId,category:v.category,label:v.label,dueOn:v.dueOn,repeat:v.repeat});
export function reminderCommand(v){
 if(v?.action==='create'&&exact(v,['action','requestId','fields']))return {action:'create',requestId:orderId(v.requestId),fields:reminderFields(v.fields)};
 if(v?.action==='update'&&exact(v,['action','reminderId','revision','fields'])&&int(v.revision,1,2147483645))return {action:'update',reminderId:orderId(v.reminderId),revision:v.revision,fields:reminderFields(v.fields)};
 if(['complete','remove'].includes(v?.action)&&exact(v,['action','reminderId','revision','confirmed'])&&int(v.revision,1,2147483645)&&v.confirmed===true)return {action:v.action,reminderId:orderId(v.reminderId),revision:v.revision,confirmed:true};
 throw Error('Invalid reminder command');
}
function entry(v){
 if(!v||!['open','completed'].includes(v.status)||!int(v.revision,1,2147483646)||!time(v.createdAt)||!time(v.updatedAt)||Date.parse(v.updatedAt)<Date.parse(v.createdAt)||!(v.lastCompletedAt===null||time(v.lastCompletedAt))||
 (v.status==='completed'&&(v.repeat!=='none'||v.lastCompletedAt===null)))throw Error('Invalid reminder entry');
 return {id:orderId(v.id),...project(v),status:v.status,revision:v.revision,lastCompletedAt:v.lastCompletedAt,createdAt:v.createdAt,updatedAt:v.updatedAt};
}
export function normalizeReminders(v,actor){
 if(v?.state!=='available'||v.actorId!==actor||v.limit!==200||!validReminderDate(v.today)||!validReminderDate(v.maxDate)||v.today>v.maxDate||!Array.isArray(v.profiles)||v.profiles.length>50||!Array.isArray(v.reminders)||v.reminders.length>200)throw Error('Invalid reminders');
 const profiles=v.profiles.map(p=>{if(!p||!safeCommunityText(p.name,1,80)||!['individual','group'].includes(p.profileKind)||!int(p.animalCount,p.profileKind==='individual'?1:2,p.profileKind==='individual'?1:100000))throw Error();return {id:orderId(p.id),name:p.name,profileKind:p.profileKind,animalCount:p.animalCount};});
 const reminders=v.reminders.map(entry);
 if(new Set(profiles.map(p=>p.id)).size!==profiles.length||new Set(reminders.map(r=>r.id)).size!==reminders.length||reminders.some(r=>!profiles.some(p=>p.id===r.profileId))||reminders.filter(r=>r.status==='open').length>100)throw Error('Invalid reminder scope');
 return {state:'available',actorId:actor,today:v.today,maxDate:v.maxDate,limit:200,profiles,reminders};
}
export function normalizeReminderReceipt(v,c,actor){
 c=reminderCommand(c);
 const state=v?.state;
 if(v?.actorId!==actor||(c.action==='complete'?!['completed','rescheduled'].includes(state):state!==(c.action==='remove'?'removed':'saved')))throw Error('Unconfirmed reminder');
 const id=orderId(v.reminderId);
 if(c.action!=='create'&&(id!==c.reminderId||v.revision!==c.revision+1))throw Error();
 if(c.action==='remove')return {state:'removed',actorId:actor,reminderId:id,revision:v.revision};
 const r=entry(v.reminder);
 if(r.id!==id||r.revision!==v.revision)throw Error();
 if(['create','update'].includes(c.action)&&(r.status!=='open'||JSON.stringify(project(r))!==JSON.stringify(c.fields)))throw Error();
 if(c.action==='create'&&(v.requestId!==c.requestId||r.revision!==1)||c.action!=='create'&&v.requestId!==null)throw Error();
 if(c.action==='complete'&&(!r.lastCompletedAt||(state==='completed'?(r.status!=='completed'||r.repeat!=='none'):(r.status!=='open'||r.repeat==='none'))))throw Error();
 return {state,actorId:actor,reminderId:id,revision:r.revision,requestId:c.action==='create'?c.requestId:null,reminder:r};
}
export function reminderStatus(r,today){return r.status==='completed'?'Completed':r.dueOn<today?'Overdue':r.dueOn===today?'Due today':'Upcoming';}
export const reminderErrorStatus=state=>({restricted:403,not_found:404,invalid_request:400,conflict:409,not_available:409,quota:429}[state]??503);
export async function reminderResponse(request,auth,enabled,invoke){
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
   const b=await readJsonBody(request,4096);if(!b.ok)return reply(b.status);c=reminderCommand(b.value);
  }else if(request.method!=='GET')return reply(405);
 }catch{return reply(400);}
 try{
  const {data,error}=await invoke(c??null);if(error)return reply(503);
  if(c?!['saved','completed','rescheduled','removed'].includes(data?.state):data?.state!=='available')return reply(reminderErrorStatus(data?.state));
  return reply(200,c?normalizeReminderReceipt(data,c,actor):normalizeReminders(data,actor));
 }catch{return reply(503);}
}
export function reminderForm(body,actor){
 const p=new URLSearchParams(body),a=p.get('action');
 const base=a==='create'?['action','requestId']:a==='update'?['action','reminderId','revision']:['complete','remove'].includes(a)?['action','reminderId','revision','confirmed']:null;
 const keys=base&&[...base,'expectedActor',...(['create','update'].includes(a)?['profileId','category','label','dueOn','repeat']:[])];
 if(!keys||p.size!==keys.length||!keys.every(k=>p.has(k))||p.get('expectedActor')!==actor)throw Error();
 if(a!=='create'&&!/^[1-9][0-9]{0,9}$/.test(p.get('revision')))throw Error();
 if(a==='complete'||a==='remove'){if(p.get('confirmed')!=='yes')throw Error();return reminderCommand({action:a,reminderId:p.get('reminderId'),revision:Number(p.get('revision')),confirmed:true});}
 const fields={profileId:p.get('profileId'),category:p.get('category'),label:p.get('label').trim()||null,dueOn:p.get('dueOn'),repeat:p.get('repeat')};
 return reminderCommand(a==='create'?{action:a,requestId:p.get('requestId'),fields}:{action:a,reminderId:p.get('reminderId'),revision:Number(p.get('revision')),fields});
}
export function createReminderClient({session,apiBaseUrl,testApiOrigin,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 const call=async(c,signal)=>{
  const actor=session.snapshot()?.userId;if(!actor)throw Error('Sign in');
  const initial=await session.getSession();if(initial.userId!==actor||session.snapshot()?.userId!==actor||signal?.aborted)throw Error('Account changed');
  const response=await fetchImpl(base+'/api/account/animal-reminders',{method:c?'POST':'GET',headers:{Authorization:'Bearer '+initial.accessToken,'x-vetit-expected-user':actor,...(c?{'Content-Type':'application/json'}:{})},...(c?{body:JSON.stringify(reminderCommand(c))}:{}),credentials:'omit',cache:'no-store',redirect:'error',signal});
  if(!response.ok)throw Error('Reminders unavailable');const data=await response.json(),current=await session.getSession();
  if(signal?.aborted||current.userId!==actor||session.snapshot()?.userId!==actor||data.apiVersion!==1)throw Error('Account changed');
  return c?normalizeReminderReceipt(data.data,c,actor):normalizeReminders(data.data,actor);
 };
 return {read:signal=>call(null,signal),write:(c,signal)=>call(c,signal)};
}
