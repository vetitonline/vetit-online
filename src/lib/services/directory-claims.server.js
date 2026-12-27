import {isDeepStrictEqual} from 'node:util';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation,isSameOriginFormMutation} from '../api/request-security.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {normalizeDirectoryClaimCommand,projectDirectoryClaimReceipt} from './directory-claims.js';

export const directoryClaimsEnabled=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
const reply=(state,status,extra={})=>Response.json({apiVersion:1,state,...extra},{status,headers:{'cache-control':'private, no-store','vary':'Cookie, Authorization','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'}});
const isAdmin=a=>a?.state==='authenticated'&&a.user?.app_metadata?.vetit_admin===true;
const rpcCommand=c=>{
 const base={p_expected_actor:c.expectedActor,p_claim:c.claimId};
 switch(c.action){
 case 'read':return ['vetit_directory_claim',{p_claim:c.claimId}];
 case 'accept':return ['vetit_accept_directory_claim',{...base,p_business:c.businessId,p_confirmed:true}];
 case 'offer':return ['vetit_admin_offer_directory_claim',{...base,p_intake:c.intakeId,p_business:c.businessId,p_claimant:c.claimantId,p_confirmed:true}];
 case 'decide':return ['vetit_admin_decide_directory_claim',{...base,p_decision:c.decisionId,p_outcome:c.outcome,p_reason:c.reason,p_evidence:c.evidenceRef,p_ownership:c.ownershipChecked,p_identity:c.identityChecked,p_conflicts:c.conflictsChecked,p_confirmed:true}];
 }
};
export async function handleDirectoryClaim(request,{enabled,mode,authenticate,invoke}){
 if(!enabled)return reply('unavailable',404);
 if(request.method!=='POST')return reply('method_not_allowed',405);
 if(new URL(request.url).search)return reply('invalid_request',400);
 if(!['owner','admin'].includes(mode)||!(mode==='admin'?(!request.headers.has('authorization')&&isSameOriginFormMutation(request)):isSameOriginMutation(request)))return reply('restricted',403);
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply('invalid_request',415);
 let auth;try{auth=await authenticate();}catch{return reply('unavailable',503);}
 if(auth?.state!=='authenticated')return reply(auth?.state==='unauthenticated'?'unauthenticated':'unavailable',auth?.state==='unauthenticated'?401:503);
 if((mode==='admin')!==isAdmin(auth)||request.headers.get('x-vetit-expected-user')!==auth.user.id)return reply('restricted',403);
 const body=await readJsonBody(request,8192);if(!body.ok)return reply('invalid_request',body.status);
 let command;try{command=normalizeDirectoryClaimCommand(mode,body.value);}catch{return reply('invalid_request',400);}
 if(command.expectedActor!==auth.user.id)return reply('restricted',403);
 const uncertain=()=>reply(command.action==='read'?'unavailable':'confirmation_required',503,{claimId:command.claimId});
 try{
  const [name,args]=rpcCommand(command),first=await invoke(auth,name,args);
  if(first.error)return uncertain();
  if(first.data?.state==='restricted')return reply('restricted',403);
  if(first.data?.state==='invalid_request')return reply('invalid_request',400);
  if(first.data?.state==='conflict')return reply('conflict',409);
  if(first.data?.state!=='available')return uncertain();
  const item=projectDirectoryClaimReceipt(first.data.item,command);
  if(command.action==='read')return reply('available',200,{item});
  const fresh=await authenticate();
  if(fresh?.state!=='authenticated'||fresh.user.id!==auth.user.id||(mode==='admin')!==isAdmin(fresh))return uncertain();
  const read=await invoke(fresh,'vetit_directory_claim',{p_claim:command.claimId});
  if(read.error||read.data?.state!=='available')return uncertain();
  const confirmed=projectDirectoryClaimReceipt(read.data.item,command);
  if(!isDeepStrictEqual(item,confirmed))return uncertain();
  return reply('available',200,{item:confirmed});
 }catch{return uncertain();}
}
