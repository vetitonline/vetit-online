import {BuyerOrderError,orderId,normalizeOrderHistoryQuery,normalizeOrderSummary,normalizeOrderItem,normalizeOrderFulfilment,encodeOrderCursor,normalizeRecordedPaymentStatus} from './order-contract.js';
import {normalizeReturnIntakes} from './return-intake.js';
import {normalizeCancellation} from './cancellation-intake.js';
import {readBuyerParcels} from './order-parcels.js';
const fields='id,customer_profile_id,market_code,order_status,currency_code,subtotal_minor,delivery_minor,tax_minor,total_minor,created_at';
const json=(body,status=200)=>new Response(JSON.stringify({apiVersion:1,...body}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
/** Optional, read-only projection for an explicitly enabled Test deployment.
 * The authenticated client, not a service key, invokes the customer RPC. */
export async function readRecordedPaymentStatus({auth,orderId}){
  try{
    const {data,error}=await auth.supabase.rpc('vetit_buyer_payment_status',{p_order_id:orderId});
    return error?{state:'unavailable'}:normalizeRecordedPaymentStatus(data,orderId);
  }catch{return {state:'unavailable'};}
}
/** Read-only, verified-customer-scoped queries. Projection disabled by default. */
export function createBuyerOrderHistoryHandler({authenticate,readPaymentStatus,readCancellationStatus,readReturnIntakes}){
  return async({request,cookies,url})=>{
    try{
      const auth=await authenticate(request,cookies);
      if(auth.state!=='authenticated')return json({state:auth.state==='unavailable'?'unavailable':'unauthorized'},auth.state==='unavailable'?503:401);
      // The expected identity is only a consistency guard, never an authorization scope.
      const expected=request.headers.get('x-vetit-expected-user');
      if(expected!==null&&expected!==auth.user.id)return json({state:'unauthorized'},401);
      const input=normalizeOrderHistoryQuery(url.searchParams);
      let query=auth.supabase.from('orders').select(fields).eq('customer_profile_id',auth.user.id);
      if(input.orderId){
        const result=await query.eq('id',input.orderId).maybeSingle();
        if(result.error)throw Error();if(!result.data)return json({state:'not_found'},404);
        if(result.data.customer_profile_id!==auth.user.id)throw Error();
        const order=normalizeOrderSummary(result.data);
        // Reject a mismatched upstream result before loading any private children.
        if(orderId(order.id)!==input.orderId)throw Error();
        // RLS remains active. Children are loaded only after parent ownership.
        const items=await auth.supabase.from('order_items').select('id,order_id,listing_id,business_id,product_variant_id,title_snapshot,quantity,unit_price_minor,currency_code').eq('order_id',order.id).order('id').limit(101);
        const fulfilments=await auth.supabase.from('fulfilments').select('id,order_id,business_id,status,carrier,tracking_reference,shipped_at,delivered_at').eq('order_id',order.id).order('id').limit(101);
        if(items.error||fulfilments.error||!Array.isArray(items.data)||!Array.isArray(fulfilments.data))throw Error();
        if(items.data.some(row=>row?.order_id!==order.id)||fulfilments.data.some(row=>row?.order_id!==order.id))throw Error();
        const projectedItems=items.data.slice(0,100).map(row=>normalizeOrderItem(row,order.currency_code));
        const projectedFulfilments=fulfilments.data.slice(0,100).map(normalizeOrderFulfilment);
        const parcels=await readBuyerParcels(auth.supabase,projectedItems,projectedFulfilments);
        let payment;
        if(readPaymentStatus){
          try{payment=normalizeRecordedPaymentStatus(await readPaymentStatus({auth,orderId:order.id}),order.id);}
          catch{payment={state:'unavailable'};}
        }
        let cancellation;
        if(readCancellationStatus){try{cancellation=normalizeCancellation(await readCancellationStatus({auth,orderId:order.id}),order.id);}catch{cancellation={state:'unavailable'};}}
        let returns;
        if(readReturnIntakes){try{returns=items.data.length>100?{state:'unavailable'}:normalizeReturnIntakes(await readReturnIntakes({auth,orderId:order.id}),order.id,projectedItems);}catch{returns={state:'unavailable'};}}
        return json({state:'available',order,...(returns?{returns}:{}),...(payment?{payment}:{}),...(cancellation?{cancellation}:{}),items:projectedItems,fulfilments:parcels,truncated:items.data.length>100||fulfilments.data.length>100});
      }
      if(input.cursor)query=query.or(`created_at.lt.${input.cursor.createdAt},and(created_at.eq.${input.cursor.createdAt},id.lt.${input.cursor.id})`);
      const result=await query.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(input.limit+1);
      if(result.error||!Array.isArray(result.data))throw Error();
      if(result.data.some(row=>row?.customer_profile_id!==auth.user.id))throw Error();
      const orders=result.data.slice(0,input.limit).map(normalizeOrderSummary);
      return json({state:'available',orders,nextCursor:result.data.length>input.limit?encodeOrderCursor(orders.at(-1)):null});
    }catch(error){
      if(error instanceof BuyerOrderError&&error.status===400)return json({state:'invalid_request',message:error.message},400);
      return json({state:'unavailable',message:'Order history is temporarily unavailable.'},503);
    }
  };
}
