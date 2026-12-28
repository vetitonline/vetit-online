import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {requestDirectoryInterest} from '../../src/lib/services/directory-interest-client.js';
import {createDirectoryInterestWorkspace} from '../../src/lib/services/directory-interest-workspace.js';
export const nativeDirectoryInterestEnabled=(url,flag,revision)=>url===TEST_SUPABASE_ORIGIN&&flag==='true'&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const blank=(phase,message=null)=>({phase,receipt:null,queue:null,command:null,message,actorId:null,recoveryRef:null,recoveryDecisionId:null});
// No persistent reference/token storage. Same account can recover an attempted
// write after backgrounding; a different account can never see that reference.
export function createNativeDirectoryInterest({session,directoryId,apiBaseUrl,testApiOrigin,render,request=requestDirectoryInterest}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(directoryId!==null&&!uuid(directoryId))throw Error('Invalid directory contact.');
 let active=true,foreground=true,actor=null,workspace=null,epoch=0,verification=null,recovery=null,changed=false,state=blank('signin');
 const publish=s=>{state=s;if(active)render(s);};
 const matches=()=>actor!==null&&session.snapshot()?.userId===actor;
 function invalidate(phase,message=null){
  epoch++;verification=null;workspace?.dispose();workspace=null;publish(blank(phase,message));
 }
 function start(){
  if(!active||!foreground||changed||!matches()||workspace)return;
  const generation=++epoch;
  const live=signal=>active&&foreground&&epoch===generation&&matches()&&!signal.aborted;
  workspace=createDirectoryInterestWorkspace({mode:'provider',actorId:actor,render:v=>{
   if(active&&foreground&&epoch===generation&&matches())publish({...v,actorId:actor,recoveryRef:recovery?.requestId??null,recoveryDecisionId:recovery?.decisionId??null});
  },request:async(c,signal)=>{
   if(!live(signal)||c.expectedActor!==actor||!['read','submit','withdraw'].includes(c.action)||c.action==='submit'&&c.directoryId!==directoryId)throw Error('Account or contact changed.');
   const verified=await session.getSession();
   if(!live(signal)||verified?.userId!==actor)throw Error('Account changed.');
   const result=await request({mode:'provider',command:c,apiBaseUrl:base,testApiOrigin:base,accessToken:verified.accessToken,signal});
   if(!live(signal))throw Error('Account changed.');
   return result;
  }});
  publish({...workspace.snapshot(),actorId:actor,recoveryRef:recovery?.requestId??null,recoveryDecisionId:recovery?.decisionId??null});
 }
 const unsubscribe=session.subscribe(identity=>{
  if(actor&&identity?.userId!==actor){
   if(identity?.userId&&identity.userId!==actor){changed=true;recovery=null;}
   invalidate('signin',changed?'Account changed. Close this request and reopen it.':null);
  }
 });
 const reference=v=>typeof v==='string'?v.trim().toLowerCase():'';
 return {
  snapshot:()=>state,
  async verify(){
   if(!active||!foreground||changed||workspace||verification)return;
   const marker={};verification=marker;const generation=++epoch;
   publish(blank('verifying'));
   try{
    const verified=await session.getSession();
    if(!active||!foreground||epoch!==generation||verification!==marker)return;
    const id=verified?.userId;
    if(!uuid(id)||session.snapshot()?.userId!==id)throw Error('Identity unavailable.');
    if(actor&&actor!==id){changed=true;recovery=null;invalidate('signin','Account changed. Close this request and reopen it.');return;}
    actor=id;verification=null;start();
   }catch{if(active&&foreground&&epoch===generation&&verification===marker)publish(blank('signin'));}
   finally{if(verification===marker)verification=null;}
  },
  read(requestId){if(!matches()||recovery&&reference(requestId)!==recovery.requestId)return Promise.resolve();return workspace?.read(reference(requestId))??Promise.resolve();},
  prepare(input){
   if(!matches()||directoryId===null||recovery!==null||!workspace)return false;
   return workspace.prepare({action:'submit',requestId:reference(input.requestId),directoryId,confirmed:input.confirmed});
  },
  prepareWithdraw(input){
   const requestId=reference(input.requestId),decisionId=reference(input.decisionId);
   if(!matches()||!workspace||recovery&&(recovery.requestId!==requestId||recovery.decisionId&&recovery.decisionId!==decisionId))return false;
   return workspace.prepare({action:'withdraw',requestId,decisionId,confirmed:input.confirmed});
  },
  refreshConfirmed(){
   if(!matches()||!workspace||!recovery||workspace.snapshot().phase!=='confirmed'||!workspace.reset())return Promise.resolve();
   return workspace.read(recovery.requestId);
  },
  confirm(){
   if(!matches()||!workspace)return Promise.resolve();
   const v=workspace.snapshot();
   if(!['submit','withdraw'].includes(v.command?.action)||!['review','uncertain'].includes(v.phase))return Promise.resolve();
   recovery={requestId:v.command.requestId,decisionId:v.command.action==='withdraw'?v.command.decisionId:null};return workspace.confirm();
  },
  cancel(){workspace?.cancel();},
  pause(){if(!active)return;foreground=false;invalidate('paused');},
  resume(){if(!active||foreground)return;foreground=true;publish(blank('signin'));},
  dispose(){active=false;epoch++;verification=null;workspace?.dispose();workspace=null;recovery=null;unsubscribe();}
 };
}
