import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRefundedHoldResolution} from '../src/lib/payments/refunded-hold-resolution.server.js';
const accountId='acc_Synthetic',requestId='a0000000-0000-4000-8000-000000000001',orderId='order_Synthetic',paymentId='pay_Synthetic',refundId='rfnd_Synthetic';
const local={provider_order_id:orderId,provider_refund_id:refundId,payment_id:paymentId,amount_minor:'105000'};
const scoped={provider:'razorpay',environment:'test',accountId};
const payment={...scoped,id:paymentId,orderId,currency:'INR',amountMinor:105000,amountRefundedMinor:105000,status:'refunded',captured:true};
const refund={...scoped,id:refundId,paymentId,currency:'INR',amountMinor:105000,status:'processed'};
function fixture({target={name:'vetit_payment_inbox_scratch',host:'127.0.0.1'},rows=[local],p=payment,r=refund,lookupFailure=false,result='released',lostCommit=false}={}){
 let connections=0,open=0,lookups=0;const queries=[],releases=[];
 const pool={async connect(){const session=++connections;open++;return{
  async query(sql,params){queries.push({session,sql,params});
   if(sql.startsWith('select current_database'))return{rows:[target]};
   if(sql.includes('select f.provider_order_id')){assert.deepEqual(params,[accountId,requestId]);return{rows};}
   if(sql.includes('resolve_refunded_hold')){assert.deepEqual(params,[accountId,requestId,orderId,paymentId,refundId,105000]);return{rows:[{state:result}]};}
   if(sql==='commit'&&lostCommit&&session===2)throw Error('private connection detail');
   return{rows:[]};
  },release(discard){open--;releases.push(discard);}
 };}};
 const adapter=createRefundedHoldResolution({pool,enabled:true,environment:'test',databaseMode:'disposable-test',accountId,lookup:{
  payment:async id=>{assert.equal(id,paymentId);assert.equal(open,0);lookups++;if(lookupFailure)throw Error('private provider error');return p;},
  refund:async(id,ref)=>{assert.equal(id,paymentId);assert.equal(ref,refundId);assert.equal(open,0);lookups++;return r;}
 }});
 return{adapter,queries,releases,lookups:()=>lookups};
}
test('disabled, invalid or nonlocal resolution cannot contact a provider',async()=>{
 assert.equal((await createRefundedHoldResolution().resolve(requestId)).state,'disabled');
 assert.throws(()=>createRefundedHoldResolution({enabled:true,environment:'live'}));
 for(const opts of [{target:{name:'wrong',host:'127.0.0.1'}},{target:{name:'vetit_payment_inbox_scratch',host:'1.1.1.1'}},{rows:[]},{rows:[{...local,amount_minor:'bad'}]}]){
  const f=fixture(opts);assert.equal((await f.adapter.resolve(requestId)).state,'manual_review');assert.equal(f.lookups(),0);assert.ok(!f.queries.some(q=>q.sql.includes('resolve_refunded_hold')));
 }
 const f=fixture();assert.equal((await f.adapter.resolve('not-a-request')).reason,'invalid_request');assert.equal(f.queries.length,0);
});
test('both full reconciled provider payment and processed exact refund are required',async()=>{
 for(const opts of [{p:{...payment,amountRefundedMinor:104999}},{p:{...payment,status:'captured'}},{p:{...payment,orderId:'order_Other'}},{r:{...refund,status:'pending'}},{r:{...refund,amountMinor:1}},{r:{...refund,paymentId:'pay_Other'}},{r:{...refund,accountId:'acc_Other'}}]){
  const f=fixture(opts);assert.equal((await f.adapter.resolve(requestId)).reason,'provider_full_refund_mismatch');assert.equal(f.lookups(),2);assert.ok(!f.queries.some(q=>q.sql.includes('resolve_refunded_hold')));
 }
 const f=fixture({lookupFailure:true});assert.deepEqual(await f.adapter.resolve(requestId),{state:'manual_review',reason:'provider_lookup_unavailable'});
});
test('only verified committed release or existing receipt is success; SQL drift is manual',async()=>{
 for(const result of ['released','already_released','stock_not_eligible','hold_not_eligible','refund_not_eligible']){
  const f=fixture({result});const r=await f.adapter.resolve(requestId);assert.equal(r.state,['released','already_released'].includes(result)?result:'manual_review');
  assert.equal(f.queries.filter(q=>q.sql==='commit').length,2);assert.doesNotMatch(JSON.stringify(r),/Synthetic/);
 }
});
test('bad receipt or lost release acknowledgement does not report free stock',async()=>{
 const bad=fixture({result:'unknown'});assert.equal((await bad.adapter.resolve(requestId)).state,'manual_review');assert.ok(bad.queries.some(q=>q.sql==='rollback'));
 const lost=fixture({lostCommit:true});assert.deepEqual(await lost.adapter.resolve(requestId),{state:'uncertain',reason:'commit_not_confirmed'});assert.equal(lost.releases.at(-1),true);
});
test('SQL release requires full approved processed event, exact stock and same-transaction immutable receipt',()=>{
 const sql=readFileSync(new URL('../docs/offline/payment-recovery-resolution.sql',import.meta.url),'utf8');
 assert.match(sql,/current_database\(\) <> 'vetit_payment_inbox_scratch'/);
 assert.match(sql,/host\(inet_server_addr\(\)\) is distinct from '127.0.0.1'/);
 assert.match(sql,/f.reason<>'payment_recovery' or f.state<>'processed'/);
 assert.match(sql,/e.decision is distinct from 'refund_candidate'/);
 assert.match(sql,/quantity_reserved<outstanding/);assert.match(sql,/stock_location is null for update/);
 assert.match(sql,/release_xid=pg_current_xact_id\(\)/);assert.match(sql,/immutable_recovery_resolution before update or delete/);
 assert.match(sql,/perform vetit_stock.release_authoritative/);
 assert.doesNotMatch(sql,/update public.inventory_levels|insert into public.orders|grant\s+(?:execute|select|all)|insert into vetit_payments.refund_requests/i);
});

test('shared recovery resolution reuses the same verification and stock transaction for both capture kinds',()=>{
 const sql=readFileSync(new URL('../docs/offline/payment-recovery-resolution.sql',import.meta.url),'utf8');
 const ledger=readFileSync(new URL('../docs/offline/payment-refund-ledger.sql',import.meta.url),'utf8');
 assert.match(ledger,/foreign key\(account_id,unconfirmed_order_id,amount_minor\)/);
 assert.match(ledger,/one_unconfirmed_recovery_refund/);
 assert.match(sql,/guard_unconfirmed_refund_request before insert or update or delete/);
 assert.match(sql,/guard_recovery_resolution_receipt before insert/);
 assert.match(sql,/target_kind='unconfirmed'/);
 assert.match(sql,/target_hold:=u.hold_attempt/);
 assert.match(sql,/f.capture_kind is distinct from target_kind/);
});
