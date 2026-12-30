import {loadSellerOnboarding} from './onboarding.server.js';
import {SellerOnboardingError} from './onboarding.js';
import {normalizeActivationCommand,projectReviewerActivationCase,projectActivationQueue,projectActivationReceipt,projectOwnerActivation,validateActivationCommand} from './provider-activation.js';
const fail=status=>{throw new SellerOnboardingError(status);};
async function rpc(client,name,args={}){
 const {data,error}=await client.rpc(name,args);
 if(error)fail(error.code==='42501'?403:['40001','23505','40P01'].includes(error.code)?409:['22023','23514','22P02'].includes(error.code)?422:503);
 return data;
}
export async function loadOwnerActivation(client,userId){
 const scope=await loadSellerOnboarding(client,userId);
 if(scope.state!=='existing')return{state:scope.state==='can_create'?'setup_required':'manual_review',businessId:null};
 const v=projectOwnerActivation(await rpc(client,'read_provider_activation_v1',{p_business:scope.business.id}));
 if(v.businessId!==scope.business.id)fail(503);
 return v;
}
// The verified reviewer claim is only a coarse entry hint. Every queue,
// case and mutation still uses the caller's authenticated scoped RPC, which
// checks current Auth metadata, reviewer registration, exact business grant,
// expiry, independence and publication permission. No global admin fallback.
export const isActivationReviewer=user=>[true,'true'].includes(user?.app_metadata?.vetit_reviewer);
export async function loadActivationView(client,user,view){
 if(view.kind==='owner')return loadOwnerActivation(client,user.id);
 if(!isActivationReviewer(user))fail(403);
 if(view.kind==='queue')return projectActivationQueue(await rpc(client,'read_provider_activation_queue_v1'));
 if(view.kind==='case'){
  const result=projectReviewerActivationCase(await rpc(client,'read_provider_activation_case_v1',{p_request:view.requestId}));
  if(result.requestId!==view.requestId)fail(503);
  return result;
 }
 fail(400);
}
export async function changeActivation(client,user,input){
 const command=normalizeActivationCommand(input);
 if(command.action==='request'){
  validateActivationCommand(command,await loadOwnerActivation(client,user.id));
  const first=projectActivationReceipt(await rpc(client,'request_provider_activation_v1',{p_business:command.businessId,p_location:command.locationId,p_revision:command.expectedRevision,p_consent:true}),command);
  const saved=projectActivationReceipt(await loadOwnerActivation(client,user.id),command);
  if(first.request.requestId!==saved.request.requestId)fail(503);
  return saved;
 }
 const view={kind:'case',requestId:command.requestId};
 const previous=await loadActivationView(client,user,view);
 validateActivationCommand(command,previous);
 const first=projectActivationReceipt(await rpc(client,'decide_provider_activation_v1',{p_request:command.requestId,p_revision:command.expectedRevision,p_action:command.action,p_reason:command.reason}),command);
 const saved=projectActivationReceipt(await loadActivationView(client,user,view),command);
 if(first.revision!==previous.revision||saved.revision!==previous.revision||first.decidedAt!==saved.decidedAt||JSON.stringify(first.details)!==JSON.stringify(previous.details)||JSON.stringify(saved.details)!==JSON.stringify(previous.details))fail(503);
 return saved;
}
