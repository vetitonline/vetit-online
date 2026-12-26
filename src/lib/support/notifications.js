import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
const id=v=>{if(typeof v!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v))throw Error('Invalid reference');return v.toLowerCase();};
const version=v=>{if(!Number.isInteger(v)||v<1||v>2147483647)throw Error('Invalid notification version');return v;};
const parseVersion=v=>{if(typeof v!=='string'||!/^[1-9]\d{0,9}$/.test(v))throw Error('Invalid notification version');return version(Number(v));};
const time=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Invalid date');return v;};
const statuses=['acknowledged','escalated','resolved'];
const initial=()=>({kind:'list',beforeAt:null,beforeCaseId:null,beforeVersion:null});
export function parseSupportNotificationQuery(p){
 if(p.getAll('view').length!==1)throw Error('Invalid view');
 if(p.get('view')==='inbox'){
  if(p.size===1)return initial();
  if(p.size!==4||['beforeAt','beforeCaseId','beforeVersion'].some(k=>p.getAll(k).length!==1))throw Error('Invalid cursor');
  return{kind:'list',beforeAt:time(p.get('beforeAt')),beforeCaseId:id(p.get('beforeCaseId')),beforeVersion:parseVersion(p.get('beforeVersion'))};
 }
 if(p.get('view')!=='event'||p.size!==3||p.getAll('caseId').length!==1||p.getAll('version').length!==1)throw Error('Invalid notification query');
 return{kind:'event',caseId:id(p.get('caseId')),version:parseVersion(p.get('version'))};
}
export function supportNotificationParams(q){
 let p;
 if(q.kind==='list'){
  p=new URLSearchParams({view:'inbox'});
  if(q.beforeAt!==null||q.beforeCaseId!==null||q.beforeVersion!==null){
   p.set('beforeAt',q.beforeAt);p.set('beforeCaseId',q.beforeCaseId);p.set('beforeVersion',String(q.beforeVersion));
  }
 }else if(q.kind==='event')p=new URLSearchParams({view:'event',caseId:q.caseId,version:String(q.version)});
 else throw Error('Invalid notification query');
 parseSupportNotificationQuery(p);return p;
}
export function supportNotificationReadCommand(v){
 if(!v||Object.keys(v).sort().join(',')!=='caseId,version')throw Error('Invalid read command');
 return{caseId:id(v.caseId),version:version(v.version)};
}
const item=v=>{
 if(!statuses.includes(v?.status))throw Error('Invalid notification status');
 const createdAt=time(v.createdAt),readAt=v.readAt===null?null:time(v.readAt);
 if(readAt!==null&&Date.parse(readAt)<Date.parse(createdAt))throw Error('Invalid read date');
 return{caseId:id(v.caseId),version:version(v.version),status:v.status,createdAt,readAt};
};
const key=v=>v.caseId+':'+v.version;
export function normalizeSupportNotifications(v,actor,q){
 if(v?.state!=='available'||id(v.accountId)!==id(actor))throw Error('Invalid notification account');
 if(q.kind==='event'){
  const row=item(v.item);if(key(row)!==key(q))throw Error('Invalid notification identity');
  return{kind:'event',state:'available',accountId:id(actor),item:row};
 }
 if(q.kind!=='list'||!Array.isArray(v.rows)||v.rows.length>20||typeof v.more!=='boolean'||v.more&&v.rows.length!==20)throw Error('Invalid notification page');
 const rows=v.rows.map(item);
 if(new Set(rows.map(key)).size!==rows.length||q.beforeCaseId&&rows.some(r=>r.caseId===q.beforeCaseId&&r.version===q.beforeVersion))throw Error('Invalid notification page');
 return{kind:'list',state:'available',accountId:id(actor),rows,more:v.more};
}
export function normalizeSupportNotificationReceipt(v,actor,command){
 if(v?.state!=='read'||id(v.accountId)!==id(actor))throw Error('Invalid read receipt');
 const row=item(v.item);if(key(row)!==key(command)||row.readAt===null)throw Error('Unconfirmed notification');
 return{state:'read',accountId:id(actor),item:row};
}
export async function supportNotificationsResponse(request,auth,enabled,invoke){
 const json=(body,status=200)=>Response.json({apiVersion:1,...body},{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
 if(!enabled||auth.state==='unavailable')return json({state:'unavailable'},503);
 if(auth.state!=='authenticated'||request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'unauthorized'},401);
 let action;
 if(request.method==='GET'){
  try{action=parseSupportNotificationQuery(new URL(request.url).searchParams);}catch{return json({state:'invalid_request'},400);}
 }else if(request.method==='POST'){
  if(new URL(request.url).searchParams.size)return json({state:'invalid_request'},400);
  if(!isSameOriginMutation(request))return json({state:'forbidden'},403);
  if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return json({state:'invalid_request'},415);
  const body=await readJsonBody(request,1024);if(!body.ok)return json({state:'invalid_request'},body.status);
  try{action={kind:'mark',...supportNotificationReadCommand(body.value)};}catch{return json({state:'invalid_request'},400);}
 }else return json({state:'invalid_request'},405);
 try{
  const {data,error}=await invoke(action);if(error)throw Error();
  if(['not_found','restricted'].includes(data?.state))return json({state:'not_found'},404);
  if(data?.state==='invalid_request')return json({state:'invalid_request'},400);
  return json(action.kind==='mark'?normalizeSupportNotificationReceipt(data,auth.user.id,action):normalizeSupportNotifications(data,auth.user.id,action));
 }catch{return json({state:'unavailable'},503);}
}
export async function requestSupportNotifications({baseUrl,expectedUserId,accessToken,query,command,signal,fetchImpl=fetch}){
 const actor=id(expectedUserId),origin=resolveMobileApiBase(baseUrl,baseUrl);
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 if(Boolean(query)===Boolean(command))throw Error('Expected exactly one operation');
 const url=new URL('/api/account/support-notifications',origin);
 const body=command?supportNotificationReadCommand(command):null;
 if(query)url.search=supportNotificationParams(query).toString();
 const response=await fetchImpl(url.toString(),{method:body?'POST':'GET',headers:{accept:'application/json','x-vetit-expected-user':actor,...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(body?{'content-type':'application/json'}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(body?{body:JSON.stringify(body)}:{})});
 if(!response.ok||response.redirected)throw Error('Notification unavailable');
 const data=await response.json();if(data.apiVersion!==1)throw Error('Invalid response');
 return body?normalizeSupportNotificationReceipt(data,actor,body):normalizeSupportNotifications(data,actor,query);
}
// A read marker never changes the case itself. Verify the exact immutable
// notification after a mark, then refresh the current page, not a recent-only list.
export function createSupportNotificationWorkspace({baseUrl,getIdentity,render,request=requestSupportNotifications,timeoutMs=10000}){
 let epoch=0,controller=null,disposed=false,owner=null,page=null,activeQuery=initial(),busy=false,uncertain=null;
 function clear(){epoch++;controller?.abort();controller=null;owner=null;page=null;activeQuery=initial();busy=false;uncertain=null;if(!disposed)render({phase:'idle'});}
 async function run(query,command=null,recheck=null){
  if(disposed||busy)return;
  const expected=owner,generation=++epoch;controller?.abort();const abort=new AbortController();controller=abort;page=null;uncertain=null;busy=true;let timer;
  const valid=()=>!disposed&&epoch===generation&&!abort.signal.aborted;
  render({phase:command?'marking':'loading'});
  async function work(){
   const before=await getIdentity(abort.signal),actor=id(before.userId);
   if(!valid()||expected&&expected!==actor)throw Error('Account changed');
   const options={baseUrl,expectedUserId:actor,signal:abort.signal};
   const verified=async()=>{const auth=await getIdentity(abort.signal);if(!valid()||id(auth.userId)!==actor)throw Error('Account changed');return{...options,accessToken:auth.accessToken};};
   let receipt=null,notice,observed=null;
   if(command)receipt=normalizeSupportNotificationReceipt(await request({...options,accessToken:before.accessToken,command}),actor,command);
   const check=command??recheck;
   if(check){
    const exact={kind:'event',...check};
    observed=normalizeSupportNotifications(await request({...await verified(),query:exact}),actor,exact).item;
    if(receipt&&(observed.readAt!==receipt.item.readAt||observed.status!==receipt.item.status||observed.createdAt!==receipt.item.createdAt))throw Error('Read receipt mismatch');
    if(receipt)notice='read';else notice=observed.readAt!==null?'read':'unread';
   }
   const data=normalizeSupportNotifications(await request({...(check?await verified():{...options,accessToken:before.accessToken}),query}),actor,query);
   if(observed){const row=data.rows.find(r=>key(r)===key(observed));if(row&&(row.readAt!==observed.readAt||row.status!==observed.status||row.createdAt!==observed.createdAt))throw Error('Inconsistent notification page');}
   await verified();return{actor,data,notice};
  }
  try{
   const out=await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error());},timeoutMs);})]);
   if(valid()){owner=out.actor;page=out.data;activeQuery=query;render({phase:'ready',page,...(out.notice?{notice:out.notice}:{})});}
  }catch{if(!disposed&&epoch===generation){page=null;if(command||recheck){uncertain={query,command:command??recheck};render({phase:'uncertain'});}else render({phase:'unavailable'});}}
  finally{clearTimeout(timer);if(epoch===generation){controller=null;busy=false;}}
 }
 return{
  newest:()=>run(initial()),
  older:()=>{if(!page?.more)return Promise.resolve();const last=page.rows.at(-1);return run({kind:'list',beforeAt:last.createdAt,beforeCaseId:last.caseId,beforeVersion:last.version});},
  markRead:(caseId,eventVersion)=>{
   if(busy||!owner||!page?.rows.some(r=>r.caseId===caseId&&r.version===eventVersion&&r.readAt===null))return Promise.resolve();
   return run(activeQuery,{caseId,version:eventVersion});
  },
  recheck:()=>uncertain?run(uncertain.query,null,uncertain.command):Promise.resolve(),
  clear,dispose(){disposed=true;clear();}
 };
}
export const supportNotificationCopy=language=>language==='hi'?{
 title:'सहायता सूचनाएँ',notice:'केवल ऐप में सहायता अपडेट। ईमेल, एसएमएस और पुश वितरण चालू नहीं हैं।',loading:'सूचनाएँ जाँच रहे हैं…',marking:'पढ़ी गई स्थिति दर्ज कर रहे हैं…',unavailable:'सूचनाएँ उपलब्ध नहीं हैं।',uncertain:'पढ़ी गई स्थिति की पुष्टि नहीं हुई। फिर जाँचें।',confirmed:'पढ़ी गई स्थिति की पुष्टि हुई।',unconfirmed:'सूचना अभी अपठित है।',empty:'कोई सहायता सूचना नहीं।',unread:'अपठित',read:'पढ़ी गई',mark:'पढ़ा हुआ दर्ज करें',open:'अनुरोध की बातचीत देखें',newest:'नई सूचनाएँ',older:'पुरानी सूचनाएँ',recheck:'पढ़ी गई स्थिति जाँचें',back:'सहायता पर लौटें'
}:{
 title:'Support notifications',notice:'In-app support updates only. Email, SMS and push delivery are not enabled.',loading:'Checking notifications…',marking:'Marking notification as read…',unavailable:'Notifications are unavailable.',uncertain:'Read status not confirmed. Check the notification again.',confirmed:'Read status confirmed.',unconfirmed:'The notification is still unread.',empty:'No support notifications.',unread:'Unread',read:'Read',mark:'Mark as read',open:'View case conversation',newest:'Newest notifications',older:'Older notifications',recheck:'Check read status',back:'Back to support requests'
};
