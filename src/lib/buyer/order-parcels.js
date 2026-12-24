// Allocation details are projected only through an already verified owned order.
// Do not fetch all of the order's products for each shipment or expose seller
// inventory, private customer details, or courier-provider internals.
import {BuyerOrderError,orderId,normalizeOrderFulfilment} from './order-contract.js';
const limit=500;
const unavailable=()=>({state:'unavailable',items:[]});
const unique=rows=>new Set(rows.map(row=>row.id)).size===rows.length;
const positive=value=>Number.isSafeInteger(value)&&value>0&&value<=999;

/** Both the server and HTTP client check the exact parcel/order-line links.
 * All quantities are allocations, not a claim of actual delivery. */
export function normalizeBuyerParcels(items,fulfilments){
 if(!unique(items)||!unique(fulfilments))throw new BuyerOrderError('Duplicate order records.',503);
 const byItem=new Map(items.map(i=>[i.id,i]));
 const parcels=fulfilments.map(raw=>{
  const parcel=normalizeOrderFulfilment(raw);
  try{
   const value=raw.contents;
   if(!value||!['available','unallocated','unavailable'].includes(value.state)||!Array.isArray(value.items)||value.items.length>limit||(value.state==='available')!==Boolean(value.items.length))return{...parcel,contents:unavailable()};
   const lines=value.items.map(line=>{
    const allocationId=orderId(line.id),itemId=orderId(line.orderItemId),i=byItem.get(itemId);
    if(!i||i.business_id!==parcel.business_id||!positive(line.quantity)||line.quantity>i.quantity)throw Error('Invalid parcel item');
    return{id:allocationId,orderItemId:itemId,quantity:line.quantity};
   });
   if(!unique(lines)||new Set(lines.map(i=>i.orderItemId)).size!==lines.length)throw Error('Duplicate allocation');
   return{...parcel,contents:{state:value.state,items:lines}};
  }catch{return{...parcel,contents:unavailable()};}
 });
 // Detect contradictions across the visible non-cancelled parcels. Cancelled
 // allocations are historical and must not be counted as current allocations.
 const allUnavailable=()=>parcels.map(p=>({...p,contents:unavailable()}));
 const ownerByAllocation=new Map(),badParcels=new Set(),byOrderItem=new Map();
 let count=0;
 for(const parcel of parcels){
  for(const line of parcel.contents.items){
   count++;if(count>limit)return allUnavailable();
   if(ownerByAllocation.has(line.id)){badParcels.add(parcel.id);badParcels.add(ownerByAllocation.get(line.id));}
   else ownerByAllocation.set(line.id,parcel.id);
   if(parcel.status==='cancelled')continue;
   const group=byOrderItem.get(line.orderItemId)??{quantity:0,parcels:[]};
   group.quantity+=line.quantity;group.parcels.push(parcel.id);byOrderItem.set(line.orderItemId,group);
  }
 }
 for(const [itemId,group] of byOrderItem)if(group.quantity>byItem.get(itemId).quantity)for(const id of group.parcels)badParcels.add(id);
 return parcels.map(parcel=>badParcels.has(parcel.id)?{...parcel,contents:unavailable()}:parcel);
}

export async function readBuyerParcels(supabase,items,fulfilments){
 const fallback=()=>normalizeBuyerParcels(items,fulfilments.map(p=>({...p,contents:unavailable()})));
 if(!unique(items)||!unique(fulfilments))throw new BuyerOrderError('Duplicate order records.',503);
 if(!fulfilments.length)return [];
 const grouped=new Map(fulfilments.map(p=>[p.id,[]]));
 try{
  const {data,error,count}=await supabase.from('fulfilment_items')
   .select('id,fulfilment_id,order_item_id,quantity_shipped',{count:'exact'})
   .in('fulfilment_id',[...grouped.keys()]).order('fulfilment_id').order('id').limit(limit+1);
  // No allocation result is labelled complete if a read is capped or fails.
  if(error||!Array.isArray(data)||data.length>limit||count!==data.length||!unique(data)||data.some(a=>!a||!grouped.has(a.fulfilment_id)))return fallback();
  for(const a of data)grouped.get(a.fulfilment_id).push({id:a.id,orderItemId:a.order_item_id,quantity:a.quantity_shipped});
  return normalizeBuyerParcels(items,fulfilments.map(p=>{
   const lines=grouped.get(p.id);
   return{...p,contents:{state:lines.length?'available':'unallocated',items:lines}};
  }));
 }catch{return fallback();}
}

/** UI text is joined against the already projected, saved buyer order items. */
export function buyerParcelLines(parcel,items){
 if(parcel.contents?.state!=='available'||!Array.isArray(parcel.contents.items))return [];
 const lines=parcel.contents.items.map(line=>{
  const item=items.find(i=>i.id===line.orderItemId);
  return item&&item.business_id===parcel.business_id&&positive(line.quantity)&&line.quantity<=item.quantity?{id:line.id,title:item.title_snapshot,quantity:line.quantity}:null;
 });
 return lines.some(line=>!line)?[]:lines;
}
