import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {orderId} from './order-contract.js';
import {safeCommunityText} from '../community/community.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
export const reviewEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeReviewEnabled=(origin,flag,revision)=>reviewEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
export const REVIEW_GUIDELINES='Share your genuine experience respectfully. Do not include personal details, contact information, links, advertising, medical claims or diagnosis. Ratings and comments are independently moderated before publication. You may withdraw your review at any time.';
export const REVIEW_STATUS={pending:'Awaiting moderation',published:'Published',rejected:'Not approved',hidden:'Hidden',withdrawn:'Withdrawn'};
export const REVIEW_REASONS=['policy','privacy','spam','other'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const obj=input=>{if(input instanceof URLSearchParams){const v=Object.fromEntries(input);if(input.size!==Object.keys(v).length)throw Error('Duplicate query');return v;}return input;};
const kind=v=>{if(!['product','provider'].includes(v))throw Error('Invalid kind');return v;};
const timestamp=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
const rating=v=>Number.isInteger(v)&&v>=1&&v<=5;
const revision=v=>Number.isInteger(v)&&v>0&&v<2147483647;
const comment=v=>v===null||safeCommunityText(v,10,500);
function cursor(v,base){
 if(exact(v,base))return {};
 if(exact(v,[...base,'beforeAt','beforeId'])&&timestamp(v.beforeAt))return {beforeAt:v.beforeAt,beforeId:orderId(v.beforeId)};
 throw Error('Invalid review query');
}
export function reviewQuery(input){
 const v=obj(input);
 if(v?.view==='evidence'&&exact(v,['view','kind','evidenceId']))return {view:'evidence',kind:kind(v.kind),evidenceId:orderId(v.evidenceId)};
 if(['mine','admin'].includes(v?.view))return {view:v.view,...cursor(v,['view'])};
 throw Error('Invalid review query');
}
export function publicReviewQuery(input){
 const v=obj(input);return {kind:kind(v?.kind),targetId:orderId(v?.targetId),...cursor(v,['kind','targetId'])};
}
export function reviewCommand(v){
 if(v?.action==='submit'&&exact(v,['action','kind','evidenceId','rating','comment','guidelinesAccepted'])&&rating(v.rating)&&comment(v.comment)&&v.guidelinesAccepted===true)
  return {action:'submit',kind:kind(v.kind),evidenceId:orderId(v.evidenceId),rating:v.rating,comment:v.comment,guidelinesAccepted:true};
 if(v?.action==='withdraw'&&exact(v,['action','reviewId','revision'])&&revision(v.revision))return {action:'withdraw',reviewId:orderId(v.reviewId),revision:v.revision};
 if(v?.action==='moderate'&&exact(v,['action','reviewId','revision','decision','reason'])&&revision(v.revision)&&['published','rejected','hidden'].includes(v.decision)&&(v.decision==='published'?v.reason===null:REVIEW_REASONS.includes(v.reason)))return {action:'moderate',reviewId:orderId(v.reviewId),revision:v.revision,decision:v.decision,reason:v.reason};
 throw Error('Invalid review command');
}
export const reviewQueryString=q=>new URLSearchParams('view' in q?reviewQuery(q):publicReviewQuery(q)).toString();
export const reviewEvidenceHref=(kind,evidenceId)=>'/my-reviews?'+reviewQueryString({view:'evidence',kind,evidenceId});
export const publicReviewHref=(kind,targetId)=>'/reviews?'+reviewQueryString({kind,targetId});
const title=v=>typeof v==='string'&&v.trim().length>0&&v.length<=160;
function ownEntry(r){
 if(!r||!rating(r.rating)||!comment(r.comment)||!Object.hasOwn(REVIEW_STATUS,r.status)||!revision(r.revision)||!timestamp(r.createdAt)||typeof r.own!=='boolean'||(r.title!==null&&!title(r.title))||!(r.reason===null||REVIEW_REASONS.includes(r.reason)))throw Error('Invalid review entry');
 return {id:orderId(r.id),kind:kind(r.kind),targetId:orderId(r.targetId),evidenceId:orderId(r.evidenceId),title:r.title,rating:r.rating,comment:r.comment,status:r.status,revision:r.revision,createdAt:r.createdAt,reason:r.reason,own:r.own};
}
export function normalizeReviewPage(v,q,actor){
 q=reviewQuery(q);
 if(v?.state!=='available'||v.actorId!==actor||v.view!==q.view)throw Error('Unconfirmed reviews');
 if(q.view==='evidence'){
  if(v.entry!==null&&v.eligible===null){
   const e=ownEntry(v.entry);if(!e.own||e.kind!==q.kind||e.evidenceId!==q.evidenceId)throw Error();
   return {state:'available',actorId:actor,view:'evidence',entry:e,eligible:null};
  }
  const e=v.eligible;if(v.entry!==null||e?.kind!==q.kind||e.evidenceId!==q.evidenceId||!title(e.title))throw Error();
  return {state:'available',actorId:actor,view:'evidence',entry:null,eligible:{kind:q.kind,evidenceId:q.evidenceId,targetId:orderId(e.targetId),title:e.title}};
 }
 if(!Array.isArray(v.rows)||v.rows.length>20||typeof v.more!=='boolean'||v.more&&v.rows.length!==20)throw Error();
 const rows=v.rows.map(ownEntry);
 if(new Set(rows.map(e=>e.id)).size!==rows.length||q.view==='mine'&&rows.some(e=>!e.own))throw Error();
 return {state:'available',actorId:actor,view:q.view,rows,more:v.more};
}
export function normalizeReviewReceipt(v,c,actor){
 c=reviewCommand(c);if(v?.state!=='recorded'||v.actorId!==actor)throw Error();
 const e=ownEntry(v.entry);
 if(c.action==='submit'&&(!e.own||e.kind!==c.kind||e.evidenceId!==c.evidenceId||e.rating!==c.rating||e.comment!==c.comment))throw Error();
 if(c.action!=='submit'&&(e.id!==c.reviewId||e.revision!==c.revision+1||e.status!==(c.action==='withdraw'?'withdrawn':c.decision)||e.own!==(c.action==='withdraw')||c.action==='moderate'&&e.reason!==c.reason))throw Error();
 return {state:'recorded',actorId:actor,entry:e};
}
export function normalizePublicReviewPage(v,q){
 q=publicReviewQuery(q);
 if(v?.state!=='available'||v.kind!==q.kind||v.targetId!==q.targetId||!Number.isSafeInteger(v.count)||v.count<0||(v.count===0?v.average!==null:typeof v.average!=='number'||v.average<1||v.average>5||!Number.isFinite(v.average))||!Array.isArray(v.rows)||v.rows.length>20||v.rows.length>v.count||typeof v.more!=='boolean'||v.more&&v.rows.length!==20)throw Error('Invalid public reviews');
 const rows=v.rows.map(r=>{if(!rating(r?.rating)||!comment(r.comment)||!timestamp(r.publishedAt))throw Error();return {id:orderId(r.id),rating:r.rating,comment:r.comment,publishedAt:r.publishedAt};});
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error();
 return {state:'available',kind:q.kind,targetId:q.targetId,count:v.count,average:v.average,rows,more:v.more};
}
export function nextReviewQuery(page,q){
 if(!('rows' in page)||!page.more||!page.rows.length)return null;
 const last=page.rows.at(-1);
 return 'view' in q?reviewQuery({...q,beforeAt:last.createdAt,beforeId:last.id}):publicReviewQuery({...q,beforeAt:last.publishedAt,beforeId:last.id});
}
export const reviewErrorStatus=state=>({not_found:404,restricted:403,invalid_request:400,conflict:409,not_available:409,quota:429}[state]??503);
export async function reviewResponse(request,auth,enabled,invoke){
 const reply=(status,data=null)=>Response.json({apiVersion:1,data},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
 if(!enabled)return reply(404);
 if(auth.state!=='authenticated')return reply(auth.state==='unavailable'?503:401);
 const actor=auth.user.id;if(request.headers.get('x-vetit-expected-user')!==actor)return reply(401);
 const staff=[true,'true'].includes(auth.user.app_metadata?.vetit_admin);
 let c,q;
 try{
  const params=new URL(request.url).searchParams;
  if(request.method==='GET'){q=reviewQuery(params);if(q.view==='admin'&&!staff)return reply(403);}
  else if(request.method==='POST'){
   if(params.size)return reply(400);if(!isSameOriginMutation(request))return reply(403);
   if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return reply(415);
   const b=await readJsonBody(request,4096);if(!b.ok)return reply(b.status);c=reviewCommand(b.value);if(c.action==='moderate'&&!staff)return reply(403);
  }else return reply(405);
 }catch{return reply(400);}
 try{
  const {data,error}=await invoke(c||q,!!c);if(error)return reply(503);
  if(data?.state!==(c?'recorded':'available'))return reply(reviewErrorStatus(data?.state));
  return reply(200,c?normalizeReviewReceipt(data,c,actor):normalizeReviewPage(data,q,actor));
 }catch{return reply(503);}
}
export function reviewForm(body,actor,staff=false){
 const p=new URLSearchParams(body),a=p.get('action');
 const fields=a==='submit'?['action','kind','evidenceId','rating','comment','guidelinesAccepted']:a==='withdraw'?['action','reviewId','revision']:a==='moderate'?['action','reviewId','revision','decision','reason']:null;
 if(!fields||p.size!==fields.length+1||!fields.every(k=>p.has(k))||p.get('expectedActor')!==actor||a==='moderate'&&!staff||staff&&a!=='moderate')throw Error();
 if(a==='submit'&&(!/^[1-5]$/.test(p.get('rating'))||p.get('guidelinesAccepted')!=='yes'))throw Error();
 if(a!=='submit'&&!/^[1-9]\d{0,9}$/.test(p.get('revision')))throw Error();
 return reviewCommand(a==='submit'?{action:a,kind:p.get('kind'),evidenceId:p.get('evidenceId'),rating:Number(p.get('rating')),comment:p.get('comment').trim().replace(/\s+/g,' ')||null,guidelinesAccepted:true}:a==='withdraw'?{action:a,reviewId:p.get('reviewId'),revision:Number(p.get('revision'))}:{action:a,reviewId:p.get('reviewId'),revision:Number(p.get('revision')),decision:p.get('decision'),reason:p.get('reason')||null});
}
export function createReviewClient({session,apiBaseUrl,testApiOrigin,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 const call=async(v,write,signal)=>{
  const actor=session.snapshot()?.userId;if(!actor)throw Error('Sign in');
  const initial=await session.getSession();if(initial.userId!==actor||session.snapshot()?.userId!==actor||signal?.aborted)throw Error('Account changed');
  const response=await fetchImpl(base+'/api/buyer/reviews'+(write?'':'?'+reviewQueryString(v)),{method:write?'POST':'GET',headers:{Authorization:'Bearer '+initial.accessToken,'x-vetit-expected-user':actor,...(write?{'Content-Type':'application/json'}:{})},...(write?{body:JSON.stringify(reviewCommand(v))}:{}),credentials:'omit',cache:'no-store',redirect:'error',signal});
  if(!response.ok)throw Error('Review unavailable');const b=await response.json();const current=await session.getSession();
  if(signal?.aborted||current.userId!==actor||session.snapshot()?.userId!==actor||b.apiVersion!==1)throw Error('Account changed');
  return write?normalizeReviewReceipt(b.data,v,actor):normalizeReviewPage(b.data,v,actor);
 };
 return {read:(q,signal)=>call(q,false,signal),write:(c,signal)=>call(c,true,signal)};
}
export async function requestPublicReviews({apiBaseUrl,testApiOrigin,query,signal,fetchImpl=fetch}){
 const q=publicReviewQuery(query),base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 const response=await fetchImpl(base+'/api/reviews?'+reviewQueryString(q),{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal});
 if(!response.ok)throw Error('Reviews unavailable');const data=await response.json();if(data.apiVersion!==1||signal?.aborted)throw Error();
 return normalizePublicReviewPage(data.data,q);
}
