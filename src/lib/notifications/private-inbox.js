import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
export const inboxId=v=>{if(typeof v!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v))throw Error('Invalid reference');return v.toLowerCase();};
export const inboxTime=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Invalid date');return v;};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const immutable=row=>{const {readAt,...fields}=row;return fields;};
// One signed, no-store, account-bound transport and lifecycle for distinct
// validated inbox contracts. No automatic read mutation or outbound delivery.
export function createPrivateInbox({path,parseQuery,params,readCommand,normalize,receipt,initial,next,key}){
 async function response(request,auth,enabled,invoke){
  const json=(body,status=200)=>Response.json({apiVersion:1,...body},{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
  if(!enabled||auth.state==='unavailable')return json({state:'unavailable'},503);
  if(auth.state!=='authenticated'||request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'unauthorized'},401);
  let action;
  if(request.method==='GET'){
   try{action=parseQuery(new URL(request.url).searchParams);}catch{return json({state:'invalid_request'},400);}
  }else if(request.method==='POST'){
   if(new URL(request.url).searchParams.size)return json({state:'invalid_request'},400);
   if(!isSameOriginMutation(request))return json({state:'forbidden'},403);
   if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return json({state:'invalid_request'},415);
   const body=await readJsonBody(request,1024);if(!body.ok)return json({state:'invalid_request'},body.status);
   try{action={kind:'mark',...readCommand(body.value)};}catch{return json({state:'invalid_request'},400);}
  }else return json({state:'invalid_request'},405);
  try{
   const {data,error}=await invoke(action);if(error)throw Error();
   if(['not_found','restricted'].includes(data?.state))return json({state:'not_found'},404);
   if(data?.state==='invalid_request')return json({state:'invalid_request'},400);
   return json(action.kind==='mark'?receipt(data,auth.user.id,action):normalize(data,auth.user.id,action));
  }catch{return json({state:'unavailable'},503);}
 }
 async function request({baseUrl,expectedUserId,accessToken,query,command,signal,fetchImpl=fetch}){
  const actor=inboxId(expectedUserId),origin=resolveMobileApiBase(baseUrl,baseUrl);
  if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
  if(Boolean(query)===Boolean(command))throw Error('Expected exactly one operation');
  const url=new URL(path,origin);const body=command?readCommand(command):null;
  if(query)url.search=params(query).toString();
  const res=await fetchImpl(url.toString(),{method:body?'POST':'GET',headers:{accept:'application/json','x-vetit-expected-user':actor,...(accessToken?{authorization:'Bearer '+accessToken}:{}),...(body?{'content-type':'application/json'}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,...(body?{body:JSON.stringify(body)}:{})});
  if(!res.ok||res.redirected)throw Error('Notification unavailable');
  const data=await res.json();if(data.apiVersion!==1)throw Error('Invalid response');
  return body?receipt(data,actor,body):normalize(data,actor,query);
 }
 function workspace({baseUrl,getIdentity,render,request:send=request,timeoutMs=10000}){
  let epoch=0,controller=null,disposed=false,owner=null,page=null,activeQuery=initial(),busy=false,uncertain=null;
  function clear(){epoch++;controller?.abort();controller=null;owner=null;page=null;activeQuery=initial();busy=false;uncertain=null;if(!disposed)render({phase:'idle'});}
  async function run(query,command=null,recheck=null,prior=null){
   if(disposed||busy)return;
   const expected=owner,generation=++epoch;controller?.abort();const abort=new AbortController();controller=abort;page=null;uncertain=null;busy=true;let timer;
   const valid=()=>!disposed&&epoch===generation&&!abort.signal.aborted;
   render({phase:command?'marking':'loading'});
   async function work(){
    const before=await getIdentity(abort.signal),actor=inboxId(before.userId);
    if(!valid()||expected&&expected!==actor)throw Error('Account changed');
    const options={baseUrl,expectedUserId:actor,signal:abort.signal};
    const verified=async()=>{const auth=await getIdentity(abort.signal);if(!valid()||inboxId(auth.userId)!==actor)throw Error('Account changed');return{...options,accessToken:auth.accessToken};};
    let accepted=null,notice,observed=null;
    if(command){
     accepted=receipt(await send({...options,accessToken:before.accessToken,command}),actor,command);
     if(prior&&!same(immutable(prior),immutable(accepted.item)))throw Error('Notification identity changed');
    }
    const check=command??recheck;
    if(check){
     const exact={kind:'event',...check};
     observed=normalize(await send({...await verified(),query:exact}),actor,exact).item;
     if(prior&&!same(immutable(prior),immutable(observed)))throw Error('Notification identity changed');
     if(accepted&&!same(observed,accepted.item))throw Error('Read receipt mismatch');
     notice=observed.readAt!==null?'read':'unread';
    }
    const data=normalize(await send({...(check?await verified():{...options,accessToken:before.accessToken}),query}),actor,query);
    if(observed){const row=data.rows.find(r=>key(r)===key(observed));if(row&&!same(row,observed))throw Error('Inconsistent notification page');}
    await verified();return{actor,data,notice};
   }
   try{
    const out=await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(Error());},timeoutMs);})]);
    if(valid()){owner=out.actor;page=out.data;activeQuery=query;render({phase:'ready',page,...(out.notice?{notice:out.notice}:{})});}
   }catch{if(!disposed&&epoch===generation){page=null;if(command||recheck){uncertain={query,command:command??recheck,prior};render({phase:'uncertain'});}else render({phase:'unavailable'});}}
   finally{clearTimeout(timer);if(epoch===generation){controller=null;busy=false;}}
  }
  return{
   newest:()=>run(initial()),
   older:()=>!page?.more?Promise.resolve():run(next(page.rows.at(-1))),
   markRead:value=>{
    let command;try{command=readCommand(value);}catch{return Promise.resolve();}
    if(busy||!owner)return Promise.resolve();
    const prior=page?.rows.find(r=>key(r)===key(command)&&r.readAt===null);
    if(!prior)return Promise.resolve();
    return run(activeQuery,command,null,prior);
   },
   recheck:()=>uncertain?run(uncertain.query,null,uncertain.command,uncertain.prior):Promise.resolve(),
   clear,dispose(){disposed=true;clear();}
  };
 }
 return{response,request,workspace};
}
