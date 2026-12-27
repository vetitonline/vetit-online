import {normalizeDirectoryClaimCommand,projectDirectoryClaimReceipt} from './directory-claims.js';
// UI state machine: only explicit confirmation can write, and an uncertain
// write locks its exact command until an explicit reconciliation.
export function createDirectoryClaimWorkspace({mode,actorId,request,render=()=>{}}){
 let state={phase:'idle',receipt:null,command:null,message:null},active=true,task=null,attempted=false,epoch=0;
 const publish=(next)=>{state=next;if(active)render(state);};
 const fail=(message)=>{publish({...state,message});return false;};
 const command=(input)=>normalizeDirectoryClaimCommand(mode,{...input,expectedActor:actorId});
 async function run(input,writing){
  if(!active||task)return;
  const controller=new AbortController(),generation=++epoch;task=controller;
  const live=()=>active&&epoch===generation&&task===controller;
  publish({...state,phase:writing?'saving':'loading',message:null});
  const timer=setTimeout(()=>controller.abort(),15000);
  try{
   const value=await request(input,controller.signal);
   if(!live())return;
   if(controller.signal.aborted)throw Error('Interrupted');
   const receipt=projectDirectoryClaimReceipt(value,input);
   publish({phase:writing?'confirmed':'ready',receipt,command:null,message:null});
  }catch(error){
   if(!live())return;
   publish({phase:writing?'uncertain':'error',receipt:writing?state.receipt:null,command:writing?input:null,
    message:writing?(error?.state==='conflict'?'Claim conflict. Retain the exact reference and seek staff review.':'Claim action was not confirmed. Retain the references and reconcile the exact action.'):
    'Claim status unavailable. Check the reference and account before trying again.'});
  }finally{clearTimeout(timer);if(task===controller)task=null;}
 }
 return {
  snapshot:()=>state,
  read(input){
   if(!active||task||attempted||state.command)return Promise.resolve();
   try{const c=command({...input,action:'read'});return run(c,false);}catch{fail('Enter a valid claim reference.');return Promise.resolve();}
  },
  prepare(input){
   if(!active||task||attempted||state.command)return false;
   try{
    const c=command(input),r=state.receipt;
    if(c.action==='read')throw Error();
    if(c.action==='accept'&&(!r||r.claimId!==c.claimId||r.businessId!==c.businessId||r.status!=='offered'))return fail('First read the offered claim for this business.');
    if(c.action==='decide'&&(!r||r.claimId!==c.claimId||!['offered','expired','awaiting-review'].includes(r.status)||c.outcome==='associated'&&r.status!=='awaiting-review'))return fail('Read an eligible claim before preparing a decision.');
    publish({...state,phase:'review',command:Object.freeze(c),message:null});return true;
   }catch{return fail('Enter valid claim references and all required checks.');}
  },
  confirm(){
   if(!active||task||!state.command||!['review','uncertain'].includes(state.phase))return Promise.resolve();
   attempted=true;return run(state.command,true);
  },
  cancel(){
   if(task||attempted||state.phase!=='review')return;
   publish({...state,phase:state.receipt?'ready':'idle',command:null,message:null});
  },
  reset(){
   if(task||attempted&&state.phase!=='confirmed')return false;
   attempted=false;publish({phase:'idle',receipt:null,command:null,message:null});return true;
  },
  dispose(){active=false;epoch++;task?.abort();task=null;}
 };
}
