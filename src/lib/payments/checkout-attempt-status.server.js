// Private loopback-only read projection; no provider I/O, mutation, stock
// action or permission to retry a checkout. Single snapshot, exact owner.
import {validPolicyUuid as uuid} from '../commerce/product-return-policy.js';
import {checkoutAttemptStates} from '../commerce/checkout-attempt-status.js';
export function createTestCheckoutAttemptStatus({enabled=false,databaseMode,environment,accountId,pool}={}){
 if(enabled!==true)return Object.freeze({read:async()=>({state:'unavailable'})});
 if(databaseMode!=='disposable-test'||environment!=='test'||typeof accountId!=='string'||!/^acc_[A-Za-z0-9]{1,96}$/.test(accountId)||typeof pool?.connect!=='function')throw Error('Disposable checkout status configuration required.');
 async function read({holdAttempt,buyerId}={}){
  if(!uuid(holdAttempt)||!uuid(buyerId))return {state:'not_found'};
  let client,done=false,begun=false;
  try{
   client=await pool.connect();
   const {rows:[target]}=await client.query("select current_database() as name, host(inet_server_addr()) as host");
   if(target?.name!=='vetit_payment_inbox_scratch'||target.host!=='127.0.0.1')throw Error();
   await client.query('begin read only');begun=true;
   await client.query("set local statement_timeout='3s'");
   // No provider references or customer data are selected into the application.
   // A missing marker is only absence in this snapshot, not proof of no charge.
   const {rows}=await client.query(`select case
    when i.hold_attempt is null then case when h.consumed_order_id is not null then 'recovery_required' else 'not_recorded' end
    when i.account_id<>$3 or i.buyer_id<>h.buyer then 'not_found'
    when h.consumed_order_id is not null then
      case when r.order_id=h.consumed_order_id and r.hold_attempt=h.attempt and o.id=r.order_id
       and o.customer_profile_id=h.buyer and o.total_minor=i.total_minor and o.currency_code='INR'
       and c.amount_minor=i.total_minor and h.released_at is null then 'order_recorded' else 'recovery_required' end
    when h.released_at is not null then
      case when x.hold_attempt=h.attempt and x.amount_minor=i.total_minor then 'recovery_resolved' else 'recovery_required' end
    when h.expires_at<=clock_timestamp() or i.payable_expires_ms<=floor(extract(epoch from clock_timestamp())*1000)::bigint
      or e.hold_attempt is not null or x.hold_attempt is not null or b.provider_order_id is null then 'recovery_required'
    else 'confirmation_pending' end as state
    from vetit_stock.authoritative_holds h
    left join vetit_payments.checkout_intents i on i.hold_attempt=h.attempt
    left join vetit_payments.checkout_bindings b on b.hold_attempt=h.attempt::text and b.buyer_id=h.buyer::text and b.account_id=i.account_id
      and b.provider='razorpay' and b.environment='test' and b.checkout_digest=i.checkout_digest and b.total_minor=i.total_minor and b.hold_expires_ms=i.payable_expires_ms
    left join vetit_payments.capture_evidence c on (c.provider,c.environment,c.account_id,c.provider_order_id)=(b.provider,b.environment,b.account_id,b.provider_order_id)
    left join vetit_payments.order_receipts r on (r.provider,r.environment,r.account_id,r.provider_order_id)=(b.provider,b.environment,b.account_id,b.provider_order_id)
    left join public.orders o on o.id=r.order_id
    left join vetit_payments.expired_hold_reviews e on e.hold_attempt=h.attempt
    left join vetit_payments.recovery_resolutions x on x.hold_attempt=h.attempt and x.account_id=i.account_id and x.environment='test' and x.provider='razorpay'
    where h.attempt=$1 and h.buyer=$2`,[holdAttempt,buyerId,accountId]);
   if(rows.length>1)throw Error();
   const state=rows[0]?.state??'not_found';
   if(state!=='not_found'&&!checkoutAttemptStates.includes(state))throw Error();
   await client.query('commit');done=true;
   return state==='not_found'?{state}:{apiVersion:1,holdAttempt,state};
  }catch{if(begun&&!done)try{await client.query('rollback');}catch{}return {state:'unavailable'};}
  finally{if(client)try{client.release(!done);}catch{}}
 }
 return Object.freeze({read});
}
