// Private, disposable-only release after a committed full recovery refund.
// No provider request that changes money, no order or sold-stock restoration.
const id=(v,prefix)=>typeof v==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const amount=v=>Number.isSafeInteger(v)&&v>0;
const manual=reason=>({state:'manual_review',reason});
const results=new Set(['released','already_released','capture_not_eligible','refund_not_eligible','binding_not_eligible','hold_not_eligible','stock_not_eligible']);
export function createRefundedHoldResolution({pool,lookup,enabled=false,environment,databaseMode,accountId}={}){
 if(!enabled)return{resolve:async()=>({state:'disabled'})};
 if(environment!=='test'||databaseMode!=='disposable-test'||!id(accountId,'acc')||typeof pool?.connect!=='function'||
    typeof lookup?.payment!=='function'||typeof lookup?.refund!=='function')throw Error('Disposable payment recovery configuration required.');
 async function tx(work){
  let client,begun=false,committing=false,committed=false,discard=false;
  try{
   client=await pool.connect();
   const {rows:[target]}=await client.query("select current_database() as name, host(inet_server_addr()) as host");
   if(target?.name!=='vetit_payment_inbox_scratch'||target.host!=='127.0.0.1')throw Error();
   await client.query('begin isolation level read committed');begun=true;
   await client.query("set local lock_timeout='2s'");
   await client.query("set local statement_timeout='5s'");
   await client.query("set local idle_in_transaction_session_timeout='8s'");
   const value=await work(client);
   committing=true;await client.query('commit');committed=true;return{state:'committed',value};
  }catch{
   if(begun&&!committed)try{await client.query('rollback');}catch{discard=true;}
   if(committing){discard=true;return{state:'uncertain',reason:'commit_not_confirmed'};}
   if(!begun)discard=true;
   return manual('resolution_transaction_unavailable');
  }finally{if(client)try{client.release(discard);}catch{/* Preserve outcome. */}}
 }
 const scoped=p=>p?.provider==='razorpay'&&p.environment==='test'&&p.accountId===accountId;
 async function resolve(requestId){
  if(!uuid(requestId))return manual('invalid_request');
  const first=await tx(async client=>{
   const {rows}=await client.query(`select f.provider_order_id,f.provider_refund_id,c.payment_id,c.amount_minor
    from vetit_payments.refund_requests f
    join vetit_payments.capture_evidence c using(provider,environment,account_id,provider_order_id)
    join vetit_payments.recovery_captures m using(provider,environment,account_id,provider_order_id)
    where f.provider='razorpay' and f.environment='test' and f.account_id=$1 and f.request_id=$2
    and f.state='processed' and f.reason='payment_recovery' and f.capture_kind='bound'
    and f.amount_minor=c.amount_minor and f.provider_refunded_minor=c.amount_minor
    union all
    select f.provider_order_id,f.provider_refund_id,u.payment_id,u.amount_minor
    from vetit_payments.refund_requests f
    join vetit_payments.unconfirmed_capture_observations u using(provider,environment,account_id,provider_order_id)
    where f.provider='razorpay' and f.environment='test' and f.account_id=$1 and f.request_id=$2
    and f.state='processed' and f.reason='payment_recovery' and f.capture_kind='unconfirmed'
    and f.amount_minor=u.amount_minor and f.provider_refunded_minor=u.amount_minor`,[accountId,requestId]);
   if(rows.length!==1)return null;
   const r=rows[0],n=Number(r.amount_minor);
   return id(r.provider_order_id,'order')&&id(r.provider_refund_id,'rfnd')&&id(r.payment_id,'pay')&&amount(n)?
    {order:r.provider_order_id,refund:r.provider_refund_id,payment:r.payment_id,amount:n}:null;
  });
  if(first.state!=='committed')return first;
  if(!first.value)return manual('full_recovery_refund_not_recorded');
  const e=first.value;let p,r;
  // No database locks while retrieving independently authenticated existing
  // payment and refund; never issue a refund or repeat an unknown action.
  try{[p,r]=await Promise.all([lookup.payment(e.payment),lookup.refund(e.payment,e.refund)]);}
  catch{return manual('provider_lookup_unavailable');}
  if(!scoped(p)||p.id!==e.payment||p.orderId!==e.order||p.currency!=='INR'||p.amountMinor!==e.amount||
     p.status!=='refunded'||p.captured!==true||p.amountRefundedMinor!==e.amount||
     !scoped(r)||r.id!==e.refund||r.paymentId!==e.payment||r.currency!=='INR'||r.amountMinor!==e.amount||r.status!=='processed')
    return manual('provider_full_refund_mismatch');
  const outcome=await tx(async client=>{
   const {rows}=await client.query('select vetit_payments.resolve_refunded_hold($1,$2,$3,$4,$5,$6) as state',[accountId,requestId,e.order,e.payment,e.refund,e.amount]);
   if(rows.length!==1||!results.has(rows[0]?.state))throw Error();
   return rows[0].state;
  });
  if(outcome.state!=='committed')return outcome;
  return ['released','already_released'].includes(outcome.value)?{state:outcome.value}:manual(outcome.value);
 }
 return Object.freeze({resolve});
}
