import {resolveMobileApiBase} from '../../src/lib/supabase/test-endpoints.js';
import {normalizeSellerOperations} from '../../src/lib/seller/operations-contract.js';
import {nextFulfilmentStatus,normalizeForwardFulfilment,requestForwardFulfilment} from '../../src/lib/seller/fulfilment-actions.js';

import {requestSellerOperations as readSellerOperationsApi} from '../../src/lib/seller/operations-client.js';
import {prepareInitialStock,reviewedInitialStock,verifiedInitialStock,requestInitialStock} from '../../src/lib/seller/initial-stock.js';
import {prepareInventoryReview,reviewedInventory,verifiedInventoryOutcome,requestInventoryAdjustment} from '../../src/lib/seller/inventory-actions.js';
import {assertFulfilmentPage,exactFulfilment,parseFulfilmentQuery,fulfilmentQueryParams} from '../../src/lib/seller/fulfilment-queue.js';
import {reviewedShipment,verifiedShipmentOutcome} from '../../src/lib/seller/packing-list.js';
export async function requestSellerOperations(options){
 if(typeof options.accessToken!=='string'||!options.accessToken)throw Error('Invalid session');
 return readSellerOperationsApi(options);
}
export function createNativeSellerOperations({session,apiBaseUrl,testApiOrigin,render,read=requestSellerOperations,write=requestForwardFulfilment,writeInventory=requestInventoryAdjustment,writeInitialStock=requestInitialStock,readTimeoutMs=5000,writeTimeoutMs=8000}) {
 let owner=session.snapshot()?.userId??null, epoch=0, disposed=false, controller, latest=null, busy=false, scope=null;
 const invalidate=()=>{epoch++;controller?.abort();controller=undefined;latest=null;busy=false;};
 const clear=()=>{if(!disposed){scope=null;invalidate();render({phase:'signin'});}};
 const unsubscribe=session.subscribe(identity=>{
  const next=identity?.userId??null;
  if(next!==owner){owner=next;clear();}
 });
 // A deadline covers Auth, HTTP and the post-read identity verification.
 // The task also checks its epoch after every await, so a transport ignoring
 // abort cannot publish private data or dispatch a late mutation.
 async function bounded(task,current,delay){
  let timer;
  try{return await Promise.race([task(),new Promise((_,reject)=>{
   timer=setTimeout(()=>{current.abort();reject(Error('Timeout'));},delay);
  })]);}finally{clearTimeout(timer);}
 }
 async function readVerified(initial,current,valid,query=scope){
  const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
  const auth=await session.getSession();
  if(!valid())throw Error('Session changed');
  if(auth.userId!==initial){clear();throw Error('Session changed');}
  const value=await read({baseUrl,accessToken:auth.accessToken,expectedUserId:initial,signal:current.signal,fulfilmentQuery:query});
  if(!valid())throw Error('Session changed');
  const verified=await session.getSession();
  if(!valid())throw Error('Session changed');
  if(verified.userId!==initial){clear();throw Error('Session changed');}
  const data=normalizeSellerOperations(value);assertFulfilmentPage(data.fulfilments,query);return data;
 }
 async function load(query){
  if(disposed||busy)return;
  if(query!==undefined){try{scope=parseFulfilmentQuery(fulfilmentQueryParams(query));}catch{return;}}
  invalidate();const generation=epoch;const initial=owner;
  if(!initial){render({phase:'signin'});return;}
  const current=new AbortController();controller=current;render({phase:'loading'});
  const valid=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  try{
   const value=await bounded(()=>readVerified(initial,current,valid),current,readTimeoutMs);
   if(!valid())return;
   latest=value;
   render({phase:'ready',data:latest,fulfilmentQuery:scope});
  }catch(error){if(!disposed&&epoch===generation)render({phase:error?.status===401?'signin':'error'});}
  finally{if(controller===current)controller=undefined;}
 }
 async function advance({fulfilmentId,expectedStatus,carrier,trackingReference}){
  if(disposed||busy||!owner||!latest?.forwardActions||latest.fulfilments.state!=='available')return;
  const row=latest.fulfilments.rows.find(item=>item.id===fulfilmentId&&item.status===expectedStatus);
  const nextStatus=nextFulfilmentStatus(expectedStatus);
  if(!row||!nextStatus||row.packing_list.state!=='available')return;
  let command;
  try{command=normalizeForwardFulfilment({fulfilmentId,expectedActorId:owner,expectedStatus,nextStatus,carrier,trackingReference,confirmed:true});}
  catch{return;}
  return runMutation(command,fresh=>reviewedShipment(fresh,row),write,fresh=>verifiedShipmentOutcome(fresh,row,command),exactFulfilment(row.id));
 }
 async function adjustStock({reviewedRow,quantityOnHand}){
  if(disposed||busy||!owner||!latest?.inventoryActions)return;
  let command;try{command=prepareInventoryReview(reviewedRow,owner,quantityOnHand);}catch{return;}
  if(!reviewedInventory(latest,command))return;
  return runMutation(command,fresh=>reviewedInventory(fresh,command),writeInventory,(fresh,receipt)=>verifiedInventoryOutcome(fresh,command,receipt));
 }
 async function initializeStock({candidate,quantityOnHand}){
  if(disposed||busy||!owner||!latest)return;
  let command;try{command=prepareInitialStock(candidate,owner,quantityOnHand);}catch{return;}
  if(!reviewedInitialStock(latest,command))return;
  return runMutation(command,fresh=>reviewedInitialStock(fresh,command),writeInitialStock,(fresh,receipt)=>verifiedInitialStock(fresh,command,receipt));
 }
 async function runMutation(command,preflight,send,verify,target=null){
  invalidate();busy=true;
  const generation=epoch,initial=owner,current=new AbortController();controller=current;
  const valid=()=>!disposed&&epoch===generation&&owner===initial&&!current.signal.aborted;
  render({phase:'updating'});let verifiedWrite=false;
  try{
   const fresh=await bounded(()=>readVerified(initial,current,valid,target??scope),current,readTimeoutMs);
   if(!valid()||!preflight(fresh))throw Error('Reviewed record changed');
   const receipt=await bounded(async()=>{
    const baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
    const auth=await session.getSession();
    if(!valid())throw Error('Session changed');
    if(auth.userId!==initial){clear();throw Error('Session changed');}
    return send(command,{baseUrl,accessToken:auth.accessToken,signal:current.signal});
   },current,writeTimeoutMs);
   if(!valid())return;
   const value=await bounded(()=>readVerified(initial,current,valid,target??scope),current,readTimeoutMs);
   if(!valid())return;
   if(!verify(value,receipt))throw Error('Change not verified');
   verifiedWrite=true;
   // A status change may move a parcel out of the selected filter. Refresh
   // that page only after the independent, exact-ID confirmation.
   latest=target?await bounded(()=>readVerified(initial,current,valid,scope),current,readTimeoutMs):value;
   if(!valid())return;
   render({phase:'ready',data:latest,fulfilmentQuery:scope});
  }catch{
   if(!disposed&&epoch===generation)render({phase:verifiedWrite?'refresh_required':'uncertain'});
  }finally{
   if(epoch===generation){busy=false;if(controller===current)controller=undefined;}
  }
 }
 return {load,advance,adjustStock,initializeStock,clear,dispose(){disposed=true;invalidate();unsubscribe();}};
}
