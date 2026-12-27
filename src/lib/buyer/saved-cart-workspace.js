import {SavedCartError,cartQuoteLines,normalizeSavedCartCommand} from './saved-cart.js';
import {validateWholeOrderQuote,repeatBasketAllowed} from './order-repeat-basket.js';
const cartKey=data=>JSON.stringify([data.cartId,data.items.map(i=>[i.id,i.listingId,i.variantId,i.quantity,i.updatedAt]).sort((a,b)=>a[0].localeCompare(b[0]))]);
// Exact price, quantity and advisory stock state, independent of row ordering.
const quoteKey=quote=>JSON.stringify([quote.subtotalMinor,quote.lines.map(r=>[r.listingId,r.variantId??null,r.quantity,r.unitAmountMinor,r.title,r.variantLabel??null,r.category,r.sellerName,r.stockAvailability??null]).sort((a,b)=>JSON.stringify(a.slice(0,2)).localeCompare(JSON.stringify(b.slice(0,2))))]);
export function canRestoreSavedBasket(data,price){try{return data?.writeEnabled===true&&!!data.cartId&&repeatBasketAllowed(validateWholeOrderQuote(cartQuoteLines(data.items),price));}catch{return false;}}
/** Shared web/native account basket lifecycle. No local preview mutation or automatic write retries. */
export function createSavedCartWorkspace({userId,getIdentity,request,quote,render,timeoutMs=10000}){
 let generation=0,active=null,busy=false,disposed=false,current=null,currentPrice=null;
 const emit=(state)=>{if(!disposed)render(state);};
 const clear=()=>{generation++;active?.abort();active=null;busy=false;current=null;currentPrice=null;emit({phase:'idle'});};
 async function run(mode,command,commit){
  if(disposed||busy)return;busy=true;
  const epoch=++generation,controller=new AbortController();active=controller;
  const before=current,beforePrice=currentPrice;current=null;currentPrice=null;
  const valid=()=>!disposed&&generation===epoch&&!controller.signal.aborted;
  emit({phase:mode==='write'?'saving':mode==='restore'?'restoring':'loading'});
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
   if(valid()){
    if(mode==='restore'){
     if(!canRestoreSavedBasket(result.data,result.price)||cartKey(before)!==cartKey(result.data)||quoteKey(beforePrice)!==quoteKey(result.price)){emit({phase:'restore_changed'});return;}
     if(commit(result.price)!==true){emit({phase:'restore_conflict'});return;}
    }
    current=result.data;currentPrice=result.price;emit({phase:'ready',...result,...(mode==='restore'?{restored:true}:{})});
   }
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
  restore(data,price,commit){
   if(busy||disposed||data!==current||price!==currentPrice||!canRestoreSavedBasket(data,price)||typeof commit!=='function')return Promise.resolve();
   return run('restore',undefined,commit);
  },
  clear,dispose(){disposed=true;clear();},
 };
}
