// A packing list describes only the quantities allocated to THIS fulfilment,
// not every item in the buyer's order or the seller's current catalogue.
const limit=500;
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const label=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
const quantity=value=>Number.isSafeInteger(value)&&value>0&&value<=2147483647;
const unavailable=()=>({state:'unavailable',items:[]});
const byId=(a,b)=>a.id.localeCompare(b.id);
export function normalizePackingList(value){
 // Older private API responses cannot establish a reviewed packing list.
 if(value===undefined)return unavailable();
 if(!value||!['available','unallocated','unavailable'].includes(value.state)||!Array.isArray(value.items)||value.items.length>limit||(value.state==='available')!==Boolean(value.items.length))throw Error('Invalid packing list');
 const items=value.items.map(i=>{
  if(!i||!uuid(i.id)||!uuid(i.orderItemId)||!label(i.title,512)||(i.sku!==null&&!label(i.sku,256))||(i.variantId!==null&&!uuid(i.variantId))||!quantity(i.quantity))throw Error('Invalid packing item');
  return{id:i.id,orderItemId:i.orderItemId,title:i.title,sku:i.sku,variantId:i.variantId,quantity:i.quantity};
 }).sort(byId);
 if(new Set(items.map(i=>i.id)).size!==items.length||new Set(items.map(i=>i.orderItemId)).size!==items.length)throw Error('Duplicate packing item');
 return{state:value.state,items};
}
export function samePackingList(a,b){
 try{const left=normalizePackingList(a),right=normalizePackingList(b);return left.state==='available'&&right.state==='available'&&JSON.stringify(left)===JSON.stringify(right);}catch{return false;}
}

/** Only query verified fulfilment IDs on the request's RLS client. A left
 * relationship is intentional: an invisible/missing order item must not
 * silently disappear from an apparently complete shipment. */
export async function attachPackingLists(supabase,shipments){
 const unavailableRows=()=>shipments.map(row=>({...row,packing_list:unavailable()}));
 if(!shipments.length)return [];
 const scoped=new Map(shipments.map(row=>[row.id,row]));
 if(scoped.size!==shipments.length||shipments.some(row=>!uuid(row.id)||!uuid(row.business_id)||!uuid(row.order_id)))return unavailableRows();
 try{
  const {data,error,count}=await supabase.from('fulfilment_items')
   .select('id,fulfilment_id,order_item_id,quantity_shipped,order_items(id,business_id,order_id,title_snapshot,seller_sku_snapshot,product_variant_id,quantity)',{count:'exact'})
   .in('fulfilment_id',[...scoped.keys()]).order('fulfilment_id').order('id').limit(limit+1);
  if(error||!Array.isArray(data)||data.length>limit||count!==data.length||data.some(row=>!row||!scoped.has(row.fulfilment_id))||new Set(data.map(row=>row.id)).size!==data.length)return unavailableRows();
  const grouped=new Map(shipments.map(row=>[row.id,[]]));
  for(const allocation of data)grouped.get(allocation.fulfilment_id).push(allocation);
  return shipments.map(row=>{
   try{
    const items=grouped.get(row.id).map(a=>{
     const i=a.order_items;
     if(!i||i.id!==a.order_item_id||i.business_id!==row.business_id||i.order_id!==row.order_id||!quantity(i.quantity)||!quantity(a.quantity_shipped)||a.quantity_shipped>i.quantity)throw Error('Invalid allocation');
     return{id:a.id,orderItemId:i.id,title:i.title_snapshot,sku:i.seller_sku_snapshot,variantId:i.product_variant_id,quantity:a.quantity_shipped};
    });
    return{...row,packing_list:normalizePackingList({state:items.length?'available':'unallocated',items})};
   }catch{return{...row,packing_list:unavailable()};}
  });
 }catch{return unavailableRows();}
}

export function sameShipmentPacking(reviewed,current){
 return Boolean(reviewed&&current&&reviewed.id===current.id&&reviewed.business_id===current.business_id&&reviewed.order_id===current.order_id&&samePackingList(reviewed.packing_list,current.packing_list));
}
export function reviewedShipment(data,reviewed){
 if(data?.forwardActions!==true||data.fulfilments?.state!=='available')return null;
 const row=data.fulfilments.rows.find(row=>row.id===reviewed.id);
 return sameShipmentPacking(reviewed,row)&&row.status===reviewed.status&&row.carrier===reviewed.carrier&&row.tracking_reference===reviewed.tracking_reference?row:null;
}
export function verifiedShipmentOutcome(data,reviewed,command){
 if(data?.fulfilments?.state!=='available')return false;
 const row=data.fulfilments.rows.find(row=>row.id===reviewed.id);
 return sameShipmentPacking(reviewed,row)&&row.status===command.nextStatus&&
  (command.nextStatus==='shipped'?row.carrier===command.carrier&&row.tracking_reference===command.trackingReference:row.carrier===reviewed.carrier&&row.tracking_reference===reviewed.tracking_reference);
}
