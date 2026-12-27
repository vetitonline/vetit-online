import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {requestDirectoryClaim} from '../../src/lib/services/directory-claims-client.js';
import {createDirectoryClaimWorkspace} from '../../src/lib/services/directory-claim-workspace.js';

export const nativeDirectoryClaimsEnabled=(url,flag,revision)=>url===TEST_SUPABASE_ORIGIN&&flag==='true'&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const blank=phase=>({phase,receipt:null,command:null,message:null});
/** The business is captured from the existing owner workspace, never from a
 * claim reference or an editable field. No token/research storage or auto-send. */
export function createNativeDirectoryClaim({session,actorId,businessId,apiBaseUrl,testApiOrigin,render,request=requestDirectoryClaim}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(!uuid(actorId)||!uuid(businessId))throw Error('Verified owner scope required.');
 let active=true,foreground=true,workspace=null,state=blank('idle'),generation=0;
 const publish=next=>{state=next;if(active)render(next);};
 const matches=()=>session.snapshot()?.userId===actorId;
 function invalidate(phase){
  generation++;workspace?.dispose();workspace=null;publish(blank(phase));
 }
 function start(){
  if(!active||!foreground||workspace||!matches())return;
  const epoch=++generation;
  const live=signal=>active&&foreground&&epoch===generation&&matches()&&!signal.aborted;
  workspace=createDirectoryClaimWorkspace({mode:'owner',actorId,render:value=>{if(active&&foreground&&epoch===generation&&matches())publish(value);},
   request:async(command,signal)=>{
    if(!live(signal)||command.expectedActor!==actorId||command.businessId!==businessId||!['read','accept'].includes(command.action))throw Error('Owner scope changed.');
    const verified=await session.getSession();
    if(!live(signal)||verified?.userId!==actorId)throw Error('Session changed.');
    const result=await request({mode:'owner',command,apiBaseUrl:base,testApiOrigin:base,accessToken:verified.accessToken,signal});
    if(!live(signal))throw Error('Session changed.');
    return result;
   }});
  publish(blank('idle'));
 }
 const unsubscribe=session.subscribe(identity=>{
  if(identity?.userId!==actorId)invalidate('signin');
  else if(foreground&&!workspace)start();
 });
 if(matches())start();else publish(blank('signin'));
 const ref=value=>typeof value==='string'?value.trim().toLowerCase():'';
 return {
  snapshot:()=>state,
  read(claimId){return workspace?.read({claimId:ref(claimId),businessId})??Promise.resolve();},
  prepare(claimId){return workspace?.prepare({action:'accept',claimId:ref(claimId),businessId,confirmed:true})??false;},
  confirm(){return workspace?.confirm()??Promise.resolve();},
  cancel(){workspace?.cancel();},
  reset(){return workspace?.reset()??false;},
  pause(){foreground=false;invalidate('paused');},
  resume(){if(!active)return;foreground=true;if(matches())start();else invalidate('signin');},
  dispose(){active=false;generation++;workspace?.dispose();workspace=null;unsubscribe();}
 };
}
