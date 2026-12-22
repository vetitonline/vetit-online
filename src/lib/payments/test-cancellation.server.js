// Disposable Test-only approved cancellation and unshipped stock restoration.
// No refund initiation, public route, return inspection or seller settlement.
import {randomUUID} from 'node:crypto';
const id=v=>typeof v==='string'&&/^order_[A-Za-z0-9]{1,96}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const fail=()=>{throw Error('Test cancellation transaction not confirmed');};
const review=reason=>({state:'manual_review',reason});
const where='provider=$1 and environment=$2 and account_id=$3 and provider_order_id=$4';
export function createTestCancellation({pool,enabled=false,databaseMode,environment,accountId}={}){
 if(enabled!==true||databaseMode!=='disposable-test'||environment!=='test'||typeof accountId!=='string'||
   !/^acc_[A-Za-z0-9]{1,96}$/.test(accountId)||typeof pool?.connect!=='function')fail();
 const scope=['razorpay','test',accountId];
 async function tx(work){
  const client=await pool.connect();let committed=false;
  try{
   await client.query('begin isolation level read committed');
   const {rows:[db]}=await client.query('select current_database() as database_name');
   if(db?.database_name!=='vetit_payment_inbox_scratch')fail();
   const result=await work(client);await client.query('commit');committed=true;return result;
  }catch(e){try{await client.query('rollback');}catch{}throw e;}finally{client.release(!committed);}
 }
 async function now(client){
  const {rows:[r]}=await client.query('select floor(extract(epoch from clock_timestamp())*1000)::bigint as now_ms');
  const n=Number(r?.now_ms);if(!Number.isSafeInteger(n)||n<0)fail();return n;
 }
 async function write(client,sql,params){
  const r=await client.query(sql,params);if(r.rows.length!==1)fail();
 }
 async function read(client,params){
  // Same capture lock as refund and order transactions. Lock fulfilments
  // before the order, matching the existing seller shipment lock order.
  const {rows:[c]}=await client.query(`select * from vetit_payments.capture_evidence where ${where} for update`,params);
  if(!c)return null;
  const {rows:[binding]}=await client.query(`select * from vetit_payments.checkout_bindings where ${where}`,params);
  const {rows:[receipt]}=await client.query(`select * from vetit_payments.order_receipts where ${where}`,params);
  if(!receipt)return null;
  if(!binding||!uuid(receipt.order_id)||receipt.hold_attempt!==binding.hold_attempt||
     !positive(Number(c.amount_minor))||Number(c.amount_minor)!==Number(binding.total_minor))fail();
  const {rows:[cancel]}=await client.query(`select * from vetit_payments.cancellation_requests where ${where}`,params);
  if(cancel&&cancel.order_id!==receipt.order_id)fail();
  const {rows:refunds}=await client.query(`select * from vetit_payments.refund_requests where ${where}`,params);
  const {rows:fulfilments}=await client.query('select * from public.fulfilments where order_id=$1 order by id for update',[receipt.order_id]);
  const {rows:[order]}=await client.query('select * from public.orders where id=$1 for update',[receipt.order_id]);
  const {rows:[payment]}=await client.query(`select * from public.payments where order_id=$1 and provider='razorpay' and provider_payment_reference=$2 for update`,[receipt.order_id,c.payment_id]);
  if(!order||order.customer_profile_id!==binding.buyer_id||order.market_code!=='IN'||order.currency_code!=='INR'||
     Number(order.total_minor)!==Number(c.amount_minor)||!payment||payment.customer_profile_id!==binding.buyer_id||
     Number(payment.amount_minor)!==Number(c.amount_minor)||payment.currency_code!=='INR')fail();
  return {c,binding,receipt,cancel,refunds,fulfilments,order,payment};
 }
 function unshipped(fulfilments,status){
  return fulfilments.length>0&&fulfilments.every(f=>f.status===status&&f.shipped_at==null&&f.delivered_at==null&&f.carrier==null&&f.tracking_reference==null);
 }
 async function exactLines(client,s){
  // An order item must match the consumed hold and its original negative
  // inventory movement. No variant re-resolution after sale or guessed SKU.
  const {rows:[hold]}=await client.query(`select * from vetit_stock.authoritative_holds where attempt=$1 and buyer=$2 for update`,[s.binding.hold_attempt,s.binding.buyer_id]);
  if(!hold||hold.consumed_order_id!==s.receipt.order_id||hold.released_at!==null)return null;
  const accepted=typeof hold.accepted_quote==='string'?JSON.parse(hold.accepted_quote):hold.accepted_quote;
  const {rows:lines}=await client.query(`select * from public.order_items where order_id=$1 order by id for update`,[s.receipt.order_id]);
  if(!accepted||Array.isArray(accepted)||typeof accepted!=='object'||!lines.length||Object.keys(accepted).length!==lines.length)return null;
  let subtotal=0;const stock=new Set(),result=[];
  const sellers=new Set(lines.map(l=>l.business_id));
  if(s.fulfilments.length!==sellers.size||new Set(s.fulfilments.map(f=>f.business_id)).size!==sellers.size||
     s.fulfilments.some(f=>!sellers.has(f.business_id)))return null;
  for(const line of lines){
   const {rows:moves}=await client.query(`select * from public.inventory_movements where related_order_item_id=$1 for update`,[line.id]);
   if(moves.length!==1)return null;
   const move=moves[0],sku=move.inventory_level_id,quantity=Number(line.quantity),unit=Number(line.unit_price_minor);
   if(!uuid(sku)||stock.has(sku)||!uuid(line.id)||!positive(quantity)||!positive(unit)||line.currency_code!=='INR'||
      move.reason!=='synthetic_paid_test_order'||Number(move.quantity_change)!==-quantity||
      move.product_variant_id!==line.product_variant_id||move.actor_profile_id!==s.binding.buyer_id)return null;
   const a=accepted[sku];
   if(!a||a.listing!==line.listing_id||a.variant!==line.product_variant_id||a.seller!==line.business_id||a.qty!==quantity||a.unitPaise!==unit)return null;
   subtotal+=quantity*unit;if(!Number.isSafeInteger(subtotal))return null;
   stock.add(sku);result.push({sku,quantity,line});
  }
  if(subtotal!==Number(s.binding.subtotal_minor)||subtotal!==Number(s.order.subtotal_minor))return null;
  return result.sort((a,b)=>a.sku.localeCompare(b.sku));
 }
 // Caller must supply an authorized staff approval and immutable request ID.
 // First stop all pending fulfilments; refund is not yet represented as complete.
 async function freeze({providerOrderId,requestId,actorId}){
  if(!id(providerOrderId)||!uuid(requestId)||!uuid(actorId))fail();
  const params=[...scope,providerOrderId];
  return tx(async client=>{
   const s=await read(client,params);if(!s)return review('order_not_confirmed');
   if(s.cancel){
    if(s.cancel.request_id!==requestId||s.cancel.actor_id!==actorId)fail();
    return {state:s.cancel.state==='restored'?'already_restored':'already_frozen',orderId:s.receipt.order_id};
   }
   if(s.order.order_status!=='confirmed'||s.payment.status!=='captured'||s.refunds.length||!unshipped(s.fulfilments,'pending'))return review('not_unshipped_cancellable');
   if(!await exactLines(client,s))return review('order_stock_mismatch');
   for(const f of s.fulfilments){
    await write(client,`update public.fulfilments set status='cancelled',updated_at=clock_timestamp() where id=$1 and status='pending' returning id`,[f.id]);
    await write(client,`insert into public.fulfilment_events(id,fulfilment_id,actor_profile_id,previous_status,new_status)
     values($1,$2,$3,'pending','cancelled') returning id`,[randomUUID(),f.id,actorId]);
   }
   await write(client,`update public.orders set order_status='cancelled',updated_at=clock_timestamp() where id=$1 and order_status='confirmed' returning id`,[s.receipt.order_id]);
   await write(client,`insert into vetit_payments.cancellation_requests(provider,environment,account_id,provider_order_id,request_id,order_id,actor_id,state,created_at_ms)
    values($1,$2,$3,$4,$5,$6,$7,'awaiting_refund',$8) returning request_id`,[...params,requestId,s.receipt.order_id,actorId,await now(client)]);
   return {state:'cancelled_awaiting_refund',orderId:s.receipt.order_id};
  });
 }
 async function restore({providerOrderId,requestId}){
  if(!id(providerOrderId)||!uuid(requestId))fail();
  const params=[...scope,providerOrderId];
  return tx(async client=>{
   const s=await read(client,params);if(!s?.cancel)return review('no_approved_cancellation');
   if(s.cancel.request_id!==requestId)fail();
   if(s.cancel.state==='restored')return {state:'already_restored',orderId:s.receipt.order_id};
   const refund=s.refunds[0];
   if(s.refunds.length!==1||refund.request_id!==requestId||refund.reason!=='customer_cancellation'||refund.state!=='processed'||
      Number(refund.amount_minor)!==Number(s.c.amount_minor)||Number(refund.provider_refunded_minor)!==Number(s.c.amount_minor)||
      s.payment.status!=='refunded')return review('full_cancellation_refund_required');
   if(s.order.order_status!=='cancelled'||!unshipped(s.fulfilments,'cancelled'))return review('fulfilment_changed');
   const lines=await exactLines(client,s);if(!lines)return review('order_stock_mismatch');
   for(const {sku,quantity,line} of lines){
    // Restore on-hand only; the original reservation was consumed at sale.
    // Never touch another seller, stock location or reserved quantities.
    await write(client,`update public.inventory_levels set quantity_on_hand=quantity_on_hand+$4,updated_at=clock_timestamp()
     where id=$1 and business_id=$2 and product_variant_id=$3 and stock_location is null
     and quantity_on_hand<=10000000-$4 returning id`,[sku,line.business_id,line.product_variant_id,quantity]);
    await write(client,`insert into public.inventory_movements(id,inventory_level_id,product_variant_id,actor_profile_id,related_order_item_id,quantity_change,reason)
     values($1,$2,$3,$4,$5,$6,'synthetic_unshipped_cancellation') returning id`,[randomUUID(),sku,line.product_variant_id,s.cancel.actor_id,line.id,quantity]);
   }
   await write(client,`update vetit_payments.cancellation_requests set state='restored',completed_at_ms=$5 where ${where} and state='awaiting_refund' returning request_id`,[...params,await now(client)]);
   return {state:'cancelled_refunded_stock_restored',orderId:s.receipt.order_id};
  });
 }
 return Object.freeze({freeze,restore});
}
