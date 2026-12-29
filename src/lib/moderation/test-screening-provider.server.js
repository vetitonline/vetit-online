// SERVER ONLY. Explicitly configured Test pilot, not a public API or scheduler.
// The gateway must independently evaluate real evidence. This transport cannot
// certify legal compliance or content, and never fabricates a passed result.
import {assertTestSupabaseUrl} from '../supabase/test-endpoints.js';
import {screenModerationCase} from './worker.server.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH=/^[0-9a-f]{64}$/;
const STATES=new Set(['passed','failed','uncertain','unavailable']);
const CHECKS=['content','legal'];
const MAX_RECEIPT_BYTES=8192;
const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const uuid=v=>typeof v==='string'&&UUID.test(v);
const fail=()=>{throw new Error('Invalid or unapproved Test screening configuration.');};

function secureOrigin(value){
  if(typeof value!=='string')fail();
  let url;
  try{url=new URL(value);}catch{fail();}
  // Only a pre-approved public HTTPS gateway; never an application or local URL.
  if(url.protocol!=='https:'||url.origin!==value||url.port||
    !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(url.hostname)||
    /(?:^|\.)(?:localhost|local|internal|test|invalid|example|vetit\.online|supabase\.co|vercel\.app)$/i.test(url.hostname))fail();
  return url.origin;
}

function configureGateway(config){
  if(!object(config)||config.enabled!==true||
    typeof config.issuer!=='string'||!/^test_[a-z0-9_-]{1,64}$/.test(config.issuer)||
    !object(config.checks)||Object.keys(config.checks).length!==CHECKS.length||
    !CHECKS.every(check=>own(config.checks,check)))fail();
  const origin=secureOrigin(config.approvedOrigin);
  const endpoints={};
  for(const check of CHECKS){
    const c=config.checks[check];
    if(!object(c)||typeof c.path!=='string'||!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(c.path)||
      c.path.length>120||typeof c.token!=='string'||c.token.length<16||c.token.length>4096||!/^[\x21-\x7e]+$/.test(c.token))fail();
    const url=new URL(c.path,origin);
    if(url.origin!==origin)fail();
    endpoints[check]={url:url.href,token:c.token};
  }
  if(endpoints.content.url===endpoints.legal.url)fail();
  return {issuer:config.issuer,endpoints};
}

function expectedSeller(target){
  if(!object(target)||![target.caseId,target.businessId,target.policyId].every(uuid)||
    typeof target.revision!=='string'||!HASH.test(target.revision)||
    typeof target.policyVersion!=='string'||!/^TEST-PILOT-[A-Z0-9-]+-v[0-9]+$/.test(target.policyVersion)||
    target.policyVersion.length>100)fail();
  return {caseId:target.caseId,businessId:target.businessId,policyId:target.policyId,
    revision:target.revision,policyVersion:target.policyVersion};
}

function matchingContext(context,target){
  return object(context)&&['caseId','businessId','policyId','revision','policyVersion'].every(k=>context[k]===target[k])&&
    context.kind==='seller'&&context.subjectId===target.businessId&&context.market==='IN'&&
    context.classification==='ordinary'&&context.requiresCredentials===false&&
    Number.isSafeInteger(context.version)&&context.version>0&&
    Array.isArray(context.images)&&context.images.length===0&&
    typeof context.text==='string'&&context.text.trim().length>0&&context.text.length<=10000;
}

async function readReceipt(response){
  if(!response.ok||response.redirected||
    !/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get('content-type')??'')||
    !response.body)throw new Error('Receipt unavailable.');
  const declared=response.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_RECEIPT_BYTES))throw new Error('Receipt unavailable.');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0,text='';
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>MAX_RECEIPT_BYTES)throw new Error('Receipt unavailable.');
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}

function provider(check,endpoint,target,fetchImpl){
  return {screen:async(input,{signal}={})=>{
    const unavailable={status:'unavailable',revision:target.revision};
    if(!object(input)||input.check!==check||!uuid(input.requestId)||
      !['caseId','businessId','policyId','revision','policyVersion'].every(k=>input[k]===target[k])||
      input.kind!=='seller'||input.subjectId!==target.businessId||input.market!=='IN'||
      (check==='content'&&(typeof input.text!=='string'||input.text.trim().length===0||input.text.length>10000)))return unavailable;
    // Legal provider must resolve the authorised evidence independently. It never
    // receives credentials, email/phone, or seller documents through this adapter.
    const binding={requestId:input.requestId,check,caseId:target.caseId,subjectId:input.subjectId,
      businessId:target.businessId,kind:'seller',market:'IN',policyId:target.policyId,
      policyVersion:target.policyVersion,revision:target.revision};
    try{
      const response=await fetchImpl(endpoint.url,{method:'POST',redirect:'error',cache:'no-store',
        credentials:'omit',signal,headers:{'content-type':'application/json','accept':'application/json',
          authorization:'Bearer '+endpoint.token},
        body:JSON.stringify({protocolVersion:1,...binding,...(check==='content'?{text:input.text}:{})})});
      const receipt=await readReceipt(response);
      if(!object(receipt)||receipt.protocolVersion!==1||
        !Object.entries(binding).every(([key,value])=>receipt[key]===value)||
        !STATES.has(receipt.status)||
        typeof receipt.evidenceRef!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(receipt.evidenceRef)||
        typeof receipt.validUntil!=='string')return unavailable;
      const expiry=Date.parse(receipt.validUntil),now=Date.now();
      if(!Number.isFinite(expiry)||expiry<=now||expiry>now+24*60*60*1000)return unavailable;
      return {status:receipt.status,revision:target.revision,validUntil:new Date(expiry).toISOString()};
    }catch{return unavailable;}
  }};
}

/** This pilot is limited to an explicit, unchanged ordinary seller case in
 * the isolated Vetit Test database. No provider selection is implicit; the
 * caller must obtain approval for the actual gateway and supply its secrets
 * through server-side configuration. No auto approval or publication RPC. */
export async function runTestSellerScreening({projectUrl,client,target,config,fetchImpl=fetch}={}){
  assertTestSupabaseUrl(projectUrl);
  if(!client||client.supabaseUrl!==projectUrl||typeof client.rpc!=='function'||typeof fetchImpl!=='function')fail();
  const expected=expectedSeller(target);
  const {issuer,endpoints}=configureGateway(config);
  const providers=Object.fromEntries(CHECKS.map(check=>[check,provider(check,endpoints[check],expected,fetchImpl)]));
  const guard={rpc:async(name,args)=>{
    if(args.p_case!==expected.caseId)fail();
    if(name==='moderation_screening_context'){
      const r=await client.rpc(name,args);
      if(!r.error&&!matchingContext(r.data,expected))fail();
      return r;
    }
    if(name!=='moderation_attest'||!CHECKS.includes(args.p_check)||
      args.p_policy!==expected.policyId||args.p_revision!==expected.revision||args.p_issuer!==issuer||
      !uuid(args.p_request)||!STATES.has(args.p_status))fail();
    return client.rpc(name,args);
  }};
  return screenModerationCase(guard,expected.caseId,{providers,issuer,attemptAutomaticApproval:false});
}
