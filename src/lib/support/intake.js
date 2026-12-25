import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
export const SUPPORT_TOPICS=Object.freeze(['order','delivery','payment','appointment','account','listing','other']);
export const supportEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeSupportEnabled=(origin,flag,revision)=>supportEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const id=value=>{if(typeof value!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))throw Error('Invalid ID');return value.toLowerCase();};
const topic=v=>{if(!SUPPORT_TOPICS.includes(v))throw Error('Invalid topic');return v;};
const note=v=>{if(typeof v!=='string'||v.startsWith(' ')||v.endsWith(' ')||[...v].length<10||[...v].length>500||/[\u0000-\u001f\u007f-\u009f]/u.test(v))throw Error('Invalid message');return v;};
const timestamp=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Invalid date');return v;};
export function supportCommand(v){
 if(!v||Object.keys(v).sort().join(',')!=='clientRequestId,message,topic')throw Error('Invalid request');
 return{clientRequestId:id(v.clientRequestId),topic:topic(v.topic),message:note(v.message)};
}
export function supportMessageValid(message){try{note(message);return true;}catch{return false;}}
export function normalizeSupportReceipt(v){return{caseId:id(v?.caseId),clientRequestId:id(v?.clientRequestId),topic:topic(v?.topic),createdAt:timestamp(v?.createdAt)};}
export function normalizeSupportHistory(v,actor){
 if(v?.state!=='available'||id(v.accountId)!==id(actor)||!Array.isArray(v.rows)||v.rows.length>20)throw Error('Invalid history');
 const rows=v.rows.map(normalizeSupportReceipt);
 if(new Set(rows.map(r=>r.caseId)).size!==rows.length||new Set(rows.map(r=>r.clientRequestId)).size!==rows.length)throw Error('Invalid history');
 return{state:'available',accountId:id(actor),rows};
}
export function normalizeSupportQueue(v){
 if(v?.state!=='available'||!Array.isArray(v.rows)||v.rows.length>25||typeof v.more!=='boolean'||v.more&&v.rows.length!==25)throw Error('Invalid queue');
 const rows=v.rows.map(r=>({caseId:id(r.caseId),accountId:id(r.accountId),topic:topic(r.topic),message:note(r.message),createdAt:timestamp(r.createdAt)}));
 if(new Set(rows.map(r=>r.caseId)).size!==rows.length)throw Error('Invalid queue');
 return{rows,more:v.more};
}
export function supportCursor(p){
 if(p.size===0)return{p_after_at:null,p_after_id:null};
 if(p.size!==2)throw Error('Invalid cursor');
 return{p_after_at:timestamp(p.get('afterAt')),p_after_id:id(p.get('afterId'))};
}
export async function supportResponse(request,auth,enabled,invoke){
 const json=(body,status=200)=>Response.json({apiVersion:1,...body},{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff'}});
 if(!enabled||auth.state==='unavailable')return json({state:'unavailable'},503);
 if(auth.state!=='authenticated'||request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'unauthorized'},401);
 if(new URL(request.url).searchParams.size!==0)return json({state:'invalid_request'},400);
 let command=null;
 if(request.method==='POST'){
  if(!isSameOriginMutation(request))return json({state:'forbidden'},403);
  if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return json({state:'invalid_request'},415);
  const body=await readJsonBody(request,4096);if(!body.ok)return json({state:'invalid_request'},body.status);
  try{command=supportCommand(body.value);}catch{return json({state:'invalid_request'},400);}
 }else if(request.method!=='GET')return json({state:'invalid_request'},405);
 try{
  const {data,error}=await invoke(command);if(error)throw Error();
  if(command){
   if(data?.state==='limited')return json({state:'limited'},429);
   if(data?.state==='conflict')return json({state:'conflict'},409);
   if(data?.state!=='received'||id(data.accountId)!==id(auth.user.id))throw Error();
   const receipt=normalizeSupportReceipt(data);
   if(receipt.clientRequestId!==command.clientRequestId||receipt.topic!==command.topic)throw Error();
   return json({state:'received',accountId:id(auth.user.id),...receipt});
  }
  return json(normalizeSupportHistory(data,auth.user.id));
 }catch{return json({state:'unavailable'},503);}
}
export async function requestSupport({baseUrl,expectedUserId,accessToken,command,signal,fetchImpl=fetch}){
 const actor=id(expectedUserId),origin=resolveMobileApiBase(baseUrl,baseUrl);
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 const validated=command?supportCommand(command):null;
 const response=await fetchImpl(new URL('/api/account/support',origin).toString(),{method:validated?'POST':'GET',headers:{accept:'application/json','x-vetit-expected-user':actor,...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(validated?{'content-type':'application/json'}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(validated?{body:JSON.stringify(validated)}:{})});
 if(response.redirected)throw Error('Unexpected redirect');
 const payload=await response.json();if(payload.apiVersion!==1)throw Error('Invalid response');
 if(validated&&response.status===429&&payload.state==='limited')return{state:'limited'};
 if(!response.ok)throw Error('Request unconfirmed');
 if(!validated)return normalizeSupportHistory(payload,actor);
 if(payload.state!=='received'||id(payload.accountId)!==actor)throw Error('Invalid receipt');
 const result=normalizeSupportReceipt(payload);
 if(result.clientRequestId!==validated.clientRequestId||result.topic!==validated.topic)throw Error('Invalid receipt');
 return{state:'received',accountId:actor,...result};
}
const sameReceipt=(a,b)=>a.caseId===b.caseId&&a.clientRequestId===b.clientRequestId&&a.topic===b.topic&&a.createdAt===b.createdAt;
// In-memory idempotency only. Uncertain mutation requires fresh history before
// an explicit retry of the exact command. Background/account change hides data.
export function createSupportWorkspace({baseUrl,getIdentity,requestId,render,request=requestSupport,timeoutMs=10000}){
 let current=null,pending=null,owner=null,active=null,epoch=0,busy=false,disposed=false;
 function clear(){epoch++;active?.abort();active=null;current=null;pending=null;owner=null;busy=false;if(!disposed)render({phase:'idle'});}
 async function run(mutate){
  if(disposed||busy)return;
  const command=mutate?pending:null,expected=owner;
  if(mutate&&!command)return;
  current=null;busy=true;const generation=++epoch,controller=new AbortController();active=controller;let timer;
  const valid=()=>!disposed&&epoch===generation&&!controller.signal.aborted;
  render({phase:mutate?'submitting':'loading'});
  const identity=async()=>{const found=await getIdentity(controller.signal);if(!valid())throw Error();const account=id(found.userId);if(expected&&expected!==account)throw Error('Account changed');return{userId:account,accessToken:found.accessToken};};
  async function doWork(){
   const before=await identity();
   if(pending&&owner!==before.userId)throw Error('Owner changed');
   const options={baseUrl,expectedUserId:before.userId,signal:controller.signal};let receipt=null,limited=false;
   if(command){
    const result=await request({...options,accessToken:before.accessToken,command});
    if(!valid())throw Error();
    if(result.state==='limited')limited=true;
    else{
     if(result.state!=='received'||id(result.accountId)!==before.userId)throw Error();
     receipt=normalizeSupportReceipt(result);
     if(receipt.clientRequestId!==command.clientRequestId||receipt.topic!==command.topic)throw Error();
    }
   }
   const mid=await identity();if(mid.userId!==before.userId)throw Error();
   const history=normalizeSupportHistory(await request({...options,accessToken:mid.accessToken}),before.userId);
   const after=await identity();if(after.userId!==before.userId)throw Error();
   if(receipt&&!history.rows.some(row=>sameReceipt(row,receipt)))throw Error('Receipt mismatch');
   return{account:before.userId,history,limited};
  }
  try{
   const result=await Promise.race([doWork(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error());},timeoutMs);})]);
   if(valid()){
    owner=result.account;current=result.history;
    if(result.limited||pending&&current.rows.some(r=>r.clientRequestId===pending.clientRequestId&&r.topic===pending.topic))pending=null;
    render({phase:'ready',rows:current.rows,retry:Boolean(pending),limited:result.limited});
   }
  }catch{if(!disposed&&epoch===generation){current=null;render({phase:pending?'uncertain':'unavailable'});}}
  finally{clearTimeout(timer);if(epoch===generation){busy=false;active=null;}}
 }
 return{load:()=>run(false),submit:(topicValue,message,confirmed)=>{
  if(!current||busy||pending||!owner||confirmed!==true)return Promise.resolve();
  try{pending=supportCommand({clientRequestId:requestId(),topic:topicValue,message});}catch{return Promise.resolve();}
  return run(true);
 },retry:()=>current&&pending&&!busy?run(true):Promise.resolve(),clear,dispose(){disposed=true;clear();}};
}
export const supportCopy=language=>language==='hi'?{
 title:'सहायता अनुरोध',notice:'केवल टेस्ट के लिए। पासवर्ड, बैंक जानकारी, भुगतान कार्ड, चिकित्सा या अन्य संवेदनशील जानकारी न लिखें। यह आपातकालीन सेवा नहीं है।',topics:{order:'ऑर्डर',delivery:'डिलीवरी',payment:'भुगतान',appointment:'अपॉइंटमेंट',account:'खाता',listing:'लिस्टिंग',other:'अन्य'},message:'समस्या का संक्षिप्त विवरण (10–500 अक्षर)',submit:'अनुरोध भेजें',refresh:'स्थिति जाँचें',retry:'उसी अनुरोध को दोबारा भेजें',received:'समीक्षा के लिए दर्ज',empty:'कोई हालिया अनुरोध नहीं।',loading:'स्थिति जाँच रहे हैं…',sending:'अनुरोध भेज रहे हैं…',uncertain:'पुष्टि नहीं हुई। दोबारा भेजने से पहले स्थिति जाँचें।',unavailable:'सहायता अभी उपलब्ध नहीं है।',limited:'24 घंटे की टेस्ट सीमा पूरी हुई। बाद में फिर कोशिश करें।'
}:{title:'Support requests',notice:'Test intake only, not an emergency service. Do not include passwords, bank or card details, medical information or other sensitive data.',topics:{order:'Orders',delivery:'Delivery',payment:'Payment',appointment:'Appointments',account:'Account',listing:'Listing or seller',other:'Other'},message:'Brief description (10–500 characters)',submit:'Submit support request',refresh:'Check recent requests',retry:'Retry the same request',received:'Received for review — not resolved',empty:'No recent requests.',loading:'Checking recent requests…',sending:'Submitting request…',uncertain:'Request not confirmed. Check recent requests before trying again.',unavailable:'Support requests are unavailable. Check again.',limited:'The Test limit of five requests in 24 hours has been reached. Try again later.'};
