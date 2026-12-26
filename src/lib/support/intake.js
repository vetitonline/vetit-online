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
export const supportTransitions=state=>['received','reopened'].includes(state)?['acknowledged','escalated']:state==='acknowledged'?['escalated','resolved']:state==='escalated'?['resolved']:state==='customer_replied'?['acknowledged','escalated','resolved']:[];
export const supportFollowupAllowed=state=>['acknowledged','escalated','resolved'].includes(state);
export const supportCustomerUpdate=state=>['customer_replied','reopened'].includes(state);
const version=v=>{if(!Number.isInteger(v)||v<0||v>=2147483647)throw Error('Invalid case version');return v;};
export function supportFollowupCommand(v){
 if(!v||Object.keys(v).sort().join(',')!=='action,caseId,expectedVersion,message'||v.action!=='followup'||version(v.expectedVersion)<1)throw Error('Invalid follow-up');
 return{action:'followup',caseId:id(v.caseId),expectedVersion:v.expectedVersion,message:note(v.message)};
}
const normalizeCommand=v=>v?.action==='followup'?supportFollowupCommand(v):supportCommand(v);
export function normalizeSupportFollowupReceipt(v,actor,command){
 if(v?.state!=='updated'||id(v.accountId)!==id(actor)||id(v.caseId)!==command.caseId||version(v.caseVersion)!==command.expectedVersion+1||!supportCustomerUpdate(v.caseStatus))throw Error('Invalid follow-up receipt');
 const progress=normalizeSupportProgress(v);
 if(progress.latestUpdate?.message!==command.message)throw Error('Invalid follow-up receipt');
 return{state:'updated',accountId:id(actor),caseId:command.caseId,caseVersion:v.caseVersion,...progress};
}
function normalizeSupportProgress(v,staff=false){
 const status=v?.caseStatus;
 if(status==='received'&&v.latestUpdate===null)return{caseStatus:status,latestUpdate:null};
 if(!['acknowledged','escalated','resolved','customer_replied','reopened'].includes(status)||!v.latestUpdate)throw Error('Invalid case progress');
 const update={updatedAt:timestamp(v.latestUpdate.updatedAt),message:note(v.latestUpdate.message)};
 return{caseStatus:status,latestUpdate:staff?{...update,eventId:id(v.latestUpdate.eventId)}:update};
}
export function normalizeSupportCase(v){
 const progress=normalizeSupportProgress(v),caseVersion=version(v.caseVersion);
 if((caseVersion===0)!==(progress.caseStatus==='received'))throw Error('Invalid case version');
 return{...normalizeSupportReceipt(v),caseVersion,...progress};
}
export function normalizeSupportHistory(v,actor){
 if(v?.state!=='available'||id(v.accountId)!==id(actor)||!Array.isArray(v.rows)||v.rows.length>20)throw Error('Invalid history');
 const rows=v.rows.map(normalizeSupportCase);
 if(new Set(rows.map(r=>r.caseId)).size!==rows.length||new Set(rows.map(r=>r.clientRequestId)).size!==rows.length)throw Error('Invalid history');
 return{state:'available',accountId:id(actor),rows};
}
export const SUPPORT_QUEUE_VIEWS=Object.freeze(['active','mine','unassigned','escalated','resolved']);
export function normalizeSupportAssignment(v){
 if(!v||!['unassigned','mine','other'].includes(v.ownership)||!Number.isInteger(v.version)||v.version<0||v.version>2147483647||v.version===0&&v.ownership!=='unassigned')throw Error('Invalid assignment');
 return{version:v.version,ownership:v.ownership};
}
export const supportAssignmentLabel=a=>a.ownership==='mine'?'Assigned to you':a.ownership==='other'?'Assigned to another staff member':'Unassigned';
export function supportAssignmentAction(assignment,status,ownCase,supervisor){
 if(ownCase||assignment.version>=2147483647)return null;
 if(assignment.ownership==='mine')return 'release';
 if(assignment.ownership==='other')return supervisor?'supervisor_release':null;
 return status==='resolved'?null:'claim';
}
const assignmentVersion=(raw,min=0,max=2147483647)=>{
 if(typeof raw!=='string'||!/^(0|[1-9]\d{0,9})$/.test(raw)||Number(raw)<min||Number(raw)>max)throw Error('Invalid assignment version');
 return Number(raw);
};
export async function reviewSupportAssignmentForm(request,auth,enabled,readBody,invoke){
 const result=(status,state)=>({status,state});
 if(!enabled||auth.state==='unavailable')return result(503,'unavailable');
 if(auth.state!=='authenticated'||![true,'true'].includes(auth.user.app_metadata?.vetit_admin))return result(403,'restricted');
 if(request.method!=='POST'||!isSameOriginMutation(request,{allowBearer:false}))return result(403,'restricted');
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(415,'invalid_request');
 let args;
 try{
  if(new URL(request.url).searchParams.size)throw Error();
  const body=new URLSearchParams(await readBody(request,8192));
  if(body.size!==6||[...body.keys()].sort().join(',')!=='action,caseId,confirmed,expectedActor,expectedAssignmentVersion,reason'||body.get('confirmed')!=='yes')throw Error();
  if(body.get('expectedActor')!==auth.user.id)return result(401,'restricted');
  const action=body.get('action'),rawReason=body.get('reason');
  if(!['claim','release','supervisor_release'].includes(action))throw Error();
  if(action==='supervisor_release'&&![true,'true'].includes(auth.user.app_metadata?.vetit_support_supervisor))return result(403,'restricted');
  if(action!=='supervisor_release'&&rawReason!=='')throw Error();
  args={p_case_id:id(body.get('caseId')),p_expected_assignment_version:assignmentVersion(body.get('expectedAssignmentVersion'),0,2147483646),p_action:action,p_reason:action==='supervisor_release'?note(rawReason):null};
 }catch{return result(400,'invalid_request');}
 try{
  const {data,error}=await invoke(args);
  if(error)return result(503,'unavailable');
  if(data?.state==='restricted')return result(403,'restricted');
  if(data?.state==='not_found')return result(404,'not_found');
  if(['stale','assigned','invalid_transition'].includes(data?.state))return result(409,data.state);
  const a=normalizeSupportAssignment(data?.assignment);
  if(data?.state!=='updated'||id(data.caseId)!==args.p_case_id||id(data.actorId)!==id(auth.user.id)||data.previousVersion!==args.p_expected_assignment_version||data.action!==args.p_action||a.version!==args.p_expected_assignment_version+1||a.ownership!==(args.p_action==='claim'?'mine':'unassigned'))throw Error();
  return{...result(200,'updated'),caseId:args.p_case_id};
 }catch{return result(503,'unavailable');}
}
export function normalizeSupportQueue(v){
 if(v?.state!=='available'||!Array.isArray(v.rows)||v.rows.length>25||typeof v.more!=='boolean'||v.more&&v.rows.length!==25)throw Error('Invalid queue');
 const rows=v.rows.map(r=>({caseId:id(r.caseId),accountId:id(r.accountId),topic:topic(r.topic),message:note(r.message),createdAt:timestamp(r.createdAt),assignment:normalizeSupportAssignment(r.assignment),...normalizeSupportProgress(r,true)}));
 if(new Set(rows.map(r=>r.caseId)).size!==rows.length)throw Error('Invalid queue');
 return{rows,more:v.more};
}
export function supportCursor(p){
 const view=p.get('view')??'active';
 if(!SUPPORT_QUEUE_VIEWS.includes(view)||p.getAll('view').length>1)throw Error('Invalid view');
 const count=p.size-(p.has('view')?1:0);
 if(count===0)return{p_after_at:null,p_after_id:null,p_view:view};
 if(count!==2||p.getAll('afterAt').length!==1||p.getAll('afterId').length!==1)throw Error('Invalid cursor');
 return{p_after_at:timestamp(p.get('afterAt')),p_after_id:id(p.get('afterId')),p_view:view};
}
// Same-origin staff form; authenticated actor must match the rendered form.
export async function reviewSupportForm(request,auth,enabled,readBody,invoke){
 const result=(status,state)=>({status,state});
 if(!enabled||auth.state==='unavailable')return result(503,'unavailable');
 if(auth.state!=='authenticated'||![true,'true'].includes(auth.user.app_metadata?.vetit_admin))return result(403,'restricted');
 if(request.method!=='POST'||!isSameOriginMutation(request,{allowBearer:false}))return result(403,'restricted');
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(415,'invalid_request');
 let args;
 try{
  if(new URL(request.url).searchParams.size)throw Error();
  const body=new URLSearchParams(await readBody(request,8192));
  if(body.size!==7||[...body.keys()].sort().join(',')!=='assignmentVersion,caseId,confirmed,expectedActor,message,previousEventId,status'||body.get('confirmed')!=='yes')throw Error();
  if(body.get('expectedActor')!==auth.user.id)return result(401,'restricted');
  const status=body.get('status');if(!['acknowledged','escalated','resolved'].includes(status))throw Error();
  args={p_case_id:id(body.get('caseId')),p_previous_event_id:body.get('previousEventId')===''?null:id(body.get('previousEventId')),p_status:status,p_message:note(body.get('message')),p_assignment_version:assignmentVersion(body.get('assignmentVersion'),1)};
 }catch{return result(400,'invalid_request');}
 try{
  const {data,error}=await invoke(args);
  if(error)return result(503,'unavailable');
  if(data?.state==='restricted')return result(403,'restricted');
  if(data?.state==='not_found')return result(404,'not_found');
  if(['stale','invalid_transition','assignment_required','assigned_elsewhere'].includes(data?.state))return result(409,data.state);
  if(data?.state!=='updated'||id(data.caseId)!==args.p_case_id||data.assignmentVersion!==args.p_assignment_version||(data.previousEventId===null?null:id(data.previousEventId))!==args.p_previous_event_id)throw Error();
  const progress=normalizeSupportProgress(data,true);
  if(progress.caseStatus!==args.p_status||progress.latestUpdate?.message!==args.p_message||progress.latestUpdate?.eventId===args.p_previous_event_id)throw Error();
  return {...result(200,'updated'),view:args.p_status==='resolved'?'resolved':'active'};
 }catch{return result(503,'unavailable');}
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
  try{command=normalizeCommand(body.value);}catch{return json({state:'invalid_request'},400);}
 }else if(request.method!=='GET')return json({state:'invalid_request'},405);
 try{
  const {data,error}=await invoke(command);if(error)throw Error();
  if(command){
   if(data?.state==='limited')return json({state:'limited'},429);
   if(['conflict','stale','invalid_transition'].includes(data?.state))return json({state:data.state},409);
   if(command.action==='followup'){
    if(['not_found','restricted'].includes(data?.state))return json({state:'not_found'},404);
    return json(normalizeSupportFollowupReceipt(data,auth.user.id,command));
   }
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
 const validated=command?normalizeCommand(command):null;
 const response=await fetchImpl(new URL('/api/account/support',origin).toString(),{method:validated?'POST':'GET',headers:{accept:'application/json','x-vetit-expected-user':actor,...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(validated?{'content-type':'application/json'}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(validated?{body:JSON.stringify(validated)}:{})});
 if(response.redirected)throw Error('Unexpected redirect');
 const payload=await response.json();if(payload.apiVersion!==1)throw Error('Invalid response');
 if(validated&&response.status===429&&payload.state==='limited')return{state:'limited'};
 if(!response.ok)throw Error('Request unconfirmed');
 if(!validated)return normalizeSupportHistory(payload,actor);
 if(validated.action==='followup')return normalizeSupportFollowupReceipt(payload,actor,validated);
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
   const options={baseUrl,expectedUserId:before.userId,signal:controller.signal};let receipt=null,followed=null,limited=false;
   if(command){
    const result=await request({...options,accessToken:before.accessToken,command});
    if(!valid())throw Error();
    if(result.state==='limited')limited=true;
    else if(command.action==='followup')followed=normalizeSupportFollowupReceipt(result,before.userId,command);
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
   if(followed&&!history.rows.some(row=>row.caseId===followed.caseId&&row.caseVersion===followed.caseVersion&&row.caseStatus===followed.caseStatus&&row.latestUpdate?.message===followed.latestUpdate.message&&row.latestUpdate.updatedAt===followed.latestUpdate.updatedAt))throw Error('Follow-up mismatch');
   return{account:before.userId,history,limited};
  }
  try{
   const result=await Promise.race([doWork(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error());},timeoutMs);})]);
   if(valid()){
    owner=result.account;current=result.history;
    if(result.limited)pending=null;
    else if(pending?.action==='followup'){
     const observed=current.rows.find(r=>r.caseId===pending.caseId);
     // A different current generation precludes a retry. The refreshed
     // history is authoritative, not a claim that an ambiguous send succeeded.
     if(!observed||observed.caseVersion!==pending.expectedVersion||!supportFollowupAllowed(observed.caseStatus))pending=null;
    }else if(pending&&current.rows.some(r=>r.clientRequestId===pending.clientRequestId&&r.topic===pending.topic))pending=null;
    render({phase:'ready',rows:current.rows,retry:Boolean(pending),limited:result.limited});
   }
  }catch{if(!disposed&&epoch===generation){current=null;render({phase:pending?'uncertain':'unavailable'});}}
  finally{clearTimeout(timer);if(epoch===generation){busy=false;active=null;}}
 }
 return{load:()=>run(false),submit:(topicValue,message,confirmed)=>{
  if(!current||busy||pending||!owner||confirmed!==true)return Promise.resolve();
  try{pending=supportCommand({clientRequestId:requestId(),topic:topicValue,message});}catch{return Promise.resolve();}
  return run(true);
 },followup:(caseId,message,confirmed)=>{
  if(!current||busy||pending||!owner||confirmed!==true)return Promise.resolve();
  const row=current.rows.find(r=>r.caseId===caseId);
  if(!row||!supportFollowupAllowed(row.caseStatus))return Promise.resolve();
  try{pending=supportFollowupCommand({action:'followup',caseId,expectedVersion:row.caseVersion,message});}catch{return Promise.resolve();}
  return run(true);
 },retry:()=>current&&pending&&!busy?run(true):Promise.resolve(),clear,dispose(){disposed=true;clear();}};
}
export const supportCopy=language=>language==='hi'?{
 title:'सहायता अनुरोध',notice:'केवल टेस्ट के लिए। पासवर्ड, बैंक जानकारी, भुगतान कार्ड, चिकित्सा या अन्य संवेदनशील जानकारी न लिखें। यह आपातकालीन सेवा नहीं है।',topics:{order:'ऑर्डर',delivery:'डिलीवरी',payment:'भुगतान',appointment:'अपॉइंटमेंट',account:'खाता',listing:'लिस्टिंग',other:'अन्य'},message:'समस्या का संक्षिप्त विवरण (10–500 अक्षर)',submit:'अनुरोध भेजें',refresh:'स्थिति जाँचें',retry:'उसी अनुरोध को दोबारा भेजें',received:'समीक्षा के लिए दर्ज',statuses:{received:'समीक्षा के लिए दर्ज',acknowledged:'सहायता टीम ने स्वीकार किया',escalated:'आगे की समीक्षा के लिए भेजा गया',resolved:'सहायता टीम ने हल के रूप में चिह्नित किया',customer_replied:'आपका उत्तर प्राप्त हुआ',reopened:'अनुरोध फिर खोला गया'},followup:'उत्तर भेजें',reopen:'अनुरोध फिर खोलें',chooseFollowup:'इस अनुरोध का उत्तर दें',chooseReopen:'इस अनुरोध को फिर खोलने के लिए चुनें',customerUpdate:'आपका नवीनतम उत्तर',staffUpdate:'सहायता टीम का अपडेट',empty:'कोई हालिया अनुरोध नहीं।',loading:'स्थिति जाँच रहे हैं…',sending:'अनुरोध भेज रहे हैं…',uncertain:'पुष्टि नहीं हुई। दोबारा भेजने से पहले स्थिति जाँचें।',unavailable:'सहायता अभी उपलब्ध नहीं है।',limited:'24 घंटे की टेस्ट सीमा पूरी हुई। बाद में फिर कोशिश करें।'
}:{title:'Support requests',notice:'Test intake only, not an emergency service. Do not include passwords, bank or card details, medical information or other sensitive data.',topics:{order:'Orders',delivery:'Delivery',payment:'Payment',appointment:'Appointments',account:'Account',listing:'Listing or seller',other:'Other'},message:'Brief description (10–500 characters)',submit:'Submit support request',refresh:'Check recent requests',retry:'Retry the same request',received:'Received for review — not resolved',statuses:{received:'Received for review — not resolved',acknowledged:'Acknowledged by support',escalated:'Referred for further review',resolved:'Marked resolved by support',customer_replied:'Customer follow-up received',reopened:'Reopened — awaiting review'},followup:'Send follow-up',reopen:'Reopen case',chooseFollowup:'Reply to this case',chooseReopen:'Select case to reopen',customerUpdate:'Your latest reply',staffUpdate:'Support update',empty:'No recent requests.',loading:'Checking recent requests…',sending:'Submitting request…',uncertain:'Request not confirmed. Check recent requests before trying again.',unavailable:'Support requests are unavailable. Check again.',limited:'The Test limit for new requests or follow-ups in 24 hours has been reached. Try again later.'};
