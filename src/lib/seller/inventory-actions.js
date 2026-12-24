import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {parseAppointmentTimestamp,sameAppointmentInstant} from '../services/appointment-slots.js';

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const qty=value=>Number.isSafeInteger(value)&&value>=0&&value<=10000000;
const location=value=>value===null||typeof value==='string'&&value.length<=100&&!/[\u0000-\u001f\u007f]/.test(value);
const exactTime=value=>{try{parseAppointmentTimestamp(value);return true;}catch{return false;}};
export function allowTestInventoryActions(databaseUrl,flag){return databaseUrl===TEST_SUPABASE_ORIGIN&&flag==='true';}
export function inventoryRevision(value){return exactTime(value)?value:null;}
export function stockCountInput(value){if(typeof value!=='string'||! /^(0|[1-9]\d{0,7})$/.test(value))return null;const n=Number(value);return qty(n)?n:null;}
export function normalizeInventoryReview(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||input.confirmed!==true||![input.stockId,input.businessId,input.productVariantId,input.expectedActorId].every(uuid)||
  !location(input.stockLocation)||![input.expectedOnHand,input.expectedReserved,input.quantityOnHand].every(qty)||input.expectedReserved>input.expectedOnHand||
  input.quantityOnHand<input.expectedReserved||input.quantityOnHand===input.expectedOnHand||!exactTime(input.expectedUpdatedAt))throw Error('Review a valid stock adjustment.');
 return{stockId:input.stockId.toLowerCase(),businessId:input.businessId.toLowerCase(),productVariantId:input.productVariantId.toLowerCase(),stockLocation:input.stockLocation,expectedActorId:input.expectedActorId.toLowerCase(),expectedOnHand:input.expectedOnHand,expectedReserved:input.expectedReserved,expectedUpdatedAt:input.expectedUpdatedAt,quantityOnHand:input.quantityOnHand,confirmed:true};
}
export function prepareInventoryReview(row,actor,quantityOnHand){
 return normalizeInventoryReview({stockId:row.id,businessId:row.business_id,productVariantId:row.product_variant_id,stockLocation:row.stock_location,expectedActorId:actor,expectedOnHand:row.quantity_on_hand,expectedReserved:row.quantity_reserved,expectedUpdatedAt:row.updated_at,quantityOnHand,confirmed:true});
}
function rowMatches(row,command){return row?.id===command.stockId&&row.business_id===command.businessId&&row.product_variant_id===command.productVariantId&&row.stock_location===command.stockLocation;}
export function reviewedInventory(data,command){
 if(data?.inventoryActions!==true||data.inventory?.state!=='available')return false;
 const row=data.inventory.rows.find(r=>r.id===command.stockId);
 return rowMatches(row,command)&&row.quantity_on_hand===command.expectedOnHand&&row.quantity_reserved===command.expectedReserved&&sameAppointmentInstant(row.updated_at,command.expectedUpdatedAt);
}
function advancedTime(next,previous){
 if(!exactTime(next)||!exactTime(previous))return false;
 const fraction=value=>(/\.(\d{1,6})(?:Z|[+-]\d{2}:\d{2})$/i.exec(value)?.[1]??'').padEnd(6,'0').slice(3);
 return Date.parse(next)>Date.parse(previous)||Date.parse(next)===Date.parse(previous)&&fraction(next)>fraction(previous);
}
export function normalizeInventoryReceipt(value,command){
 if(!value||value.stockId!==command.stockId||value.businessId!==command.businessId||value.productVariantId!==command.productVariantId||value.stockLocation!==command.stockLocation||
    value.quantityOnHand!==command.quantityOnHand||value.quantityReserved!==command.expectedReserved||!advancedTime(value.updatedAt,command.expectedUpdatedAt))throw Error('Inventory change not confirmed.');
 return{stockId:value.stockId,businessId:value.businessId,productVariantId:value.productVariantId,stockLocation:value.stockLocation,quantityOnHand:value.quantityOnHand,quantityReserved:value.quantityReserved,updatedAt:value.updatedAt};
}
export function verifiedInventoryOutcome(data,command,receipt){
 try{receipt=normalizeInventoryReceipt(receipt,command);}catch{return false;}
 if(data?.inventory?.state!=='available')return false;
 const row=data.inventory.rows.find(r=>r.id===command.stockId);
 return rowMatches(row,command)&&row.quantity_on_hand===receipt.quantityOnHand&&row.quantity_reserved===receipt.quantityReserved&&sameAppointmentInstant(row.updated_at,receipt.updatedAt);
}
/** Test-only route. Expected human review is checked again inside the locked RPC. */
export async function executeInventoryAdjustment({input,actorId,enabled,invoke}){
 if(!enabled)return{status:503,body:{state:'unavailable'}};
 let command;try{command=normalizeInventoryReview(input);}catch{return{status:400,body:{state:'invalid_request'}};}
 if(!uuid(actorId)||command.expectedActorId!==actorId.toLowerCase())return{status:401,body:{state:'unauthorized'}};
 try{
  const{data,error}=await invoke({p_stock_id:command.stockId,p_business_id:command.businessId,p_variant_id:command.productVariantId,p_stock_location:command.stockLocation,p_expected_on_hand:command.expectedOnHand,p_expected_reserved:command.expectedReserved,p_expected_updated_at:command.expectedUpdatedAt,p_quantity_on_hand:command.quantityOnHand});
  if(error)return{status:['42501','P0002'].includes(error.code)?403:['40001','40P01','23514','22023'].includes(error.code)?409:503,body:{state:'not_confirmed'}};
  return{status:200,body:{apiVersion:1,state:'updated',receipt:normalizeInventoryReceipt(data,command)}};
 }catch{return{status:503,body:{state:'not_confirmed'}};}
}
export async function requestInventoryAdjustment(input,{baseUrl,accessToken,signal,fetchImpl=fetch}){
 const command=normalizeInventoryReview(input),origin=new URL(baseUrl);
 if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||/(^|\.)vetit\.online$/i.test(origin.hostname.replace(/\.+$/,'')))throw Error('Invalid Test origin');
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 const response=await fetchImpl(new URL('/api/seller/inventory',origin).toString(),{method:'POST',headers:{accept:'application/json','content-type':'application/json','x-vetit-expected-user':command.expectedActorId,...(accessToken?{authorization:'Bearer '+accessToken}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',body:JSON.stringify(command),signal});
 if(!response.ok||response.redirected)throw Error('Inventory update not confirmed.');
 const body=await response.json();
 if(body?.apiVersion!==1||body.state!=='updated')throw Error('Inventory update not confirmed.');
 return normalizeInventoryReceipt(body.receipt,command);
}
