import {isSellerUuid} from '../../src/lib/seller/validation.js';
import {normalizeSellerOnboardingDetails,normalizeSellerContactCorrection,projectSellerContactCorrectionReceipt,projectSellerOnboardingStatus,projectSellerOnboardingReceipt} from '../../src/lib/seller/onboarding.js';
import {requestSellerOnboarding} from '../../src/lib/seller/onboarding-client.js';
import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
const blank=phase=>({phase,data:null,review:null,contactReview:null,receipt:null,message:null});
/** Actor-bound onboarding with an explicit review. Uncertain sends are never
 * replayed automatically; refresh uses the read-only ownership endpoint. */
export function createNativeSellerOnboarding({session,apiBaseUrl,testApiOrigin,render,request=requestSellerOnboarding,timeoutMs=12000}){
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
 function run(details,contactCorrection){
  if(!active)return Promise.resolve();
  if(current)return current.promise;
  const expected=session.snapshot()?.userId??null;
  if(!isSellerUuid(expected)||expected!==actor){invalidate('signin');return Promise.resolve();}
  const correcting=contactCorrection!==undefined;
  const writing=details!==undefined||correcting;
  const controller=new AbortController(),generation=++epoch;
  const task={controller,promise:null};current=task;
  const live=()=>active&&current===task&&epoch===generation&&!controller.signal.aborted&&session.snapshot()?.userId===expected;
  let dispatched=false,timer,abort;
  publish({...blank(writing?'saving':'loading'),data:writing?state.data:null});
  const operation=async()=>{
   const verified=await session.getSession();
   if(!live()||verified?.userId!==expected)throw Error('Session changed');
   dispatched=writing;
   const result=await request({apiBaseUrl:base,testApiOrigin:base,accessToken:verified.accessToken,expectedUserId:expected,...(correcting?{contactCorrection}:writing?{details}:{}),signal:controller.signal});
   if(!live())return;
   if(writing){
    const receipt=correcting?projectSellerContactCorrectionReceipt(result,contactCorrection.businessId):projectSellerOnboardingReceipt(result);
    publish({...blank('ready'),data:projectSellerOnboardingStatus(receipt),receipt});
   }else publish({...blank('ready'),data:projectSellerOnboardingStatus(result)});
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
   if(!active||current||state.phase!=='ready'||state.data?.state!=='can_create')return false;
   try{publish({...state,phase:'review',review:normalizeSellerOnboardingDetails(details),message:null});return true;}
   catch(error){publish({...state,message:error instanceof Error?error.message:'Enter valid business details.'});return false;}
  },
  confirm(){
   if(!active||current||state.phase!=='review'||!state.review)return Promise.resolve();
   return run(state.review);
  },
  prepareContact(details){
   if(!active||current||state.phase!=='ready'||state.data?.state!=='existing'||state.data.business.verificationStatus==='verified'||state.data.business.verificationContactPresent!==false)return false;
   try{
    const correction=normalizeSellerContactCorrection(details);
    if(correction.businessId!==state.data.business.id)return false;
    publish({...state,phase:'contact_review',contactReview:correction,message:null});return true;
   }catch{publish({...state,message:'invalid_contact'});return false;}
  },
  confirmContact(){
   if(!active||current||state.phase!=='contact_review'||!state.contactReview)return Promise.resolve();
   return run(undefined,state.contactReview);
  },
  cancel(){if(['review','contact_review'].includes(state.phase))publish({...state,phase:'ready',review:null,contactReview:null,message:null});},
  clear(){invalidate('paused');},
  dispose(){active=false;epoch++;current?.controller.abort();current=null;unsubscribe();}
 };
}
