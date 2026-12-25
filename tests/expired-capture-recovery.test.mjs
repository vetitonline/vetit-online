import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createExpiredCaptureRecovery} from '../src/lib/payments/expired-capture-recovery.server.js';
const accountId='acc_Synthetic',bodyDigest='a'.repeat(64),paymentId='pay_Synthetic',orderId='order_Synthetic';
const event={payment_id:paymentId,provider_order_id:orderId,amount_minor:'105000'};
const provider={provider:'razorpay',environment:'test',accountId,id:paymentId,orderId,currency:'INR',amountMinor:105000,status:'captured',captured:true,amountRefundedMinor:0};
function fixture({target={name:'vetit_payment_inbox_scratch',host:'127.0.0.1'},eventRows=[event],payment=provider,lookupFailure=false,result='recovery_capture_recorded',lostCommit=false}={}){
 const commands=[],releases=[];let sessions=0,open=0,lookups=0;
 const pool={async connect(){const session=++sessions;open++;return{
  async query(sql,params){commands.push({session,sql,params});
   if(sql.startsWith('select current_database'))return{rows:[target]};
   if(sql.includes('select e.payment_id')){assert.deepEqual(params,[accountId,bodyDigest]);return{rows:eventRows};}
   if(sql.includes('record_expired_capture')){assert.deepEqual(params,[accountId,bodyDigest,orderId,paymentId,105000]);return{rows:[{state:result}]};}
   if(sql==='commit'&&lostCommit&&session===2)throw Error('private db detail');
   return{rows:[]};
  },release(discard){open--;releases.push(discard);}
 };}};
 const adapter=createExpiredCaptureRecovery({enabled:true,environment:'test',databaseMode:'disposable-test',accountId,pool,lookup:{payment:async id=>{assert.equal(open,0);assert.equal(id,paymentId);lookups++;if(lookupFailure)throw Error('secret provider diagnostic');return payment;}}});
 return{adapter,commands,releases,lookups:()=>lookups};
}
test('disabled, wrong database and invalid events never reach provider or recovery mutation',async()=>{
 assert.equal((await createExpiredCaptureRecovery().record(bodyDigest)).state,'disabled');
 assert.throws(()=>createExpiredCaptureRecovery({enabled:true,environment:'live',accountId}));
 for(const opts of [{target:{name:'unexpected',host:'127.0.0.1'}},{target:{name:'vetit_payment_inbox_scratch',host:'1.2.3.4'}},{eventRows:[]},{eventRows:[{...event,amount_minor:'NaN'}]}]){
  const f=fixture(opts);assert.equal((await f.adapter.record(bodyDigest)).state,'manual_review');assert.equal(f.lookups(),0);assert.equal(f.commands.some(c=>c.sql.includes('record_expired_capture')),false);
 }
 const f=fixture();assert.equal((await f.adapter.record('bad')).reason,'invalid_event');assert.equal(f.commands.length,0);
});
test('independent payment lookup must exactly match the stored event and be captured and unrefunded',async()=>{
 for(const payment of [{...provider,id:'pay_Other'},{...provider,orderId:'order_Other'},{...provider,amountMinor:1},{...provider,accountId:'acc_Other'},{...provider,environment:'live'},{...provider,status:'authorized'},{...provider,amountRefundedMinor:1}]){
  const f=fixture({payment});assert.equal((await f.adapter.record(bodyDigest)).reason,'provider_mismatch_or_refunded');assert.equal(f.lookups(),1);assert.ok(!f.commands.some(c=>c.sql.includes('record_expired_capture')));
 }
 const f=fixture({lookupFailure:true});const r=await f.adapter.record(bodyDigest);assert.equal(r.reason,'provider_lookup_unavailable');assert.doesNotMatch(JSON.stringify(r),/secret/);
});
test('recovery marker only reports the private committed receipt and handles repeat or conflict',async()=>{
 for(const state of ['recovery_capture_recorded','already_recorded','identifier_conflict','hold_not_eligible']){
  const f=fixture({result:state});const r=await f.adapter.record(bodyDigest);
  assert.equal(r.state,['recovery_capture_recorded','already_recorded'].includes(state)?state:'manual_review');
  assert.equal(f.commands.filter(c=>c.sql==='commit').length,2);
  assert.doesNotMatch(JSON.stringify(r),/pay_Synthetic|order_Synthetic|acc_Synthetic/);
 }
});
test('invalid or uncertain commit is not reported as recovery recorded',async()=>{
 const invalid=fixture({result:'invented'});assert.equal((await invalid.adapter.record(bodyDigest)).state,'manual_review');assert.ok(invalid.commands.some(c=>c.sql==='rollback'));
 const lost=fixture({lostCommit:true});assert.deepEqual(await lost.adapter.record(bodyDigest),{state:'uncertain',reason:'commit_not_confirmed'});assert.equal(lost.releases.at(-1),true);
});
test('isolated SQL keeps recovery-only capture immutable and blocks consumption, order receipt and public execution',()=>{
 const sql=readFileSync(new URL('../docs/offline/payment-recovery-capture.sql',import.meta.url),'utf8');
 assert.match(sql,/current_database\(\) <> 'vetit_payment_inbox_scratch'/);
 assert.match(sql,/expired_hold_reviews\(hold_attempt\)/);
 assert.match(sql,/coalesce\(\(e.decision='capture_candidate'/);
 assert.match(sql,/h.expires_at>clock_timestamp\(\)/);
 assert.match(sql,/reject_recovery_consumption before update of consumed_order_id/);
 assert.match(sql,/reject_recovery_order before insert or update/);
 assert.match(sql,/immutable_recovery_capture before update or delete/);
 assert.match(sql,/enable row level security/);assert.match(sql,/revoke execute/);
 assert.doesNotMatch(sql,/grant\s+(?:execute|select|all)|insert into public.orders|update public.inventory_levels|insert into vetit_payments.refund_requests/i);
});
