// Test-only administration. Never promote research into public providers.
import {isDeepStrictEqual} from 'node:util';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginFormMutation} from '../api/request-security.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {validateDirectoryReview} from './directory-review.server.js';

const maxBytes=512*1024;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const keys=['expectedActor','requestId','row','batch','review','confirmed'];
const candidateKeys=['name','category','city','state','countryCode','businessPhone','website','sourceUrl','sourceType','checkedOn','reuseBasis'];
const exact=(v,fields)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
const reply=(state,status,extra={})=>new Response(JSON.stringify({apiVersion:1,state,...extra}),{status,headers:{
 'content-type':'application/json','cache-control':'private, no-store','vary':'Cookie, Authorization',
 'x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer','x-content-type-options':'nosniff'
}});
const admin=a=>a?.state==='authenticated'&&uuid(a.user?.id)&&a.user.app_metadata?.vetit_admin===true;

export function directoryIntakeEnabled(url,flag){return url===TEST_SUPABASE_ORIGIN&&flag==='true';}

function matches(item,args){
 return exact(item,['scope','requestId','savedBy','batchFingerprint','rowNumber','candidateFingerprint','candidate','savedAt','published','ownershipVerified','bookingEnabled'])&&
 item.scope==='private-intake-only'&&item.requestId===args.p_request_id&&item.savedBy===args.p_expected_actor&&
 item.batchFingerprint===args.p_batch&&item.rowNumber===args.p_row&&item.candidateFingerprint===args.p_fingerprint&&
 isDeepStrictEqual(item.candidate,args.p_candidate)&&typeof item.savedAt==='string'&&Number.isFinite(Date.parse(item.savedAt))&&
 item.published===false&&item.ownershipVerified===false&&item.bookingEnabled===false;
}

/** Caller supplies user-scoped authentication and RPC, never an elevated service key. */
export async function handleDirectoryIntake(request,{enabled,authenticate,invoke,now=()=>new Date()}){
 if(!enabled)return reply('unavailable',404);
 if(request.method!=='POST')return reply('method_not_allowed',405);
 if(request.headers.has('authorization')||!isSameOriginFormMutation(request))return reply('restricted',403);
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply('invalid_request',415);
 let auth;
 try{auth=await authenticate();}catch{return reply('unavailable',503);}
 if(auth?.state==='unauthenticated')return reply('unauthenticated',401);
 if(auth?.state!=='authenticated')return reply('unavailable',503);
 if(!admin(auth))return reply('restricted',403);
 const body=await readJsonBody(request,maxBytes);
 if(!body.ok)return reply('invalid_request',body.status);
 const input=body.value;
 if(!exact(input,keys)||!uuid(input.expectedActor)||!uuid(input.requestId)||!Number.isInteger(input.row)||input.row<1||input.row>500||input.confirmed!==true)return reply('invalid_request',400);
 if(input.expectedActor!==auth.user.id)return reply('restricted',403);
 let receipt,candidate;
 try{
  receipt=validateDirectoryReview(input.batch,input.review,{asOf:now().toISOString().slice(0,10)});
  if(receipt.decisions[input.row-1]?.decision!=='ready-for-staff-intake')return reply('invalid_request',400);
  candidate=Object.fromEntries(candidateKeys.map(k=>[k,input.batch.candidates[input.row-1][k]]));
 }catch{return reply('invalid_request',400);}
 const args={p_expected_actor:auth.user.id,p_request_id:input.requestId,p_batch:receipt.batchFingerprint,p_row:input.row,
  p_fingerprint:receipt.decisions[input.row-1].fingerprint,p_candidate:candidate,p_confirmed:true};
 // An ambiguous write or failed readback is not success. Keep the request ID
 // and exact documents for an explicit idempotent reconciliation; never auto-retry.
 const uncertain=()=>reply('confirmation_required',503,{requestId:input.requestId});
 try{
  const saved=await invoke(auth,'vetit_admin_record_directory_intake',args);
  if(saved.error)return uncertain();
  if(saved.data?.state==='restricted')return reply('restricted',403);
  if(saved.data?.state==='conflict')return reply('conflict',409);
  if(saved.data?.state==='invalid_request')return reply('invalid_request',400);
  if(saved.data?.state!=='recorded'||!matches(saved.data.item,args))return uncertain();
  const verified=await authenticate();
  if(!admin(verified)||verified.user.id!==auth.user.id)return uncertain();
  const read=await invoke(verified,'vetit_admin_directory_intake',{p_request_id:input.requestId});
  if(read.error||read.data?.state!=='available'||!matches(read.data.item,args)||!isDeepStrictEqual(saved.data.item,read.data.item))return uncertain();
  return reply('recorded',200,{requestId:input.requestId,row:input.row,batchFingerprint:receipt.batchFingerprint,
   candidateFingerprint:args.p_fingerprint,savedAt:read.data.item.savedAt,published:false,ownershipVerified:false,bookingEnabled:false});
 }catch{return uncertain();}
}
