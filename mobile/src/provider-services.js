import {isServiceReviewAction} from '../../src/lib/seller/provider-service-review.js';
import {isSellerUuid} from '../../src/lib/seller/validation.js';
import {validateProviderServiceRequest,projectProviderServices,projectProviderServiceWriteReceipt,isServiceEdit} from '../../src/lib/seller/provider-services.js';
import {requestProviderServices} from '../../src/lib/seller/provider-services-client.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
const blank=phase=>({phase,data:null,review:null,receipt:null,message:null});
/** Actor-bound service draft creation with an explicit review. Uncertain sends are never
 * replayed automatically; refresh uses the read-only provider services endpoint. */
export function createNativeProviderServices({session,apiBaseUrl,testApiOrigin,render,request=requestProviderServices,timeoutMs=12000}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 let active=true,actor=session.snapshot()?.userId??null,current=null,epoch=0,state=blank('idle');
 const publish=value=>{state=value;if(active)render(value);};
 function invalidate(phase){
  epoch++;current?.controller.abort();current=null;publish(blank(phase));
 }
 const unsubscribe=session.subscribe(identity=>{
  const next=identity?.userId??null;
  if(next!==actor){actor=next;invalidate(next?'idle':'signin');}
 });
 function run(details){
  if(!active)return Promise.resolve();
  if(current)return current.promise;
  const expected=session.snapshot()?.userId??null;
  if(!isSellerUuid(expected)||expected!==actor){invalidate('signin');return Promise.resolve();}
  const writing=details!==undefined;
  const controller=new AbortController(),generation=++epoch;
  const task={controller,promise:null};current=task;
  const live=()=>active&&current===task&&epoch===generation&&!controller.signal.aborted&&session.snapshot()?.userId===expected;
  let dispatched=false,timer,abort;
  publish({...blank(writing?'saving':'loading'),data:writing?state.data:null});
  const operation=async()=>{
   const verified=await session.getSession();
   if(!live()||verified?.userId!==expected)throw Error('Session changed');
   dispatched=writing;
   const result=await request({apiBaseUrl:base,testApiOrigin:base,accessToken:verified.accessToken,expectedUserId:expected,...(writing?{details}:{}),signal:controller.signal});
   if(!live())return;
   if(writing){
    const receipt=projectProviderServiceWriteReceipt(result,details);
    const after=await request({apiBaseUrl:base,testApiOrigin:base,accessToken:verified.accessToken,expectedUserId:expected,signal:controller.signal});
    if(!live())return;const data=projectProviderServices(after);
    if(isServiceReviewAction(details)){
     if(data.state!=='ready'||data.business.id!==receipt.businessId||!data.services.some(s=>s.id===details.listingId&&JSON.stringify(s.review)===JSON.stringify(receipt.review)))throw Error('Service review readback unconfirmed');
    }else{
    const editing=isServiceEdit(details);
    if(data.state!=='ready'||data.business.id!==(editing?receipt.details.businessId:receipt.businessId)||!data.services.some(x=>x.id===receipt.listingId&&x.status==='draft'&&(!editing||x.edit?.revision===receipt.revision)))throw Error('Service readback unconfirmed');
    }
    publish({...blank('ready'),data,receipt});
   }else publish({...blank('ready'),data:projectProviderServices(result)});
  };
  task.promise=Promise.race([Promise.resolve().then(operation),new Promise((_,reject)=>{
   abort=()=>reject(Error('Cancelled'));controller.signal.addEventListener('abort',abort,{once:true});
   timer=setTimeout(()=>controller.abort(),Math.min(30000,Math.max(1,Number.isFinite(timeoutMs)?timeoutMs:12000)));
  })]).catch(error=>{
   if(!active||current!==task||epoch!==generation||session.snapshot()?.userId!==expected)return;
   const status=Number(error?.status);
   publish(blank(status===401?'signin':writing&&dispatched?'uncertain':'error'));
  }).finally(()=>{
   clearTimeout(timer);if(abort)controller.signal.removeEventListener('abort',abort);
   if(current===task)current=null;
  });
  return task.promise;
 }
 return {
  load:()=>run(),
  prepare(details){
   if(!active||current||state.phase!=='ready'||state.data?.state!=='ready')return false;
   try{const review=validateProviderServiceRequest(details,state.data);publish({...state,phase:'review',review,message:null});return true;}
   catch(error){publish({...state,message:error instanceof Error?error.message:'Enter valid provider details.'});return false;}
  },
  confirm(){
   if(!active||current||state.phase!=='review'||!state.review)return Promise.resolve();
   return run(state.review);
  },
  cancel(){if(state.phase==='review')publish({...state,phase:'ready',review:null,message:null});},
  clear(){invalidate('paused');},
  dispose(){active=false;epoch++;current?.controller.abort();current=null;unsubscribe();}
 };
}
