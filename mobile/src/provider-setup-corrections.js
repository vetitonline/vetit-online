import {providerSetupCorrectionsEnabled,providerSetupCorrectionQuery,normalizeProviderSetupCorrection,projectProviderSetupCorrection} from '../../src/lib/seller/provider-setup-corrections.js';
import {requestProviderSetupCorrection} from '../../src/lib/seller/provider-setup-corrections-client.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {isSellerUuid} from '../../src/lib/seller/validation.js';
export const nativeProviderSetupCorrectionsEnabled=(url,flag,revision)=>providerSetupCorrectionsEnabled(url,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const blank=phase=>({phase,item:null,command:null,receipt:null,message:null});
export function createNativeProviderSetupCorrection({session,actorId,target,apiBaseUrl,testApiOrigin,render,request=requestProviderSetupCorrection,timeoutMs=12000}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin),selected=providerSetupCorrectionQuery(new URLSearchParams(target));
 if(!isSellerUuid(actorId)||!Number.isFinite(timeoutMs)||timeoutMs<1||timeoutMs>12000)throw Error('Invalid provider correction workspace.');
 let active=true,epoch=0,current=null,state=blank('idle');
 const sameActor=()=>session.snapshot()?.userId===actorId;
 const publish=value=>{state=value;if(active)render(value);};
 const invalidate=phase=>{epoch++;current?.controller.abort();current=null;publish(blank(phase));};
 const unsubscribe=session.subscribe(()=>{if(!sameActor())invalidate('signin');});
 function run(command){
  if(!active)return Promise.resolve();if(current)return current.promise;
  if(!sameActor()){invalidate('signin');return Promise.resolve();}
  const writing=command!==undefined,controller=new AbortController(),generation=++epoch,task={controller,promise:null};
  current=task;let dispatched=false,timer,abort;
  const live=()=>active&&current===task&&epoch===generation&&!controller.signal.aborted&&sameActor();
  publish(blank(writing?'saving':'loading'));
  const operation=async()=>{
   const auth=await session.getSession();
   if(!live()||auth.userId!==actorId)throw Error('Session changed');
   dispatched=writing;
   const raw=await request({apiBaseUrl:base,testApiOrigin:base,expectedUserId:actorId,accessToken:auth.accessToken,signal:controller.signal,...(writing?{command}:{target:selected})});
   if(!live())return;
   const fresh=await session.getSession();
   if(!live()||fresh.userId!==actorId)throw Error('Session changed');
   const item=projectProviderSetupCorrection(raw,selected,writing?['updated','unchanged']:['preview']);
   if(writing){
    if((item.outcome==='unchanged')!==(item.revision===command.expectedRevision)||JSON.stringify(item.details)!==JSON.stringify(command.details))throw Error('Unconfirmed correction');
    publish({...blank('saved'),receipt:item.outcome});
   }else publish({...blank('ready'),item});
  };
  task.promise=Promise.race([Promise.resolve().then(operation),new Promise((_,reject)=>{
   abort=()=>reject(Error('Cancelled'));controller.signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>controller.abort(),timeoutMs);
  })]).catch(error=>{
   if(!active||current!==task||epoch!==generation||!sameActor())return;
   const status=Number(error?.status);
   publish(blank(writing&&dispatched?(status===409?'conflict':status===403?'restricted':'uncertain'):status===401?'signin':status===403?'restricted':'error'));
  }).finally(()=>{clearTimeout(timer);if(abort)controller.signal.removeEventListener('abort',abort);if(current===task)current=null;});
  return task.promise;
 }
 return{
  load:()=>run(),
  prepare(details){
   if(!active||current||!sameActor()||state.phase!=='ready'||!state.item)return false;
   try{const command=normalizeProviderSetupCorrection({...selected,expectedRevision:state.item.revision,details});publish({...state,phase:'review',command,message:null});return true;}
   catch{publish({...state,message:'Check your provider details.'});return false;}
  },
  confirm(){if(current)return current.promise;if(!active||state.phase!=='review'||!state.command)return Promise.resolve();return run(state.command);},
  cancel(){if(active&&state.phase==='review')publish({...state,phase:'ready',command:null,message:null});},
  clear(){if(active)invalidate('paused');},
  dispose(){active=false;epoch++;current?.controller.abort();current=null;unsubscribe();}
 };
}
