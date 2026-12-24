import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {inventoryRevision,stockCountInput} from './inventory-actions.js';
import {sameAppointmentInstant} from '../services/appointment-slots.js';

const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const fail=()=>{throw Error('Initial stock is not confirmed.');};
const quantity=v=>typeof v==='number'&&stockCountInput(String(v))===v&&v>0;
export const allowTestInitialStock=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
export function normalizeInitialStockCandidate(row){
 if(!row||!uuid(row.businessId)||!uuid(row.variantId)||typeof row.title!=='string'||!row.title.trim()||row.title.length>240||
 !(row.sku===null||typeof row.sku==='string'&&row.sku.length<=160)||typeof row.businessName!=='string'||row.businessName.length>120)fail();
 return {businessId:row.businessId,variantId:row.variantId,title:row.title,sku:row.sku,businessName:row.businessName};
}
export function normalizeInitialStockSection(section){
 if(!section||!['available','restricted','unavailable'].includes(section.state)||!Array.isArray(section.rows)||section.rows.length>25||typeof section.more!=='boolean'||section.state!=='available'&&(section.rows.length||section.more))fail();
 const rows=section.rows.map(normalizeInitialStockCandidate);
 if(new Set(rows.map(r=>r.variantId)).size!==rows.length)fail();
 return {state:section.state,rows,more:section.more};
}
export async function readInitialStockCandidates(client,eligible){
 if(!eligible.length)return{state:'restricted',rows:[],more:false};
 try{
  const {data,error}=await client.rpc('list_seller_initial_stock_candidates');
  if(error||!Array.isArray(data)||data.length>26)fail();
  const rows=data.map(normalizeInitialStockCandidate);
  if(rows.some(r=>!eligible.includes(r.businessId))||new Set(rows.map(r=>r.variantId)).size!==rows.length)fail();
  return {state:'available',rows:rows.slice(0,25),more:rows.length>25};
 }catch{return{state:'unavailable',rows:[],more:false};}
}
export function prepareInitialStock(candidate,actor,count){
 const {businessId,variantId}=normalizeInitialStockCandidate(candidate);
 return normalizeInitialStockReview({action:'initialize',businessId,variantId,expectedActorId:actor,quantityOnHand:count,confirmed:true});
}
export function normalizeInitialStockReview(v){
 if(v?.action!=='initialize'||v.confirmed!==true||![v.businessId,v.variantId,v.expectedActorId].every(uuid)||!quantity(v.quantityOnHand))fail();
 return{action:'initialize',businessId:v.businessId.toLowerCase(),variantId:v.variantId.toLowerCase(),expectedActorId:v.expectedActorId.toLowerCase(),quantityOnHand:v.quantityOnHand,confirmed:true};
}
export function reviewedInitialStock(data,command){
 return data?.initialStock?.state==='available'&&data.initialStock.rows.some(r=>r.businessId===command.businessId&&r.variantId===command.variantId);
}
export function normalizeInitialStockReceipt(v,c){
 if(!v||!uuid(v.stockId)||v.businessId!==c.businessId||v.productVariantId!==c.variantId||v.stockLocation!==null||
 v.quantityOnHand!==c.quantityOnHand||v.quantityReserved!==0||!inventoryRevision(v.updatedAt))fail();
 return {stockId:v.stockId,businessId:v.businessId,productVariantId:v.productVariantId,stockLocation:null,quantityOnHand:v.quantityOnHand,quantityReserved:0,updatedAt:v.updatedAt};
}
export function verifiedInitialStock(data,c,v){
 try{v=normalizeInitialStockReceipt(v,c);}catch{return false;}
 if(data?.inventory?.state!=='available')return false;
 return data.inventory.rows.some(r=>r.id===v.stockId&&r.business_id===v.businessId&&r.product_variant_id===v.productVariantId&&r.stock_location===null&&r.quantity_on_hand===v.quantityOnHand&&r.quantity_reserved===0&&sameAppointmentInstant(r.updated_at,v.updatedAt));
}
export async function executeInitialStock({input,actorId,enabled,invoke}){
 if(!enabled)return{status:503,body:{state:'unavailable'}};
 let c;try{c=normalizeInitialStockReview(input);}catch{return{status:400,body:{state:'invalid_request'}};}
 if(c.expectedActorId!==actorId)return{status:401,body:{state:'unauthorized'}};
 try{
  const{data,error}=await invoke({p_business_id:c.businessId,p_variant_id:c.variantId,p_quantity_on_hand:c.quantityOnHand});
  if(error)return{status:['42501','P0002'].includes(error.code)?403:['23505','23514','40001','22023'].includes(error.code)?409:503,body:{state:'not_confirmed'}};
  return{status:200,body:{apiVersion:1,state:'initialized',receipt:normalizeInitialStockReceipt(data,c)}};
 }catch{return{status:503,body:{state:'not_confirmed'}};}
}
export async function requestInitialStock(input,{baseUrl,accessToken,signal,fetchImpl=fetch}){
 const c=normalizeInitialStockReview(input),origin=new URL(baseUrl);
 if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||/(^|\.)vetit\.online$/i.test(origin.hostname.replace(/\.+$/,'')))fail();
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))fail();
 const res=await fetchImpl(new URL('/api/seller/inventory',origin).toString(),{method:'POST',headers:{accept:'application/json','content-type':'application/json','x-vetit-expected-user':c.expectedActorId,...(accessToken?{authorization:'Bearer '+accessToken}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',body:JSON.stringify(c),signal});
 if(!res.ok||res.redirected)fail();const body=await res.json();if(body?.apiVersion!==1||body.state!=='initialized')fail();
 return normalizeInitialStockReceipt(body.receipt,c);
}
