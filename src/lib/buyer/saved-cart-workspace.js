import {SavedCartError,cartQuoteLines,normalizeSavedCartCommand} from './saved-cart.js';
/** Shared web/native account basket lifecycle. No local preview mutation or automatic write retries. */
export function createSavedCartWorkspace({userId,getIdentity,request,quote,render,timeoutMs=10000}){
 let generation=0,active=null,busy=false,disposed=false,current=null;
 const emit=(state)=>{if(!disposed)render(state);};
 const clear=()=>{generation++;active?.abort();active=null;busy=false;current=null;emit({phase:'idle'});};
 async function run(mode,command){
  if(disposed||busy)return;busy=true;
  const epoch=++generation,controller=new AbortController();active=controller;
  const before=current;current=null;
  const valid=()=>!disposed&&generation===epoch&&!controller.signal.aborted;
  emit({phase:mode==='write'?'saving':'loading'});
  let timer,sent=false;
  const verify=async()=>{const auth=await getIdentity();if(!valid()||auth?.userId!==userId)throw new SavedCartError(401);return auth;};
  const work=async()=>{
   const auth=await verify();
   const options={expectedUserId:userId,accessToken:auth.accessToken,signal:controller.signal};
   let receipt;
   if(mode==='write'){sent=true;receipt=await request({...options,command});await verify();}
   const data=await request(options);
   await verify();
   if(mode==='write'){
    const item=data.items.find(row=>row.id===receipt.itemId);
    if(command.action==='remove'?item||receipt.itemId!==command.itemId:
     !item||item.quantity!==command.quantity||(command.action==='quantity'?item.id!==command.itemId||Date.parse(item.updatedAt)<=Date.parse(command.expectedUpdatedAt):
      before.items.some(row=>row.id===item.id)||item.listingId!==command.listingId||item.variantId!==command.variantId))throw new SavedCartError();
   }
   // Quote uses only saved IDs/quantities; prices and titles come from server.
   let price=null;
   if(data.items.length&&quote){try{price=await quote(cartQuoteLines(data.items),options);}catch{/* Present saved rows even when product pricing changed. */}}
   await verify();return {data,price};
  };
  try{
   const result=await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new SavedCartError());},timeoutMs);})]);
   if(valid()){current=result.data;emit({phase:'ready',...result});}
  }catch(error){if(!disposed&&generation===epoch)emit({phase:sent?'uncertain':error?.status===401?'signin':'error'});}
  finally{clearTimeout(timer);if(generation===epoch){active=null;busy=false;}}
 }
 return {
  load:()=>run('read'),
  apply(input){
   if(busy||disposed||!current?.writeEnabled)return Promise.resolve();
   let command;try{command=normalizeSavedCartCommand({...input,expectedUserId:userId,confirmed:true});}catch{return Promise.resolve();}
   if(command.action==='add'){
    if(current.items.length>=100||current.items.some(row=>row.listingId===command.listingId&&row.variantId===command.variantId))return Promise.resolve();
   }else if(command.cartId!==current.cartId||!current.items.some(row=>row.id===command.itemId&&row.updatedAt===command.expectedUpdatedAt))return Promise.resolve();
   return run('write',command);
  },
  clear,dispose(){disposed=true;clear();},
 };
}
