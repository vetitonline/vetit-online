// Disposable loopback Request router only, never a hosted/live route. A trusted
// server must supply authentication, approved charge authority and locked policy backend.
import {createHash} from 'node:crypto';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {validPolicyUuid as uuid} from '../commerce/product-return-policy.js';
import {payablePrepareCommand,payablePrepareReceipt} from '../commerce/payable-prepare.js';
import {payablePolicyReview} from '../commerce/payable-policy-consent.js';
import {checkoutAttemptCommand,checkoutAttemptReceipt} from '../commerce/checkout-attempt-status.js';
import {createTestPayablePolicyHandler} from './payable-policy-api.server.js';
const reply=(state,status,payload={})=>Response.json({apiVersion:1,state,...payload},{status,headers:{'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
function loopbackOrigin(input){try{const u=new URL(input);return ['127.0.0.1','[::1]','localhost'].includes(u.hostname)&&['http:','https:'].includes(u.protocol)&&input===u.origin?u.origin:null;}catch{return null;}}
export function createTestPayableCheckoutRouter({enabled=false,databaseMode,environment,supabaseUrl,apiOrigin,authenticate,chargeAuthority,policyAcceptance,attemptStatus}={}){
 const origin=loopbackOrigin(apiOrigin),ready=enabled===true&&databaseMode==='disposable-test'&&environment==='test'&&supabaseUrl===TEST_SUPABASE_ORIGIN&&origin!==null&&typeof authenticate==='function'&&typeof chargeAuthority?.review==='function'&&typeof policyAcceptance?.review==='function'&&typeof policyAcceptance?.accept==='function';
 const policy=createTestPayablePolicyHandler({enabled:ready,databaseMode,environment,supabaseUrl,authenticate,backend:policyAcceptance});
 return async request=>{
  if(!ready)return reply('unavailable',503);
  const url=new URL(request.url);if(url.origin!==origin||!['/api/checkout/payable-prepare','/api/checkout/payable-policy','/api/checkout/attempt-status'].includes(url.pathname))return reply('not_found',404);
  if(request.method!=='POST')return reply('invalid_request',405);
  if(url.search)return reply('invalid_request',400);
  if(url.pathname==='/api/checkout/payable-policy')return policy(request);
  if(!isSameOriginMutation(request))return reply('forbidden',403);
  if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')return reply('invalid_request',415);
  let auth;try{auth=await authenticate(request);}catch{return reply('unavailable',503);}
  if(auth?.state==='unavailable')return reply('unavailable',503);
  if(auth?.state!=='authenticated'||!uuid(auth.user?.id)||auth.user.is_anonymous!==false||request.headers.get('x-vetit-expected-user')!==auth.user.id)return reply('unauthorized',401);
  const body=await readJsonBody(request,2048);if(!body.ok)return reply('invalid_request',body.status);
  if(url.pathname==='/api/checkout/attempt-status'){
   if(typeof attemptStatus?.read!=='function')return reply('unavailable',503);
   let command;try{command=checkoutAttemptCommand(body.value);}catch{return reply('invalid_request',400);}
   try{
    const result=await attemptStatus.read({holdAttempt:command.holdAttempt,buyerId:auth.user.id});
    if(result?.state==='not_found')return reply('not_found',404);
    const view=checkoutAttemptReceipt(result,command.holdAttempt);
    return reply(view.state,200,view);
   }catch{return reply('unavailable',503);}
  }
  let command;try{command=payablePrepareCommand(body.value);}catch{return reply('invalid_request',400);}
  const key={holdAttempt:command.holdAttempt,buyerId:auth.user.id};
  try{
   const charges=await chargeAuthority.review({...key,selection:command.selection});
   if(charges?.state!=='payable_reviewed'||charges.holdState!=='active'||charges.holdAttempt!==key.holdAttempt||charges.buyerId!==key.buyerId||charges.marketCode!=='IN'||charges.currency!=='INR')throw Error();
   const raw=await policyAcceptance.review(key);if(raw?.state==='new_checkout_required')return reply(raw.state,409);
   const review=payablePolicyReview(raw,key.holdAttempt);
   for(const line of review.lines)if(createHash('sha256').update(line.disclosureText,'utf8').digest('hex')!==line.disclosureDigest)throw Error();
   // The policy read is authoritative and must match the locked charge result.
   if(['checkoutDigest','subtotalMinor','deliveryMinor','taxMinor','totalMinor','expiresAtMs'].some(k=>review[k]!==charges[k]))throw Error();
   const receipt=payablePrepareReceipt({apiVersion:1,state:'prepared',holdAttempt:key.holdAttempt,contextRevision:review.manifestDigest,expiresAtMs:review.expiresAtMs},key.holdAttempt);
   return reply('prepared',200,receipt);
  }catch{return reply('unavailable',503);}
 };
}
