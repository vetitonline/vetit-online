import {isDeepStrictEqual} from 'node:util';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation,isSameOriginFormMutation} from '../api/request-security.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {normalizeDirectoryCorrectionCommand,projectDirectoryCorrectionReceipt,projectDirectoryCorrectionQueue} from './directory-corrections.js';
export const directoryCorrectionsEnabled=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
const reply=(state,status,extra={})=>Response.json({apiVersion:1,state,...extra},{status,headers:{'cache-control':'private, no-store','vary':'Cookie, Authorization','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'}});
const admin=a=>a?.state==='authenticated'&&a.user?.app_metadata?.vetit_admin===true;
const rpc=c=>{
 switch(c.action){
 case 'read':return ['vetit_directory_correction',{p_request:c.requestId}];
 case 'submit':return ['vetit_submit_directory_correction',{p_expected_actor:c.expectedActor,p_request:c.requestId,p_public:c.directoryId,p_type:c.requestType,p_reason:c.reason,p_confirmed:true}];
 case 'queue':return ['vetit_admin_pending_directory_corrections',{p_after_at:c.afterAt,p_after_id:c.afterId,p_limit:c.limit}];
 case 'resolve':return ['vetit_admin_resolve_directory_correction',{p_expected_actor:c.expectedActor,p_request:c.requestId,p_decision:c.decisionId,p_evidence:c.evidenceRef,p_outcome:c.outcome,p_reviewed:true,p_confirmed:true}];
 }
};
const states={restricted:403,invalid_request:400,conflict:409,duplicate_pending:409,rate_limited:429,withdrawal_required:409};
export async function handleDirectoryCorrection(request,{enabled,mode,authenticate,invoke}){
 if(!enabled)return reply('unavailable',404);
 if(request.method!=='POST')return reply('method_not_allowed',405);
 if(new URL(request.url).search)return reply('invalid_request',400);
 if(!['reporter','admin'].includes(mode)||!(mode==='admin'?(!request.headers.has('authorization')&&isSameOriginFormMutation(request)):isSameOriginMutation(request)))return reply('restricted',403);
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply('invalid_request',415);
 let auth;try{auth=await authenticate();}catch{return reply('unavailable',503);}
 if(auth?.state!=='authenticated')return reply(auth?.state==='unauthenticated'?'unauthenticated':'unavailable',auth?.state==='unauthenticated'?401:503);
 if((mode==='admin')!==admin(auth)||request.headers.get('x-vetit-expected-user')!==auth.user.id)return reply('restricted',403);
 const body=await readJsonBody(request,4096);if(!body.ok)return reply('invalid_request',body.status);
 let c;try{c=normalizeDirectoryCorrectionCommand(mode,body.value);}catch{return reply('invalid_request',400);}
 if(c.expectedActor!==auth.user.id)return reply('restricted',403);
 const write=c.action==='submit'||c.action==='resolve';
 const uncertain=()=>reply(write?'confirmation_required':'unavailable',503,write?{requestId:c.requestId}:{});
 try{
  const call=await invoke(auth,...rpc(c));if(call.error)return uncertain();
  if(Object.hasOwn(states,call.data?.state))return reply(call.data.state,states[call.data.state]);
  if(call.data?.state!=='available')return uncertain();
  if(c.action==='queue')return reply('available',200,projectDirectoryCorrectionQueue(call.data,c));
  const item=projectDirectoryCorrectionReceipt(call.data.item,c);
  if(!write)return reply('available',200,{item});
  const fresh=await authenticate();
  if(fresh?.state!=='authenticated'||fresh.user.id!==auth.user.id||(mode==='admin')!==admin(fresh))return uncertain();
  const read=await invoke(fresh,'vetit_directory_correction',{p_request:c.requestId});
  if(read.error||read.data?.state!=='available')return uncertain();
  const checked=projectDirectoryCorrectionReceipt(read.data.item,c);
  if(!isDeepStrictEqual(item,checked))return uncertain();
  return reply('available',200,{item:checked});
 }catch{return uncertain();}
}
