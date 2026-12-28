import {isDeepStrictEqual} from 'node:util';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginFormMutation} from '../api/request-security.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {normalizeDirectoryReleaseCommand,projectDirectoryReleaseIntake,validateDirectoryReleaseCandidate,projectDirectoryReleaseReceipt} from './directory-release.js';
export const directoryReleaseEnabled=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
const json=(state,status,extra={})=>Response.json({apiVersion:1,state,...extra},{status,headers:{'cache-control':'private, no-store','vary':'Cookie, Authorization','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'}});
const admin=a=>a?.state==='authenticated'&&a.user?.app_metadata?.vetit_admin===true;
const denied=result=>result?.data?.state==='restricted'?json('restricted',403):result?.data?.state==='not_found'?json('not_found',404):result?.data?.state==='conflict'?json('conflict',409):result?.data?.state==='invalid_request'?json('invalid_request',400):null;
export async function handleDirectoryRelease(request,{enabled,authenticate,invoke}){
 if(!enabled)return json('unavailable',404);
 if(request.method!=='POST'||new URL(request.url).search)return json('invalid_request',400);
 if(request.headers.has('authorization')||!isSameOriginFormMutation(request))return json('restricted',403);
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return json('invalid_request',415);
 let auth;try{auth=await authenticate();}catch{return json('unavailable',503);}
 if(auth?.state!=='authenticated')return json(auth?.state==='unauthenticated'?'unauthenticated':'unavailable',auth?.state==='unauthenticated'?401:503);
 if(!admin(auth)||request.headers.get('x-vetit-expected-user')!==auth.user.id)return json('restricted',403);
 const body=await readJsonBody(request,8192);if(!body.ok)return json('invalid_request',body.status);
 let command;try{command=normalizeDirectoryReleaseCommand(body.value);}catch{return json('invalid_request',400);}
 if(command.expectedActor!==auth.user.id)return json('restricted',403);
 let dispatch=false;
 const uncertain=()=>json(dispatch?'confirmation_required':'unavailable',503,dispatch?{requestId:command.requestId}:{});
 try{
  const intake=command.action==='inspect-intake'||command.action==='release';
  const lookup=await invoke(auth,intake?'vetit_admin_directory_intake':'vetit_admin_directory_contact_release',intake?{p_request_id:command.intakeId}:{p_public:command.publicId});
  if(lookup.error)return uncertain();
  if(lookup.data?.state!=='available')return denied(lookup)??uncertain();
  const inspected=intake?projectDirectoryReleaseIntake(lookup.data.item,command.intakeId):projectDirectoryReleaseReceipt(lookup.data.item,{action:'inspect-release',publicId:command.publicId,expectedActor:auth.user.id});
  if(command.action==='inspect-intake'||command.action==='inspect-release')return json('available',200,{item:inspected});
  if(command.action==='release'){
   if(inspected.savedBy===auth.user.id)return json('restricted',403);
   try{validateDirectoryReleaseCandidate(inspected,command);}catch{return json('invalid_request',400);}
  }else if(inspected.releaseRequestId!==command.expectedReleaseRequestId)return json('conflict',409);
  const write=command.action==='release'?['vetit_admin_release_directory_contact',{p_expected_actor:auth.user.id,p_request:command.requestId,p_intake:command.intakeId,p_evidence:command.evidenceRef,p_checked_on:command.checkedOn,p_source_rights:true,p_contact_current:true,p_public_contact:true,p_removal_ready:true,p_confirmed:true}]:
   ['vetit_admin_withdraw_directory_contact',{p_expected_actor:auth.user.id,p_request:command.requestId,p_public:command.publicId,p_reason:command.reason,p_evidence:command.evidenceRef,p_confirmed:true}];
  dispatch=true;
  const saved=await invoke(auth,...write);
  if(saved.error)return uncertain();
  if(saved.data?.state!=='available')return denied(saved)??uncertain();
  const item=projectDirectoryReleaseReceipt(saved.data.item,command);
  const fresh=await authenticate();if(!admin(fresh)||fresh.user.id!==auth.user.id)return uncertain();
  const read=await invoke(fresh,'vetit_admin_directory_contact_release',{p_public:item.publicId});
  if(read.error||read.data?.state!=='available')return uncertain();
  const checked=projectDirectoryReleaseReceipt(read.data.item,command);
  if(!isDeepStrictEqual(item,checked))return uncertain();
  return json('available',200,{item:checked});
 }catch{return uncertain();}
}
