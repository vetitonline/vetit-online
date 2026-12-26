import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createAppointmentRefundRehearsal} from '../src/lib/payments/appointment-refund.server.js';
import {projectAppointmentFinance,appointmentFinanceLines,normalizeAppointmentFinanceQueue} from '../src/lib/services/appointment-finance.js';
const booking='10000000-0000-4000-8000-000000000001',intent='10000000-0000-4000-8000-000000000002';
const configuration={environment:'test',accountId:'acc_RefundFixture',secret:'synthetic-refund-key'};
const scope={provider:'razorpay',environment:'test',accountId:configuration.accountId};
const pay={...scope,id:'pay_Appointment',orderId:'order_Appointment',currency:'INR',amountMinor:25000,amountRefundedMinor:12500,status:'captured',captured:true};
const refund={...scope,id:'rfnd_Appointment',paymentId:pay.id,currency:'INR',amountMinor:12500,status:'processed'};
const input={bookingId:booking,revision:2,reviewerId:booking,amountMinor:12500};
function delivery({name='refund.processed',status='processed',amount=12500,signature}={}){
 const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:scope.accountId,event:name,created_at:1760000000,payload:{refund:{entity:{entity:'refund',id:refund.id,payment_id:pay.id,status,amount,currency:'INR'}}}}));
 return {rawBody,signature:signature??createHmac('sha256',configuration.secret).update(rawBody).digest('hex'),eventId:'evt_refund_fixture'};
}
function fixture({db={name:'vetit_disposable_marketplace_refund',host:'127.0.0.1'},r=refund,p=pay,commitFailure=false}={}){
 const calls=[],network=[];let open=0;
 const pool=role=>({connect:async()=>({query:async(q,args)=>{
  calls.push({role,q,args});if(q.startsWith('begin'))open++;
  if(q==='commit'||q==='rollback'){if(q==='commit'&&commitFailure)throw Error('commit uncertain');open--;}
  if(q.includes('current_database'))return{rows:[db]};
  if(q.includes('reserve_refund_intent'))return{rows:[{result:{state:'reserved',intentId:intent,paymentId:pay.id,amountMinor:12500,currency:'INR'}}]};
  if(q.includes('bind_refund_evidence'))return{rows:[{result:{state:'bound'}}]};
  if(q.includes('record_refund_evidence'))return{rows:[{result:{state:'refund_recorded'}}]};
  return{rows:[]};
 },release:destroy=>calls.push({role,q:'release',destroy})})});
 const options={enabled:true,databaseMode:'disposable-test',configuration,reviewerPool:pool('reviewer'),workerPool:pool('worker'),lookup:{
  refund:async(...args)=>{assert.equal(open,0);network.push(['refund',...args]);return r;},
  payment:async(...args)=>{assert.equal(open,0);network.push(['payment',...args]);return p;}
 }};
 return {options,adapter:createAppointmentRefundRehearsal(options),calls,network};
}
test('refund reservation uses separate trusted reviewer role and never calls provider',async()=>{
 const f=fixture();assert.deepEqual(await f.adapter.reserve(input),{state:'reserved',intentId:intent,paymentId:pay.id,amountMinor:12500,currency:'INR'});
 assert.equal(f.network.length,0);assert.ok(f.calls.some(x=>x.role==='reviewer'&&x.q==='set local role vetit_appointment_refund_reviewer'));
 assert.throws(()=>createAppointmentRefundRehearsal({...f.options,enabled:false}));assert.throws(()=>createAppointmentRefundRehearsal({...f.options,configuration:{...configuration,environment:'live'}}));
 await assert.rejects(()=>f.adapter.reserve({...input,amountMinor:0}));
});
test('bind and record require independent exact refund and payment lookup and commit',async()=>{
 const f=fixture();
 assert.deepEqual(await f.adapter.bind({intentId:intent,paymentId:pay.id,providerRefundId:refund.id}),{state:'bound'});
 assert.deepEqual(await f.adapter.recordRefund(delivery()),{state:'refund_recorded'});
 assert.deepEqual(f.network,[['refund',pay.id,refund.id],['refund',pay.id,refund.id],['payment',pay.id]]);
 const call=f.calls.find(x=>x.q.includes('record_refund_evidence'));assert.equal(call.role,'worker');assert.match(call.args[2],/^[0-9a-f]{64}$/);assert.deepEqual(call.args.slice(3),[pay.orderId,pay.id,refund.id,12500,25000,12500,1760000000]);
 assert.ok(f.calls.some(x=>x.q==='set local role vetit_appointment_refund_worker'));
});
test('wrong account, refund identity, amount, state or payment lookup cannot record',async()=>{
 for(const r of [{...refund,accountId:'acc_Other'},{...refund,paymentId:'pay_Other'},{...refund,id:'rfnd_Other'},{...refund,amountMinor:1},{...refund,status:'pending'}]){
  const f=fixture({r});assert.equal((await f.adapter.recordRefund(delivery())).state,'review_required');assert.ok(!f.calls.some(x=>x.q.includes('record_refund_evidence')));
 }
 for(const p of [{...pay,accountId:'acc_Other'},{...pay,id:'pay_Other'},{...pay,captured:false},{...pay,amountRefundedMinor:30000},{...pay,status:'failed'}]){
  const f=fixture({p});assert.equal((await f.adapter.recordRefund(delivery())).state,'review_required');assert.ok(!f.calls.some(x=>x.q.includes('record_refund_evidence')));
 }
 const f=fixture();await assert.rejects(()=>f.adapter.recordRefund(delivery({signature:'0'.repeat(64)})));assert.equal(f.network.length,0);
 assert.equal((await f.adapter.recordRefund(delivery({name:'refund.created',status:'pending'}))).state,'review_required');assert.equal(f.network.length,0);
});
test('wrong aggregate is forwarded for durable manual review; a non-disposable database or uncertain commit cannot be acknowledged',async()=>{
 const f=fixture({p:{...pay,amountRefundedMinor:16000}});
 await f.adapter.recordRefund(delivery());assert.equal(f.calls.find(x=>x.q.includes('record_refund_evidence')).args[8],16000);
 for(const db of [{name:'production',host:'127.0.0.1'},{name:'vetit_disposable_marketplace_refund',host:'10.1.1.1'}]){
  const invalid=fixture({db});await assert.rejects(()=>invalid.adapter.recordRefund(delivery()));assert.equal(invalid.network.length,0);
 }
 const uncertain=fixture({commitFailure:true});await assert.rejects(()=>uncertain.adapter.reserve(input));assert.ok(uncertain.calls.some(x=>x.q==='rollback'));assert.ok(uncertain.calls.some(x=>x.q==='release'&&x.destroy));
});
test('exact provider-reported full or partial refund is shown on every shared customer/staff view without claiming bank settlement',()=>{
 const b={id:booking,lifecycle_revision:2,currency_code:'INR',price_minor:25000};
 const row={bookingId:booking,revision:2,currency:'INR',paymentState:'captured',amountMinor:25000,refund:{action:'refund',status:'completed',requestedMinor:12500,retainedMinor:12500},reviewRequired:false,providerRefund:{status:'processed',amountMinor:12500,providerReference:'secret'}};
 const project=r=>projectAppointmentFinance({finance:[r]},b);
 const partial=project(row);assert.deepEqual(partial.providerRefund,{status:'processed',amountMinor:12500});
 assert.match(appointmentFinanceLines(partial).join(' '),/Provider-reported refund processed/);assert.match(appointmentFinanceLines(partial).join(' '),/does not confirm a bank payment or refund/);assert.doesNotMatch(appointmentFinanceLines(partial).join(' '),/Cancellation payment action requires review/);
 const full=project({...row,paymentState:'refunded',refund:{...row.refund,requestedMinor:25000,retainedMinor:0},providerRefund:{status:'processed',amountMinor:25000}});assert.equal(full.providerRefund.amountMinor,25000);
 assert.match(appointmentFinanceLines(full,'hi').join(' '),/रिफंड संसाधित/);
 for(const bad of [{...row,providerRefund:undefined},{...row,providerRefund:{status:'processed',amountMinor:1}},{...row,paymentState:'refunded'},{...row,reviewRequired:true},{...row,providerRefund:{status:'settled',amountMinor:12500}}])assert.equal(project(bad).paymentState,'unavailable');
 const legacy=project({...row,reviewRequired:true,providerRefund:undefined});assert.match(appointmentFinanceLines(legacy).join(' '),/requires review/);
 const staff=normalizeAppointmentFinanceQueue({state:'available',rows:[{...row,requestedAt:'2026-12-26T08:00:00Z'}],more:false});assert.equal(staff.rows[0].providerRefund.amountMinor,12500);
});
