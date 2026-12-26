import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {SUPPORT_TOPICS,supportMessageValid,supportCustomerUpdate,supportFollowupAllowed,supportFollowupCommand,normalizeSupportFollowupReceipt,requestSupport} from './intake.js';
const uuid=v=>{if(typeof v!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v))throw Error('Invalid reference');return v.toLowerCase();};
const time=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Invalid date');return v;};
const version=v=>{if(!Number.isInteger(v)||v<0||v>2147483647)throw Error('Invalid version');return v;};
const states=['received','acknowledged','escalated','resolved','customer_replied','reopened'];
const message=v=>{if(!supportMessageValid(v))throw Error('Invalid message');return v;};
export function parseSupportHistoryQuery(params){
 const view=params.get('view');
 if(params.getAll('view').length!==1)throw Error('Invalid view');
 if(view==='cases'){
  if(params.size===1)return{kind:'list',beforeAt:null,beforeId:null};
  if(params.size!==3||params.getAll('beforeAt').length!==1||params.getAll('beforeId').length!==1)throw Error('Invalid cursor');
  return{kind:'list',beforeAt:time(params.get('beforeAt')),beforeId:uuid(params.get('beforeId'))};
 }
 if(view!=='case'||params.getAll('caseId').length!==1||(params.size!==2&&params.size!==3))throw Error('Invalid case query');
 const caseId=uuid(params.get('caseId'));
 if(params.size===2)return{kind:'case',caseId,beforeVersion:null};
 const raw=params.get('beforeVersion');
 if(params.getAll('beforeVersion').length!==1||!raw||! /^[1-9]\d{0,9}$/.test(raw)||version(Number(raw))<2)throw Error('Invalid version cursor');
 return{kind:'case',caseId,beforeVersion:Number(raw)};
}
export function supportHistoryParams(query){
 if(query.kind==='list'){
  const p=new URLSearchParams({view:'cases'});
  if(query.beforeAt!==null||query.beforeId!==null){p.set('beforeAt',query.beforeAt);p.set('beforeId',query.beforeId);}
  parseSupportHistoryQuery(p);return p;
 }
 if(query.kind!=='case')throw Error('Invalid query');
 const p=new URLSearchParams({view:'case',caseId:query.caseId});
 if(query.beforeVersion!==null)p.set('beforeVersion',String(query.beforeVersion));
 parseSupportHistoryQuery(p);return p;
}
function summary(v){
 const caseVersion=version(v?.caseVersion),caseStatus=v?.caseStatus;
 if(!SUPPORT_TOPICS.includes(v?.topic)||!states.includes(caseStatus)||(caseVersion===0)!==(caseStatus==='received'))throw Error('Invalid case information');
 return{caseId:uuid(v.caseId),topic:v.topic,createdAt:time(v.createdAt),caseVersion,caseStatus};
}
export function normalizeSupportHistoryPage(v,actor,query){
 if(v?.state!=='available'||uuid(v.accountId)!==uuid(actor)||typeof v.more!=='boolean'||!Array.isArray(v.rows)||v.rows.length>20||v.more&&v.rows.length!==20)throw Error('Invalid history page');
 const rows=v.rows.map(summary);
 if(new Set(rows.map(r=>r.caseId)).size!==rows.length||query.beforeId&&rows.some(r=>r.caseId===query.beforeId))throw Error('Invalid history cursor');
 return{kind:'list',state:'available',accountId:uuid(actor),rows,more:v.more};
}
export function normalizeSupportThread(v,query,actor){
 if(v?.state!=='available'||typeof v.more!=='boolean'||!Array.isArray(v.events)||v.events.length>20||v.more&&v.events.length!==20)throw Error('Invalid thread');
 const accountId=uuid(v.accountId);if(actor!==undefined&&accountId!==uuid(actor))throw Error('Account mismatch');
 const header=summary(v);if(header.caseId!==uuid(query.caseId))throw Error('Case mismatch');
 const first=query.beforeVersion===null?header.caseVersion:query.beforeVersion-1;
 if(first<0||query.beforeVersion!==null&&query.beforeVersion>header.caseVersion||v.events.length!==Math.min(first,20)||v.more!==(first>20))throw Error('Invalid event page');
 const events=v.events.map((e,i)=>{
  const n=version(e?.version);
  if(n!==first-i||n===0||!states.includes(e.status)||e.status==='received'||query.beforeVersion===null&&i===0&&e.status!==header.caseStatus)throw Error('Invalid event');
  return{version:n,status:e.status,message:message(e.message),createdAt:time(e.createdAt)};
 });
 return{kind:'case',state:'available',accountId,...header,initialMessage:message(v.initialMessage),events,more:v.more};
}
export async function supportHistoryResponse(request,auth,enabled,invoke){
 const json=(body,status=200)=>Response.json({apiVersion:1,...body},{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 if(!enabled||auth.state==='unavailable')return json({state:'unavailable'},503);
 if(auth.state!=='authenticated'||request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'unauthorized'},401);
 if(request.method!=='GET')return json({state:'invalid_request'},405);
 let query;try{query=parseSupportHistoryQuery(new URL(request.url).searchParams);}catch{return json({state:'invalid_request'},400);}
 try{
  const {data,error}=await invoke(query);if(error)throw Error();
  if(data?.state==='not_found')return json({state:'not_found'},404);
  if(data?.state==='invalid_request')return json({state:'invalid_request'},400);
  return json(query.kind==='list'?normalizeSupportHistoryPage(data,auth.user.id,query):normalizeSupportThread(data,query,auth.user.id));
 }catch{return json({state:'unavailable'},503);}
}
export async function requestSupportHistory({baseUrl,expectedUserId,accessToken,query,signal,fetchImpl=fetch}){
 const actor=uuid(expectedUserId),origin=resolveMobileApiBase(baseUrl,baseUrl),params=supportHistoryParams(query);
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 const url=new URL('/api/account/support-history',origin);url.search=params.toString();
 const response=await fetchImpl(url.toString(),{method:'GET',headers:{accept:'application/json','x-vetit-expected-user':actor,...(accessToken?{authorization:'Bearer '+accessToken}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal});
 if(!response.ok||response.redirected)throw Error('History unavailable');
 const data=await response.json();if(data.apiVersion!==1)throw Error('Invalid response');
 return query.kind==='list'?normalizeSupportHistoryPage(data,actor,query):normalizeSupportThread(data,query,actor);
}
const firstPage=()=>({kind:'list',beforeAt:null,beforeId:null});
// Replies require the newest, owner-verified generation. An ambiguous send
// never automatically retries; only a new read of that exact case can recover.
export const historyFollowupAllowed=page=>page?.kind==='case'&&page.caseVersion>0&&page.events[0]?.version===page.caseVersion&&supportFollowupAllowed(page.caseStatus);
export function createSupportHistoryWorkspace({baseUrl,getIdentity,render,request=requestSupportHistory,followupRequest=requestSupport,timeoutMs=10000}){
 let epoch=0,controller=null,disposed=false,owner=null,page=null,sending=false,uncertainCase=null;
 function clear(){epoch++;controller?.abort();controller=null;owner=null;page=null;sending=false;uncertainCase=null;if(!disposed)render({phase:'idle'});}
 async function run(query,command=null,rechecking=false){
  if(disposed||sending)return;
  const expected=owner,generation=++epoch,previousStatus=page?.caseStatus;
  controller?.abort();const abort=new AbortController();controller=abort;page=null;uncertainCase=null;sending=Boolean(command);let timer;
  const valid=()=>!disposed&&epoch===generation&&!abort.signal.aborted;
  render({phase:command?'submitting':'loading'});
  async function work(){
   const before=await getIdentity(abort.signal),actor=uuid(before.userId);
   if(!valid()||expected&&expected!==actor)throw Error('Account changed');
   let receipt=null,notice,identity=before;
   if(command){
    const result=await followupRequest({baseUrl,expectedUserId:actor,accessToken:before.accessToken,command,signal:abort.signal});
    if(!valid())throw Error('Cancelled');
    if(result?.state==='limited')notice='limited';
    else{
     receipt=normalizeSupportFollowupReceipt(result,actor,command);
     if(receipt.caseStatus!==(previousStatus==='resolved'?'reopened':'customer_replied'))throw Error('Unexpected transition');
    }
    identity=await getIdentity(abort.signal);
    if(!valid()||uuid(identity.userId)!==actor)throw Error('Account changed');
   }
   const data=await request({baseUrl,expectedUserId:actor,accessToken:identity.accessToken,query,signal:abort.signal});
   const validated=query.kind==='list'?normalizeSupportHistoryPage(data,actor,query):normalizeSupportThread(data,query,actor);
   const after=await getIdentity(abort.signal);if(!valid()||uuid(after.userId)!==actor)throw Error('Account changed');
   if(receipt){
    const observed=validated.kind==='case'&&validated.events.find(event=>event.version===receipt.caseVersion);
    if(!observed||observed.status!==receipt.caseStatus||observed.message!==receipt.latestUpdate.message||observed.createdAt!==receipt.latestUpdate.updatedAt)throw Error('Follow-up not independently confirmed');
    notice='sent';
   }
   return{actor,validated,notice};
  }
  try{
   const out=await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error());},timeoutMs);})]);
   if(valid()){owner=out.actor;page=out.validated;render({phase:'ready',page,...(out.notice?{notice:out.notice}:{})});}
  }catch{if(!disposed&&epoch===generation){page=null;if(command||rechecking){uncertainCase=query.caseId;render({phase:'uncertain'});}else render({phase:'unavailable'});}}
  finally{clearTimeout(timer);if(epoch===generation){controller=null;sending=false;}}
 }
 const latest=caseId=>({kind:'case',caseId,beforeVersion:null});
 return{
  list:()=>run(firstPage()),
  // An exact reference from a notification/deep link still requires the
  // server's independent owner check. It never exposes an unverified case.
  openExact:caseId=>{let value;try{value=uuid(caseId);}catch{return Promise.resolve();}return run(latest(value));},
  open:caseId=>{if(page?.kind!=='list'||!page.rows.some(row=>row.caseId===caseId))return Promise.resolve();return run(latest(caseId));},
  older:()=>{if(!page?.more)return Promise.resolve();if(page.kind==='list'){const last=page.rows.at(-1);return run({kind:'list',beforeAt:last.createdAt,beforeId:last.caseId});}const last=page.events.at(-1);return run({kind:'case',caseId:page.caseId,beforeVersion:last.version});},
  newest:()=>page?.kind==='case'?run(latest(page.caseId)):run(firstPage()),
  followup:(caseId,expectedVersion,message,confirmed)=>{
   if(sending||!owner||confirmed!==true||!historyFollowupAllowed(page)||page.caseId!==caseId||page.caseVersion!==expectedVersion)return Promise.resolve();
   let command;try{command=supportFollowupCommand({action:'followup',caseId:page.caseId,expectedVersion:page.caseVersion,message});}catch{return Promise.resolve();}
   return run(latest(page.caseId),command);
  },
  recheck:()=>uncertainCase?run(latest(uncertainCase),null,true):Promise.resolve(),
  clear,dispose(){disposed=true;clear();}
 };
}
export const supportEventAuthor=(status,language,staff=false)=>supportCustomerUpdate(status)?(language==='hi'?(staff?'ग्राहक':'आप'):(staff?'Customer':'You')):(language==='hi'?'सहायता टीम':'Support team');
