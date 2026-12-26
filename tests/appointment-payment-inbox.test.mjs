import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createAppointmentPaymentInbox} from '../src/lib/payments/appointment-payment-inbox.server.js';
import {createRazorpayTestLookup} from '../src/lib/payments/razorpay-lookup.server.js';
import {normalizeAppointmentFinanceQueue} from '../src/lib/services/appointment-finance.js';
import {notificationLabel} from '../mobile/src/appointment-notifications.js';
const configuration={environment:'test',accountId:'acc_InboxFixture',secret:'synthetic-inbox-secret'};
const scope={provider:'razorpay',environment:'test',accountId:configuration.accountId};
const e={...scope,eventId:'evt_Appointment',bodyDigest:'a'.repeat(64),occurredAt:1760000000,kind:'payment',status:'captured',paymentId:'pay_Appointment',providerOrderId:'order_Appointment',currency:'INR',amountMinor:25000};
const payment={...scope,id:e.paymentId,orderId:e.providerOrderId,currency:'INR',amountMinor:25000,amountRefundedMinor:0,status:'captured',captured:true,contact:'private'};
const order={...scope,id:e.providerOrderId,receipt:'va_'+'1'.repeat(32),currency:'INR',amountMinor:25000,paidMinor:25000,dueMinor:0,attempts:1,status:'paid',notes:{secret:'private'}};
const token='10000000-0000-4000-8000-000000000001';
function signed(){
 const rawBody=Buffer.from(JSON.stringify({entity:'event',account_id:scope.accountId,event:'payment.captured',created_at:e.occurredAt,payload:{payment:{entity:{entity:'payment',id:e.paymentId,order_id:e.providerOrderId,amount:e.amountMinor,currency:'INR',status:'captured',captured:true,email:'private@example.invalid'}}}}));
 return {rawBody,signature:createHmac('sha256',configuration.secret).update(rawBody).digest('hex'),eventId:e.eventId};
}
function fixture({event=e,known=true,db={name:'vetit_disposable_marketplace_inbox',host:'127.0.0.1'},lookupFailure=false,finishFailure=false,receiptMismatch=false}={}){
 const calls=[],network=[];let open=0,finishing=false;
 const pool=role=>({connect:async()=>({query:async(q,args)=>{
  calls.push({role,q,args});if(q.startsWith('begin')){open++;finishing=false;}
  if(q==='commit'||q==='rollback'){if(q==='commit'&&finishing&&finishFailure)throw Error('uncertain commit');open--;}
  if(q.includes('current_database'))return{rows:[db]};
  if(q.includes('store_payment_event')){const input=JSON.parse(args[0]);return{rows:[{result:{state:'stored',provider:input.provider,environment:input.environment,accountId:input.accountId,eventId:input.eventId,bodyDigest:receiptMismatch?'b'.repeat(64):input.bodyDigest}}]};}
  if(q.includes('claim_payment_event'))return{rows:[{result:event?{state:'claimed',token,attempt:1,bindingKnown:known,event}:{state:'idle'}}]};
  if(q.includes('retry_payment_event'))return{rows:[{result:{state:'pending'}}]};
  if(q.includes('finish_payment_event')){finishing=true;return{rows:[{result:{state:'processed',outcome:'capture_recorded'}}]};}
  return{rows:[]};
 },release:destroy=>calls.push({role,q:'release',destroy})})});
 const options={enabled:true,databaseMode:'disposable-test',configuration,intakePool:pool('intake'),workerPool:pool('worker'),lookup:{
  payment:async id=>{assert.equal(open,0);network.push(['payment',id]);if(lookupFailure)throw Error('unavailable');return payment;},
  refund:async(...args)=>{assert.equal(open,0);network.push(['refund',...args]);return {...scope,id:'rfnd_Appointment',paymentId:e.paymentId,currency:'INR',amountMinor:12500,status:'processed'};},
  appointmentOrderCandidate:async id=>{assert.equal(open,0);network.push(['order',id]);return order;}
 }};
 return {options,adapter:createAppointmentPaymentInbox(options),calls,network};
}
test('signed intake requires durable canonical receipt and separate intake role; raw body and PII never persist',async()=>{
 const f=fixture();assert.deepEqual(await f.adapter.accept(signed()),{state:'stored'});assert.equal(f.network.length,0);
 const stored=f.calls.find(c=>c.q.includes('store_payment_event'));assert.equal(stored.role,'intake');assert.doesNotMatch(stored.args[0],/private@example|synthetic-inbox-secret|signature|rawBody/);
 const invalid=fixture();await assert.rejects(()=>invalid.adapter.accept({...signed(),signature:'0'.repeat(64)}));assert.equal(invalid.calls.length,0);
 await assert.rejects(()=>fixture({receiptMismatch:true}).adapter.accept(signed()));
 assert.throws(()=>createAppointmentPaymentInbox({...f.options,enabled:false}));assert.throws(()=>createAppointmentPaymentInbox({...f.options,configuration:{...configuration,environment:'live'}}));
});
test('known capture uses one independent lookup and atomic finish with lease, never caller event fields or raw provider PII',async()=>{
 const f=fixture();assert.deepEqual(await f.adapter.runOne(),{state:'processed',outcome:'capture_recorded'});assert.deepEqual(f.network,[['payment',e.paymentId]]);
 const finish=f.calls.find(c=>c.q.includes('finish_payment_event'));assert.equal(finish.role,'worker');assert.deepEqual(finish.args.slice(0,4),[scope.accountId,e.bodyDigest,token,1]);assert.doesNotMatch(JSON.stringify(finish.args),/private|contact/);assert.equal(finish.args[6],null);
});
test('unknown order correlation uses only exact independently fetched appointment receipt, and refund uses both lookups',async()=>{
 const f=fixture({known:false});await f.adapter.runOne();assert.deepEqual(f.network,[['payment',e.paymentId],['order',e.providerOrderId]]);
 assert.equal(JSON.parse(f.calls.find(c=>c.q.includes('finish_payment_event')).args[6]).receipt,order.receipt);assert.doesNotMatch(f.calls.find(c=>c.q.includes('finish_payment_event')).args[6],/notes|private/);
 const refund={...e,kind:'refund',status:'processed',refundId:'rfnd_Appointment',amountMinor:12500,providerOrderId:undefined};
 const r=fixture({event:refund});await r.adapter.runOne();assert.deepEqual(r.network,[['refund',e.paymentId,refund.refundId],['payment',e.paymentId]]);
});
test('lookup failure schedules bounded DB retry; uncertain completion cannot be blindly retried; nonterminal is lookup-free',async()=>{
 const f=fixture({lookupFailure:true});assert.deepEqual(await f.adapter.runOne(),{state:'pending'});assert.ok(f.calls.some(c=>c.q.includes('retry_payment_event')));assert.ok(!f.calls.some(c=>c.q.includes('finish_payment_event')));
 const uncertain=fixture({finishFailure:true});await assert.rejects(()=>uncertain.adapter.runOne());assert.ok(!uncertain.calls.some(c=>c.q.includes('retry_payment_event')));
 const observe=fixture({event:{...e,status:'authorized'}});await observe.adapter.runOne();assert.equal(observe.network.length,0);
 const idle=fixture({event:null});assert.deepEqual(await idle.adapter.runOne(),{state:'idle'});
 for(const db of [{name:'production',host:'127.0.0.1'},{name:'vetit_disposable_marketplace_inbox',host:'10.1.0.2'}]){
  const invalid=fixture({db});await assert.rejects(()=>invalid.adapter.runOne());assert.equal(invalid.network.length,0);
 }
});
test('provider order candidate lookup is read-only and never treats product receipt as appointment',async()=>{
 let receipt=order.receipt;const calls=[];
 const lookup=createRazorpayTestLookup({enabled:true,environment:'test',accountId:scope.accountId,keyId:'rzp_test_Inbox',keySecret:'synthetic',fetchImpl:async(url,options)=>{
  calls.push([url,options.method]);return new Response(JSON.stringify({entity:'order',id:order.id,receipt,currency:'INR',status:'paid',amount:25000,amount_paid:25000,amount_due:0,attempts:1}),{headers:{'content-type':'application/json'}});
 }});
 const found=await lookup.appointmentOrderCandidate(order.id);assert.equal(found.receipt,receipt);receipt='vt_'+'1'.repeat(32);assert.equal(await lookup.appointmentOrderCandidate(order.id),null);assert.ok(calls.every(x=>x[1]==='GET'));
});
test('staff inbox counts are strict and privacy-minimal, native notices distinguish payment and provider refund evidence',()=>{
 const inbox={awaiting:2,reviewRequired:3,exhausted:1,unlinked:2,secret:'private'};
 assert.deepEqual(normalizeAppointmentFinanceQueue({state:'available',rows:[],more:false,inbox}).inbox,{awaiting:2,reviewRequired:3,exhausted:1,unlinked:2});
 for(const bad of [{...inbox,unlinked:5},{...inbox,awaiting:-1},{...inbox,exhausted:'1'}])assert.throws(()=>normalizeAppointmentFinanceQueue({state:'available',rows:[],more:false,inbox:bad}));
 assert.equal(notificationLabel('payment_recorded'),'Appointment payment recorded');assert.equal(notificationLabel('refund_processed_recorded'),'Provider-reported refund processed');assert.match(notificationLabel('refund_processed_recorded','hi'),/रिफंड संसाधित/);
});
