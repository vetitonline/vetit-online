import {isSellerUuid} from '../../src/lib/seller/validation.js';
import {projectOwnerActivation,projectActivationQueue,projectActivationCase,validateActivationCommand,projectActivationReceipt} from '../../src/lib/seller/provider-activation.js';
import {requestProviderActivation} from '../../src/lib/seller/provider-activation-client.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
const blank=phase=>({phase,data:null,prepared:null,receipt:null,message:null});
/** A verified actor and explicit review are required for every mutation.
 * Clear private details on identity/role change, background, or teardown.
 * A failed/uncertain write cannot be retried without a new authoritative read. */
export function createNativeProviderActivation({session,apiBaseUrl,testApiOrigin,reviewer=false,render,request=requestProviderActivation,timeoutMs=12000}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 const identity=()=>{const v=session.snapshot();return isSellerUuid(v?.userId)&&(!reviewer||v.reviewerHint===true)?v.userId:null;};
 let actor=identity(),active=true,epoch=0,current=null,state=blank('idle');
 const publish=s=>{state=s;if(active)render(s);};
 function clear(phase){epoch++;current?.controller.abort();current=null;publish(blank(phase));}
 const unsubscribe=session.subscribe(()=>{const next=identity();if(next!==actor){actor=next;clear(next?'idle':'signin');}});
 function run(command){
  if(!active)return Promise.resolve();
  if(current)return current.promise;
  const expected=identity();
  if(!expected||actor!==expected){clear('signin');return Promise.resolve();}
  const writing=command!==undefined;
  if(writing&&(reviewer?command.action==='request':command.action!=='request'))return Promise.resolve();
  const controller=new AbortController(),generation=++epoch,task={controller,promise:null};current=task;
  const live=()=>active&&current===task&&epoch===generation&&!controller.signal.aborted&&identity()===expected;
  let dispatched=false,timer,abort;
  publish(blank(writing?'saving':'loading'));
  async function operation(){
   const verified=await session.getSession();
   if(!live()||verified?.userId!==expected)throw Error('Account changed');
   const config={apiBaseUrl:base,testApiOrigin:base,accessToken:verified.accessToken,expectedUserId:expected,signal:controller.signal};
   if(writing){
    dispatched=true;
    const receipt=projectActivationReceipt(await request({...config,command}),command);
    if(!live())return;
    // The server itself performs an independent confirmed readback.
    // Load the current owner state or current queue again before any more actions.
    const v=await request({...config,view:reviewer?{kind:'queue'}:{kind:'owner'}});
    if(!live())return;
    const data=reviewer?projectActivationQueue(v):projectOwnerActivation(v);
    if(!reviewer&&projectActivationReceipt(data,command).request.requestId!==receipt.request.requestId)throw Error('Request changed');
    publish({...blank('ready'),data,receipt});
   }else{
    const v=await request({...config,view:reviewer?{kind:'queue'}:{kind:'owner'}});
    if(live())publish({...blank('ready'),data:reviewer?projectActivationQueue(v):projectOwnerActivation(v)});
   }
  }
  task.promise=Promise.race([Promise.resolve().then(operation),new Promise((_,reject)=>{
   abort=()=>reject(Error('Cancelled'));controller.signal.addEventListener('abort',abort,{once:true});
   timer=setTimeout(()=>controller.abort(),Math.min(30000,Math.max(1,Number.isFinite(timeoutMs)?timeoutMs:12000)));
  })]).catch(error=>{
   if(!active||current!==task||epoch!==generation||identity()!==expected)return;
   publish(blank(Number(error?.status)===401?'signin':writing&&dispatched?'uncertain':Number(error?.status)===403?'forbidden':'error'));
  }).finally(()=>{clearTimeout(timer);if(abort)controller.signal.removeEventListener('abort',abort);if(current===task)current=null;});
  return task.promise;
 }
 return{
  load:()=>run(),
  prepare(input){
   if(!active||current||state.phase!=='ready'||!identity())return false;
   try{
    const currentView=reviewer?state.data?.items?.find(c=>c.requestId===input?.requestId):state.data;
    if(reviewer?input?.action==='request':input?.action!=='request')throw Error('Invalid action');
    const command=validateActivationCommand(input,currentView);
    publish({...state,phase:'review',prepared:command,message:null});return true;
   }catch{publish({...state,message:'Refresh the review or complete the required checks before proceeding.'});return false;}
  },
  confirm(){return active&&!current&&state.phase==='review'&&state.prepared?run(state.prepared):Promise.resolve();},
  cancel(){if(state.phase==='review')publish({...state,phase:'ready',prepared:null,message:null});},
  clear(){clear('paused');},
  dispose(){active=false;epoch++;current?.controller.abort();current=null;unsubscribe();}
 };
}
