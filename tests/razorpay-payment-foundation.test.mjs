import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {verifyRazorpayWebhook,WebhookValidationError} from '../src/lib/payments/razorpay-webhook.server.js';
import {createRazorpayTestLookup} from '../src/lib/payments/razorpay-lookup.server.js';
import {assessPaymentEvent,assessRefundEvent} from '../src/lib/payments/payment-reconciliation.server.js';
import {acceptRazorpayTestEvent} from '../src/lib/payments/webhook-intake.server.js';

const secret='synthetic-test-webhook-secret',accountId='acc_TestMerchant01',scope={provider:'razorpay',environment:'test',accountId};
const config={secret,accountId,environment:'test'};
const paymentId='pay_Synthetic01',providerOrderId='order_Synthetic01',refundId='rfnd_Synthetic01';
const p={entity:'payment',id:paymentId,order_id:providerOrderId,amount:150000,currency:'INR',captured:true,status:'captured',amount_refunded:0,
 email:'synthetic@example.invalid',contact:'private',notes:{ignored:true}};
const refund={entity:'refund',id:refundId,payment_id:paymentId,amount:25000,currency:'INR',status:'processed',notes:{ignored:true}};
const envelope=(event='payment.captured',entity=p)=>({entity:'event',account_id:accountId,event,created_at:1797840000,payload:event.startsWith('refund.')?{refund:{entity},payment:{entity:p}}:{payment:{entity}}});
const delivery=(value=envelope(),key=secret,eventId='evt_Synthetic01')=>{
 const rawBody=Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value));
 return {rawBody,signature:createHmac('sha256',key).update(rawBody).digest('hex'),eventId};
};
const verify=(value=envelope(),opts={})=>verifyRazorpayWebhook({...config,...delivery(value),...opts});
const captured=verify();
const processed=verify(envelope('refund.processed',refund));
const order={...scope,marketCode:'IN',currency:'INR',totalMinor:p.amount,providerOrderId,paymentState:'pending',orderState:'pending',reservationState:'active',reservationExpiresAtMs:1000,capturedPaymentId:null,refundedMinor:0};
const providerPayment={...scope,id:paymentId,orderId:providerOrderId,currency:'INR',amountMinor:p.amount,amountRefundedMinor:0,status:'captured',captured:true};
const paid={...order,paymentState:'captured',orderState:'confirmed',capturedPaymentId:paymentId};
const localRefund={...scope,providerRefundId:refundId,paymentId,currency:'INR',amountMinor:refund.amount,state:'pending'};
const providerRefund={...scope,id:refundId,paymentId,currency:'INR',amountMinor:refund.amount,status:'processed'};
test('raw HMAC verification projects only required account, amount and resource identifiers',()=>{
 assert.equal(captured.kind,'payment');assert.equal(captured.status,'captured');assert.equal(captured.amountMinor,150000);
 assert.equal(captured.accountId,accountId);assert.match(captured.bodyDigest,/^[a-f0-9]{64}$/);
 assert.ok(!JSON.stringify(captured).includes('synthetic@example.invalid'));assert.equal(captured.contact,undefined);assert.ok(Object.isFrozen(captured));
});
test('modified bytes, malformed signatures, wrong secret, unknown account and live context fail closed',()=>{
 const signed=delivery();
 const changed=Buffer.concat([signed.rawBody,Buffer.from(' ')]);
 for(const opts of [{rawBody:changed},{signature:'a'.repeat(63)},{signature:'z'.repeat(64)},{secret:'wrong'},{accountId:'acc_Other'},{environment:'live'},{eventId:'bad id'}]){
  assert.throws(()=>verifyRazorpayWebhook({...config,...signed,...opts}),WebhookValidationError);
 }
 assert.throws(()=>verifyRazorpayWebhook({...config,...delivery(Buffer.alloc(262145))}),e=>e.code==='body_size');
});
test('old secret retry is accepted only when explicitly configured; signed invalid JSON is rejected',()=>{
 const previous='synthetic-previous-secret';
 assert.throws(()=>verifyRazorpayWebhook({...config,...delivery(envelope(),previous)}),e=>e.code==='signature');
 assert.equal(verifyRazorpayWebhook({...config,previousSecret:previous,...delivery(envelope(),previous)}).status,'captured');
 assert.throws(()=>verifyRazorpayWebhook({...config,...delivery(Buffer.from('{'))}),e=>e.code==='json');
 assert.throws(()=>verifyRazorpayWebhook({...config,...delivery(Buffer.from([0xff]))}),e=>e.code==='json');
});
test('reject mismatched capture status, unsafe money, other currencies and invalid identifiers',()=>{
 for(const patch of [{captured:false},{status:'authorized'},{amount:0},{amount:1.5},{amount:9007199254740992},{currency:'GBP'},{order_id:null},{id:'../../'}]){
  assert.throws(()=>verify(envelope('payment.captured',{...p,...patch})),e=>e.code==='payment');
 }
});
test('authorization and failed snapshots are observation only; later capture can be reconciled',()=>{
 for(const status of ['authorized','failed']){
  const event=verify(envelope('payment.'+status,{...p,status,captured:false}));
  assert.equal(assessPaymentEvent({event,order,nowMs:1}).decision,'observe_only');
  assert.equal(assessPaymentEvent({event,order:paid,nowMs:1}).decision,'observe_only');
 }
 assert.equal(assessPaymentEvent({event:captured,order,providerPayment,nowMs:1}).decision,'capture_candidate');
});
test('refund creation may already show processed status but is not a processed event',()=>{
 const event=verify(envelope('refund.created',refund));
 assert.equal(event.status,'created');assert.equal(assessRefundEvent({event,order:paid,refund:localRefund,providerRefund}).decision,'observe_only');
 assert.equal(processed.status,'processed');assert.equal(processed.paymentId,paymentId);assert.equal(processed.email,undefined);
 const failure=verify(envelope('refund.failed',{...refund,status:'failed'}));
 assert.equal(assessRefundEvent({event:failure,order:paid,refund:localRefund,providerRefund}).decision,'observe_only');
});
test('order.paid, transfers and other authentic events cannot create a capture decision',()=>{
 for(const name of ['order.paid','transfer.processed','refund.speed_changed']){
  const event=verify(envelope(name));
  assert.equal(event.kind,'unsupported');assert.equal(event.paymentId,undefined);assert.equal(assessPaymentEvent({event,order,providerPayment,nowMs:1}).decision,'manual_review');
 }
});
test('capture candidate requires independent exact Test lookup and an active nonexpired reservation',()=>{
 assert.deepEqual(assessPaymentEvent({event:captured,order,providerPayment,nowMs:1}),{decision:'capture_candidate',providerPaymentId:paymentId,providerOrderId,amountMinor:p.amount,currency:'INR'});
 for(const change of [{currency:'GBP'},{amountMinor:1},{orderId:'order_Other'},{id:'pay_Other'},{status:'authorized'},{captured:false},{amountRefundedMinor:1},{accountId:'acc_Other'},{environment:'live'}]){
  assert.equal(assessPaymentEvent({event:captured,order,providerPayment:{...providerPayment,...change},nowMs:1}).decision,'manual_review');
 }
 for(const change of [{orderState:'cancelled'},{paymentState:'failed'},{reservationState:'released'},{reservationExpiresAtMs:1},{totalMinor:1},{marketCode:'GB'},{providerOrderId:'order_Other'}]){
  assert.equal(assessPaymentEvent({event:captured,order:{...order,...change},providerPayment,nowMs:1}).decision,'manual_review');
 }
 assert.equal(assessPaymentEvent({event:captured,order,nowMs:1}).decision,'manual_review');
});
test('same recorded capture is ignored; different captured payment requires investigation',()=>{
 assert.equal(assessPaymentEvent({event:captured,order:paid,providerPayment,nowMs:1}).reason,'capture_already_recorded');
 assert.equal(assessPaymentEvent({event:captured,order:{...paid,capturedPaymentId:'pay_Other'},providerPayment,nowMs:1}).reason,'different_captured_payment');
});
test('refund candidate requires matching existing request, captured payment and remaining amount',()=>{
 const run=(o=paid,r=localRefund,pr=providerRefund)=>assessRefundEvent({event:processed,order:o,refund:r,providerRefund:pr});
 assert.deepEqual(run(),{decision:'refund_candidate',providerRefundId:refundId,providerPaymentId:paymentId,amountMinor:refund.amount,currency:'INR'});
 assert.equal(run(paid,{...localRefund,state:'processed'}).reason,'refund_already_recorded');
 for(const change of [{refundedMinor:140000},{capturedPaymentId:'pay_Other'},{paymentState:'pending'},{currency:'GBP'}])assert.equal(run({...paid,...change}).decision,'manual_review');
 for(const change of [{amountMinor:1},{providerRefundId:'rfnd_Other'},{paymentId:'pay_Other'},{state:'failed'},{environment:'live'}])assert.equal(run(paid,{...localRefund,...change}).decision,'manual_review');
 for(const change of [{status:'pending'},{accountId:'acc_Other'},{paymentId:'pay_Other'},{amountMinor:1}])assert.equal(run(paid,localRefund,{...providerRefund,...change}).decision,'manual_review');
});
const credentials={enabled:true,environment:'test',accountId,keyId:'rzp_test_Synthetic',keySecret:'synthetic-read-key'};
const reply=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
test('provider lookup permits only fixed HTTPS GET Test endpoints and projects no PII',async()=>{
 const calls=[];
 const reader=createRazorpayTestLookup({...credentials,fetchImpl:async(url,opts)=>{
  calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.equal(opts.headers.authorization,'Basic '+Buffer.from(credentials.keyId+':'+credentials.keySecret).toString('base64'));
  return reply(url.includes('/refunds/')?refund:p);
 }});
 assert.deepEqual(await reader.payment(paymentId),providerPayment);assert.deepEqual(await reader.refund(paymentId,refundId),providerRefund);
 assert.deepEqual(calls,['https://api.razorpay.com/v1/payments/'+paymentId,'https://api.razorpay.com/v1/payments/'+paymentId+'/refunds/'+refundId]);
 await assert.rejects(reader.payment('../other'));assert.equal(calls.length,2);
 for(const change of [{enabled:false},{environment:'live'},{keyId:'rzp_live_Synthetic'},{keySecret:''}])assert.throws(()=>createRazorpayTestLookup({...credentials,...change}));
});
test('lookup rejects wrong response identities, redirects, oversized data and malformed provider fields',async()=>{
 for(const response of [reply({...p,id:'pay_Other'}),reply({...p,amount_refunded:-1}),reply({...p,currency:'USD'}),reply({...p,description:'x'.repeat(262145)}),new Response(null,{status:302}),new Response('not json',{headers:{'content-type':'application/json'}})]){
  const reader=createRazorpayTestLookup({...credentials,fetchImpl:async()=>response});await assert.rejects(reader.payment(paymentId));
 }
 const reader=createRazorpayTestLookup({...credentials,fetchImpl:async()=>reply({...refund,payment_id:'pay_Other'})});
 await assert.rejects(reader.refund(paymentId,refundId));
});
test('timeout does not retry or wait for a transport ignoring abort',async()=>{
 let calls=0;const reader=createRazorpayTestLookup({...credentials,timeoutMs:5,fetchImpl:()=>{calls++;return new Promise(()=>{});}});
 await assert.rejects(reader.payment(paymentId),e=>e.code==='timeout');assert.equal(calls,1);
});
test('intake verifies before storage and requires a matching committed receipt',async()=>{
 let calls=0;const make=event=>({state:'stored',provider:event.provider,environment:event.environment,accountId:event.accountId,eventId:event.eventId,bodyDigest:event.bodyDigest});
 const inbox={record:async event=>{calls++;return make(event);}};
 assert.deepEqual(await acceptRazorpayTestEvent({configuration:config,delivery:delivery(),inbox}),{state:'stored'});
 await assert.rejects(acceptRazorpayTestEvent({configuration:config,delivery:{...delivery(),signature:'0'.repeat(64)},inbox}));assert.equal(calls,1);
 for(const record of [async()=>null,async event=>({...make(event),accountId:'acc_Other'}),async event=>({...make(event),bodyDigest:'0'.repeat(64)}),async()=>{throw Error('db unavailable');}])await assert.rejects(acceptRazorpayTestEvent({configuration:config,delivery:delivery(),inbox:{record}}));
});
test('simulated atomic inbox deduplicates repeated event IDs and identical signed body with changed header',async()=>{
 const byId=new Map(),byDigest=new Map();let stores=0;
 // Only a deterministic test double, not the required durable implementation.
 const inbox={record:async event=>{
  const priorId=byId.get(event.eventId),priorBody=byDigest.get(event.bodyDigest);
  if(priorId&&priorId.bodyDigest!==event.bodyDigest)throw Error('event ID collision');
  if(priorId||priorBody)return {...(priorId??priorBody),state:'duplicate'};
  const receipt={...event,state:'stored'};byId.set(event.eventId,receipt);byDigest.set(event.bodyDigest,receipt);stores++;return receipt;
 }};
 const accept=d=>acceptRazorpayTestEvent({configuration:config,delivery:d,inbox});
 const results=await Promise.all([accept(delivery()),accept(delivery()),accept(delivery(envelope(),secret,'evt_AlteredHeader'))]);
 assert.deepEqual(results.map(r=>r.state).sort(),['duplicate','duplicate','stored']);assert.equal(stores,1);
 await assert.rejects(accept(delivery(envelope('payment.captured',{...p,amount:1}))));assert.equal(stores,1);
});

