import {normalizeDirectoryInterestCommand,projectDirectoryInterestReceipt,projectDirectoryInterestQueue} from './directory-interest.js';
// Explicit confirmation only. Keep a possibly committed command immutable until reconciled.
export function createDirectoryInterestWorkspace({mode,actorId,request,render=()=>{}}){
 let active=true,task=null,epoch=0,attempted=false;
 let state={phase:'idle',receipt:null,queue:null,command:null,message:null};
 const publish=next=>{state=next;if(active)render(state);};
 const change=patch=>publish({...state,...patch});
 const cmd=input=>normalizeDirectoryInterestCommand(mode,{...input,expectedActor:actorId});
 const allowed=()=>active&&!task&&!attempted&&!state.command;
 const invalid=message=>{change({message});return false;};
 const definite=new Set(['invalid_request','restricted','unauthenticated','conflict','duplicate_pending','rate_limited','claim_required','unavailable']);
 const messages={duplicate_pending:'A request for this contact is already pending. Check the earlier request reference.',rate_limited:'Daily request limit reached. Check an existing request or try again later.',claim_required:'Issue the matching independent ownership claim before linking it.',conflict:'The reference conflicts with a saved action. Check the original request before proceeding.',restricted:'This request is not accessible to this account.',unauthenticated:'Sign in again with the same account.',unavailable:'The provider interest workspace is currently unavailable.',invalid_request:'The request was rejected. Check the required fields.'};
 async function run(c,write=false){
  if(!active||task)return;
  const controller=new AbortController(),generation=++epoch;task=controller;
  const live=()=>active&&epoch===generation&&task===controller;
  change({phase:write?'saving':'loading',message:null,...(write?{}:{receipt:null})});
  const timer=setTimeout(()=>controller.abort(),15000);
  try{
   const value=await request(c,controller.signal);
   if(!live())return;
   if(controller.signal.aborted)throw Error('Interrupted');
   if(c.action==='queue'){
    const queue=projectDirectoryInterestQueue({state:'available',...value},c);
    change({phase:'ready',queue,receipt:null,command:null});
   }else{
    const receipt=projectDirectoryInterestReceipt(value,c);
    change({phase:write?'confirmed':'ready',receipt,command:null,...(write?{queue:null}:{})});
   }
  }catch(error){
   if(!live())return;
   if(write){
    // A definitive response after an uncertain earlier attempt does not prove
    // that earlier attempt did not commit. Keep the same command locked.
    change({phase:'uncertain',command:c,message:(definite.has(error?.state)?messages[error.state]+' ':'')+'Action not confirmed. Retain the exact references; recheck or reconcile this same action.'});
   }else change({phase:'error',receipt:null,...(c.action==='queue'?{queue:null}:{}),message:messages[error?.state]??'Request unavailable. Check the reference and account.'});
  }finally{clearTimeout(timer);if(task===controller)task=null;}
 }
 return {
  snapshot:()=>state,
  read(requestId){if(!allowed())return Promise.resolve();try{return run(cmd({action:'read',requestId}));}catch{invalid('Enter a valid request reference.');return Promise.resolve();}},
  page(next=false){
   if(!allowed()||mode!=='admin')return Promise.resolve();
   const q=state.queue,last=next&&q?.hasMore?q.items.at(-1):null;
   if(next&&!last)return Promise.resolve();
   return run(cmd({action:'queue',afterAt:last?.submittedAt??null,afterId:last?.requestId??null,limit:20}));
  },
  prepare(input){
   if(!allowed())return false;
   try{
    const c=cmd(input);
    if(!['submit','withdraw','resolve'].includes(c.action))throw Error();
    if(['resolve','withdraw'].includes(c.action)&&(!state.receipt||state.receipt.requestId!==c.requestId||state.receipt.status!=='pending'))return invalid('Read the pending request before preparing this action.');
    change({phase:'review',command:Object.freeze(c),message:null});return true;
   }catch{return invalid('Enter valid references and confirm the required review.');}
  },
  confirm(){if(!active||task||!state.command||!['review','uncertain'].includes(state.phase))return Promise.resolve();attempted=true;return run(state.command,true);},
  cancel(){if(!active||task||attempted||state.phase!=='review')return;change({phase:state.receipt?'ready':'idle',command:null,message:null});},
  reset(){if(task||attempted&&state.phase!=='confirmed')return false;attempted=false;publish({phase:'idle',receipt:null,queue:null,command:null,message:null});return true;},
  dispose(){active=false;epoch++;task?.abort();task=null;}
 };
}
