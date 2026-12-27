// Deliberately unmounted Test adapter. Only a verified server identity and the
// disposable acceptance service may be supplied; never expose scratch SQL.
import {createHash} from 'node:crypto';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {validPolicyUuid as uuid} from '../commerce/product-return-policy.js';
import {payablePolicyCommand,payablePolicyReview} from '../commerce/payable-policy-consent.js';
const reply=(state,status=200,payload={})=>Response.json({apiVersion:1,...payload,state},{status,headers:{
 'Cache-Control':'private, no-store','Vary':'Authorization, Cookie','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createTestPayablePolicyHandler({enabled=false,databaseMode,environment,supabaseUrl,authenticate,backend}={}){
 const ready=enabled===true&&databaseMode==='disposable-test'&&environment==='test'&&supabaseUrl===TEST_SUPABASE_ORIGIN&&
  typeof authenticate==='function'&&typeof backend?.review==='function'&&typeof backend?.accept==='function';
 function project(v,attempt){
  const view=payablePolicyReview(v,attempt);
  for(const l of view.lines)if(createHash('sha256').update(l.disclosureText,'utf8').digest('hex')!==l.disclosureDigest)throw Error('Disclosure mismatch');
  return view;
 }
 return async request=>{
  if(!ready)return reply('unavailable',503);
  if(request.method!=='POST')return reply('invalid_request',405);
  if(new URL(request.url).searchParams.size)return reply('invalid_request',400);
  if(!isSameOriginMutation(request))return reply('forbidden',403);
  if(request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')return reply('invalid_request',415);
  let auth;try{auth=await authenticate(request);}catch{return reply('unavailable',503);}
  if(auth?.state==='unavailable')return reply('unavailable',503);
  if(auth?.state!=='authenticated'||!uuid(auth.user?.id)||auth.user.is_anonymous!==false||request.headers.get('x-vetit-expected-user')!==auth.user.id)return reply('unauthorized',401);
  const body=await readJsonBody(request,2048);if(!body.ok)return reply('invalid_request',body.status);
  let command;try{command=payablePolicyCommand(body.value);}catch{return reply('invalid_request',400);}
  const key={holdAttempt:command.holdAttempt,buyerId:auth.user.id};
  try{
   if(command.action==='review'){
    const r=await backend.review(key);
    if(r?.state==='new_checkout_required')return reply(r.state,409);
    const v=project(r,key.holdAttempt);return reply(v.state,200,v);
   }
   const receipt=await backend.accept({...key,accepted:true,checkoutDigest:command.checkoutDigest,manifestDigest:command.manifestDigest});
   if(['review_changed','new_checkout_required'].includes(receipt?.state))return reply(receipt.state,409);
   if(!['accepted','already_accepted'].includes(receipt?.state)||receipt.manifestDigest!==command.manifestDigest)throw Error('Unconfirmed acceptance');
   // Re-read authoritative durable evidence. If uncertain, tell the customer to
   // review again rather than suggesting payment is ready or repeating a mutation.
   const v=project(await backend.review(key),key.holdAttempt);
   if(v.state!=='already_accepted'||v.manifestDigest!==command.manifestDigest||v.checkoutDigest!==command.checkoutDigest||v.acceptedAtMs!==receipt.acceptedAtMs)throw Error('Unconfirmed acceptance');
   return reply(v.state,200,v);
  }catch{return reply('unavailable',503);}
 };
}