test('recorded event worker connects local trusted order and read-only provider lookup without mutation',async()=>{
 const {assessRecordedRazorpayEvent}=await import('../src/lib/payments/payment-event-worker.server.js');
 let calls=0;
 const lookup=createRazorpayTestLookup({...credentials,fetchImpl:async url=>{calls++;return reply(url.includes('/refunds/')?refund:p);}});
 const readOrder=async key=>{assert.deepEqual(key,{...scope,providerOrderId});return order;};
 const readRefund=async key=>{assert.deepEqual(key,{...scope,paymentId,providerRefundId:refundId});return {order:paid,refund:localRefund};};
 const run=event=>assessRecordedRazorpayEvent({event,readOrder,readRefund,lookup,nowMs:1});
 assert.equal((await run(captured)).decision,'capture_candidate');
 assert.equal((await run(processed)).decision,'refund_candidate');
 assert.equal((await run(verify(envelope('payment.failed',{...p,status:'failed',captured:false})))).decision,'observe_only');
 assert.equal((await run(verify(envelope('order.paid')))).decision,'observe_only');
 assert.equal(calls,2);
 assert.equal((await assessRecordedRazorpayEvent({event:captured,readOrder:async()=>null,lookup})).reason,'unknown_order');
 assert.equal(calls,2);
 await assert.rejects(assessRecordedRazorpayEvent({event:captured,readOrder,lookup:{payment:async()=>{throw Error('lookup unavailable');}}}));
});
