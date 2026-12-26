import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createAppointmentCaptureRehearsal} from '../src/lib/payments/appointment-capture.server.js';
import {createRazorpayTestLookup} from '../src/lib/payments/razorpay-lookup.server.js';
import {normalizeAppointmentFinanceQueue} from '../src/lib/services/appointment-finance.js';
const id='10000000-0000-4000-8000-000000000001',intent='10000000-0000-4000-8000-000000000002';
const configuration={environment:'test',accountId:'acc_Synthetic',secret:'synthetic-webhook-secret'};
const scope={provider:'razorpay',environment:'test',accountId:configuration.accountId};
const receipt='va_'+intent.replaceAll('-','');
const order={...scope,id:'order_Synthetic',receipt,currency:'INR',status:'created',amountMinor:25000,paidMinor:0,dueMinor:25000,attempts:0};
const payment={...scope,id:'pay_Synthetic',orderId:order.id,currency:'INR',amountMinor:25000,amountRefundedMinor:0,status:'captured',captured:true};
function delivery(overrides={},eventId='evt_synthetic'){
 const body=Buffer.from(JSON.stringify({entity:'event',account_id:configuration.accountId,event:'payment.captured',created_at:1760000000,payload:{payment:{entity:{entity:'payment',id:payment.id,order_id:order.id,status:'captured',captured:true,currency:'INR',amount:25000,...overrides}}}}));
 return {rawBody:body,signature:createHmac('sha256',configuration.secret).update(body).digest('hex'),eventId};
}
function fixture({database={name:'vetit_disposable_marketplace_fixture',host:'127.0.0.1'},foundOrder=order,foundPayment=payment,commitFailure=false}={}){
 const calls=[],network=[];let open=0;
 const pool={connect:async()=>({query:async(q,args)=>{
  calls.push([q,args]);if(q.startsWith('begin'))open++;
  if(q==='commit'||q==='rollback'){if(q==='commit'&&commitFailure)throw Error('commit uncertain');open--;return{rows:[]};}
  if(q.includes('current_database'))return {rows:[database]};
  if(q.includes('prepare_payment_intent'))return{rows:[{result:{state:'prepared',intentId:intent,receipt,currency:'INR',amountMinor:25000}}]};
  if(q.includes('bind_payment_order'))return{rows:[{result:{state:'bound'}}]};
  if(q.includes('record_payment_capture'))return{rows:[{result:{state:'capture_recorded'}}]};
  return{rows:[]};
 },release:destroy=>calls.push(['release',destroy])})};
 const lookup={appointmentOrder:async(...args)=>{assert.equal(open,0);network.push(['order',...args]);return foundOrder;},payment:async(...args)=>{assert.equal(open,0);network.push(['payment',...args]);return foundPayment;}};
 const options={enabled:true,databaseMode:'disposable-test',configuration,pool,lookup};
 return {options,adapter:createAppointmentCaptureRehearsal(options),calls,network};
}
test('appointment capture rehearsal refuses live mode and non-loopback/non-disposable databases before lookup',async()=>{
 const f=fixture();assert.throws(()=>createAppointmentCaptureRehearsal({...f.options,enabled:false}));assert.throws(()=>createAppointmentCaptureRehearsal({...f.options,configuration:{...configuration,environment:'live'}}));
 for(const database of [{name:'production',host:'127.0.0.1'},{name:'vetit_disposable_marketplace_fixture',host:'10.0.0.1'}]){
  const f=fixture({database});await assert.rejects(()=>f.adapter.bind({intentId:intent,providerOrderId:order.id}));assert.equal(f.network.length,0);assert.ok(f.calls.some(([q])=>q==='rollback'));
 }
});
test('prepare, bind and signed capture use scoped private transactions without locks during independent lookup',async()=>{
 const f=fixture();assert.deepEqual(await f.adapter.prepare({bookingId:id,customerId:id,revision:1}),{state:'prepared',intentId:intent,receipt,currency:'INR',amountMinor:25000});
 assert.deepEqual(await f.adapter.bind({intentId:intent,providerOrderId:order.id}),{state:'bound'});
 assert.deepEqual(await f.adapter.recordCapture(delivery()),{state:'capture_recorded'});
 assert.deepEqual(f.network,[['order',order.id,receipt],['payment',payment.id]]);
 const args=f.calls.find(([q])=>q.includes('record_payment_capture'))[1];assert.equal(args[0],scope.accountId);assert.match(args[2],/^[a-f0-9]{64}$/);assert.deepEqual(args.slice(3),[order.id,payment.id,25000,1760000000]);
 assert.ok(f.calls.some(([q])=>q==='set local role vetit_appointment_payment_worker'));
});
test('wrong receipt, account, attempted order or provider capture mismatch cannot mutate appointment ledger',async()=>{
 for(const foundOrder of [{...order,receipt:'vt_'+intent.replaceAll('-','')},{...order,accountId:'acc_Other'},{...order,attempts:1,status:'attempted'}]){
  const f=fixture({foundOrder});assert.equal((await f.adapter.bind({intentId:intent,providerOrderId:order.id})).state,'review_required');assert.ok(!f.calls.some(([q])=>q.includes('bind_payment_order')));
 }
 for(const foundPayment of [{...payment,accountId:'acc_Other'},{...payment,orderId:'order_Other'},{...payment,amountMinor:1},{...payment,amountRefundedMinor:1},{...payment,captured:false}]){
  const f=fixture({foundPayment});assert.equal((await f.adapter.recordCapture(delivery())).state,'review_required');assert.ok(!f.calls.some(([q])=>q.includes('record_payment_capture')));
 }
 const f=fixture();await assert.rejects(()=>f.adapter.recordCapture({...delivery(),signature:'0'.repeat(64)}));assert.equal(f.calls.length,0);assert.equal(f.network.length,0);
});
test('transaction commit failure cannot acknowledge a payment',async()=>{
 const f=fixture({commitFailure:true});await assert.rejects(()=>f.adapter.prepare({bookingId:id,customerId:id,revision:1}));assert.ok(f.calls.some(([q])=>q==='rollback'));assert.ok(f.calls.some(([q,d])=>q==='release'&&d===true));
});
test('appointment order lookup uses GET only, exact appointment receipt, rejects product receipt and wrong order ID',async()=>{
 const calls=[];let returnedId=order.id;
 const lookup=createRazorpayTestLookup({enabled:true,environment:'test',accountId:scope.accountId,keyId:'rzp_test_Synthetic',keySecret:'synthetic',fetchImpl:async(url,options)=>{
  calls.push({url,method:options.method});return new Response(JSON.stringify({entity:'order',id:returnedId,receipt,currency:'INR',status:'created',amount:25000,amount_paid:0,amount_due:25000,attempts:0}),{headers:{'content-type':'application/json'}});
 }});
 assert.deepEqual(await lookup.appointmentOrder(order.id,receipt),order);
 assert.deepEqual(calls,[{url:'https://api.razorpay.com/v1/orders/'+order.id,method:'GET'}]);
 await assert.rejects(()=>lookup.appointmentOrder(order.id,'vt_'+intent.replaceAll('-','')));assert.equal(calls.length,1);
 returnedId='order_Other';await assert.rejects(()=>lookup.appointmentOrder(order.id,receipt));
});
test('active booking payment reviews are accepted without exposing payment identifiers',()=>{
 const row={bookingId:id,revision:1,currency:'INR',paymentState:'review_required',amountMinor:null,refund:null,reviewRequired:true,requestedAt:'2026-12-26T07:00:00Z',paymentId:'pay_Secret'};
 const page=normalizeAppointmentFinanceQueue({state:'available',rows:[row],more:false});assert.equal(page.rows[0].reviewRequired,true);assert.equal(page.rows[0].paymentId,undefined);
 assert.throws(()=>normalizeAppointmentFinanceQueue({state:'available',rows:[{...row,paymentState:'not_recorded',reviewRequired:false}],more:false}));
});
