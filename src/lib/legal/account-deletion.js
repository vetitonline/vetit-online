import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
export const DELETION_CONFIRMATION='REQUEST DELETION';
export const WITHDRAW_CONFIRMATION='WITHDRAW REQUEST';
export const allowTestDeletionIntake=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const allowNativeTestDeletionIntake=(origin,flag,revision)=>allowTestDeletionIntake(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const uuid=v=>{if(typeof v!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v))throw Error('Invalid identifier');return v.toLowerCase();};
export const deletionTimestamp=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
function receipt(value){
 if(!deletionTimestamp(value?.requestedAt))throw Error('Invalid receipt');
 return{accountId:uuid(value.accountId),requestId:uuid(value.requestId),requestedAt:value.requestedAt};
}
export function normalizeDeletionStatus(value,expectedUserId){
 const actor=uuid(expectedUserId);
 if(uuid(value?.accountId)!==actor)throw Error('Account mismatch');
 if(value.state==='not_requested')return{state:'not_requested',accountId:actor};
 if(value.state==='requested')return{state:'requested',...receipt(value)};
 if(value.state==='withdrawn'&&deletionTimestamp(value.withdrawnAt))return{state:'withdrawn',...receipt(value),withdrawnAt:value.withdrawnAt};
 throw Error('Invalid status');
}
export function normalizeDeletionQueue(value){
 if(value?.state!=='available'||!Array.isArray(value.rows)||value.rows.length>25||typeof value.more!=='boolean'||value.more&&value.rows.length!==25)throw Error('Queue unavailable');
 const rows=value.rows.map(receipt);
 if(new Set(rows.map(r=>r.accountId)).size!==rows.length||new Set(rows.map(r=>r.requestId)).size!==rows.length)throw Error('Queue unavailable');
 return{rows,more:value.more};
}
export const deletionCursor=(params)=>{
 if(params.size===0)return{p_after_at:null,p_after_id:null};
 if(params.size!==2||!deletionTimestamp(params.get('afterAt')))throw Error('Invalid cursor');
 return{p_after_at:params.get('afterAt'),p_after_id:uuid(params.get('afterId'))};
};
export async function deletionIntakeResponse(request,auth,enabled,invoke){
 const json=(body,status=200)=>Response.json({apiVersion:1,...body},{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff'}});
 if(auth.state==='unavailable'||!enabled)return json({state:'unavailable'},503);
 if(auth.state!=='authenticated'||request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'unauthorized'},401);
 if(new URL(request.url).searchParams.size!==0)return json({state:'invalid_request'},400);
 let action={kind:'read'};
 if(request.method==='POST'){
  if(!isSameOriginMutation(request))return json({state:'forbidden'},403);
  if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return json({state:'invalid_request'},415);
  const body=await readJsonBody(request,512);if(!body.ok)return json({state:'invalid_request'},body.status);
  try{
   const value=body.value,keys=Object.keys(value).sort().join(',');
   if(keys==='confirmation'&&value.confirmation===DELETION_CONFIRMATION)action={kind:'request',previousRequestId:null};
   else if(keys==='confirmation,previousRequestId'&&value.confirmation===DELETION_CONFIRMATION)action={kind:'request',previousRequestId:uuid(value.previousRequestId)};
   else if(keys==='action,confirmation,requestId'&&value.action==='withdraw'&&value.confirmation===WITHDRAW_CONFIRMATION)action={kind:'withdraw',requestId:uuid(value.requestId)};
   else throw Error();
  }catch{return json({state:'invalid_request'},400);}
 }else if(request.method!=='GET')return json({state:'invalid_request'},405);
 try{
  const {data,error}=await invoke(action);if(error)return json({state:'unavailable'},503);
  if(data?.state==='stale')return json({state:'stale'},409);
  const status=normalizeDeletionStatus(data,auth.user.id);
  if(action.kind==='request'&&(status.state!=='requested'||status.requestId===action.previousRequestId))throw Error();
  if(action.kind==='withdraw'&&(status.state!=='withdrawn'||status.requestId!==action.requestId))throw Error();
  return json(status);
 }catch{return json({state:'unavailable'},503);}
}
export async function requestDeletionStatus({baseUrl,expectedUserId,accessToken,submit=false,previousRequestId,withdrawRequestId,signal,fetchImpl=fetch}){
 const actor=uuid(expectedUserId);
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 const base=new URL(baseUrl);if(base.pathname!=='/'||base.hash||base.search||base.username||base.password)throw Error('Invalid API origin');
 resolveMobileApiBase(base.origin,base.origin);
 if(withdrawRequestId!==undefined&&submit||previousRequestId!==undefined&&!submit)throw Error('Invalid action');
 const withdrawal=withdrawRequestId===undefined?null:uuid(withdrawRequestId);
 const previous=previousRequestId===undefined?null:uuid(previousRequestId);
 const body=withdrawal?{action:'withdraw',confirmation:WITHDRAW_CONFIRMATION,requestId:withdrawal}:submit?{confirmation:DELETION_CONFIRMATION,...(previous?{previousRequestId:previous}:{})}:null;
 const response=await fetchImpl(new URL('/api/account/deletion-request',base).toString(),{method:body?'POST':'GET',headers:{accept:'application/json','x-vetit-expected-user':actor,...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(body?{'content-type':'application/json'}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(body?{body:JSON.stringify(body)}:{})});
 if(!response.ok||response.redirected)throw Error('Request not confirmed');
 const payload=await response.json();if(payload.apiVersion!==1)throw Error('Invalid response');
 const result=normalizeDeletionStatus(payload,actor);
 if(submit&&(result.state!=='requested'||result.requestId===previous)||withdrawal&&(result.state!=='withdrawn'||result.requestId!==withdrawal))throw Error('Request not confirmed');
 return result;
}
// One independently verified account, explicit confirmation, and exact
// immutable readback. No local persistence or retries after ambiguity.
export function createDeletionWorkspace({baseUrl,getIdentity,render,request=requestDeletionStatus,timeoutMs=10000}){
 let epoch=0,active,owner=null,current=null,disposed=false,busy=false;
 const stop=()=>{epoch++;active?.abort();active=undefined;owner=null;current=null;busy=false;};
 async function run(action,confirmation){
  const mutating=action!=='read';
  if(disposed||busy)return;
  if(action==='request'&&(!current||!['not_requested','withdrawn'].includes(current.state)||confirmation!==DELETION_CONFIRMATION))return;
  if(action==='withdraw'&&(!current||current.state!=='requested'||confirmation!==WITHDRAW_CONFIRMATION))return;
  const expected=mutating?owner:null,previous=action==='request'&&current?.state==='withdrawn'?current.requestId:undefined,target=action==='withdraw'?current.requestId:undefined;
  current=null;busy=true;const generation=++epoch,controller=new AbortController();active=controller;let timer;
  const valid=()=>!disposed&&generation===epoch&&!controller.signal.aborted;
  render({phase:mutating?'submitting':'loading'});
  async function readIdentity(){const identity=await getIdentity(controller.signal);if(!valid())throw Error();return{userId:uuid(identity.userId),accessToken:identity.accessToken};}
  async function work(){
   const before=await readIdentity();if(expected&&before.userId!==expected)throw Error('Account changed');
   const opts={baseUrl,expectedUserId:before.userId,accessToken:before.accessToken,signal:controller.signal};
   const result=normalizeDeletionStatus(await request({...opts,submit:action==='request',...(previous?{previousRequestId:previous}:{}),...(target?{withdrawRequestId:target}:{})}),before.userId);
   if(!valid())throw Error();
   if(mutating){
    if(action==='request'&&(result.state!=='requested'||result.requestId===previous)||action==='withdraw'&&(result.state!=='withdrawn'||result.requestId!==target))throw Error();
    const mid=await readIdentity();if(mid.userId!==before.userId)throw Error();
    const verified=normalizeDeletionStatus(await request({...opts,accessToken:mid.accessToken,submit:false}),before.userId);
    if(!valid()||verified.state!==result.state||verified.requestId!==result.requestId||verified.requestedAt!==result.requestedAt||verified.withdrawnAt!==result.withdrawnAt)throw Error();
   }
   const after=await readIdentity();if(after.userId!==before.userId)throw Error();return{owner:before.userId,result};
  }
  try{
   const outcome=await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error());},timeoutMs);})]);
   if(valid()){owner=outcome.owner;current=outcome.result;render({phase:'ready',value:outcome.result});}
  }catch{if(!disposed&&generation===epoch){owner=null;current=null;render({phase:mutating?'uncertain':'unavailable'});}}
  finally{clearTimeout(timer);if(generation===epoch){busy=false;active=undefined;}}
 }
 return{load:()=>run('read'),submit:confirmation=>run('request',confirmation),withdraw:confirmation=>run('withdraw',confirmation),clear(){stop();if(!disposed)render({phase:'idle'});},dispose(){disposed=true;stop();}};
}
export const deletionCopy=language=>language==='hi'?{
 title:'खाता हटाने का अनुरोध',notice:'यह टेस्ट अनुरोध केवल समीक्षा के लिए दर्ज होगा। इससे खाता या डेटा अभी नहीं हटेगा।',confirmation:'पुष्टि के लिए REQUEST DELETION टाइप करें।',submit:'खाता हटाने का अनुरोध भेजें',withdrawConfirmation:'पुष्टि के लिए WITHDRAW REQUEST टाइप करें।',withdraw:'अनुरोध वापस लें',withdrawn:'अनुरोध वापस लिया गया। खाता या डेटा नहीं हटाया गया है। आप नया अनुरोध कर सकते हैं।',received:'अनुरोध दर्ज किया गया। समीक्षा बाकी है; खाता या डेटा अभी नहीं हटाया गया है।',loading:'अनुरोध की स्थिति जाँच रहे हैं…',sending:'अनुरोध भेज रहे हैं…',unavailable:'स्थिति उपलब्ध नहीं है। फिर से स्थिति जाँचें।',uncertain:'अनुरोध की पुष्टि नहीं हुई। फिर से भेजने से पहले स्थिति जाँचें।',refresh:'स्थिति जाँचें'
}:{title:'Request account deletion',notice:'This Test request is recorded for review only. It does not delete your account or data now.',confirmation:'Type REQUEST DELETION to confirm.',submit:'Submit account deletion request',withdrawConfirmation:'Type WITHDRAW REQUEST to confirm withdrawal.',withdraw:'Withdraw pending request',withdrawn:'Request withdrawn. Your account and data have not been deleted. You may make a new request.',received:'Request received. Awaiting review; your account and data have not been deleted.',loading:'Checking request status…',sending:'Submitting change…',unavailable:'Status unavailable. Check status again.',uncertain:'Request not confirmed. Check status before trying again.',refresh:'Check status'};
