import {assessPaymentEvent,assessRefundEvent} from './payment-reconciliation.server.js';
const review=reason=>({decision:'manual_review',reason});
const id=(value,prefix)=>typeof value==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(value);
/** Offline worker contract. Input must come from a previously committed
 * verified-event inbox. Injected readers use trusted local records and the
 * separately configured read-only Test provider client. No decision is
 * executed here: capture/refund candidates require a later atomic transaction. */
export async function assessRecordedRazorpayEvent({event,readOrder,readRefund,lookup,nowMs=Date.now()}){
 if(event?.provider!=='razorpay'||event.environment!=='test'||!id(event.accountId,'acc')||
   typeof event.bodyDigest!=='string'||!/^[0-9a-f]{64}$/.test(event.bodyDigest))return review('invalid_inbox_event');
 const scope={provider:event.provider,environment:event.environment,accountId:event.accountId};
 if(event.kind==='unsupported')return {decision:'observe_only',reason:'unsupported_event'};
 if(event.kind==='payment'){
  if(!id(event.providerOrderId,'order')||!id(event.paymentId,'pay'))return review('invalid_inbox_event');
  const order=await readOrder({...scope,providerOrderId:event.providerOrderId});
  if(!order)return review('unknown_order');
  if(event.status!=='captured')return assessPaymentEvent({event,order,nowMs});
  const providerPayment=await lookup.payment(event.paymentId);
  return assessPaymentEvent({event,order,providerPayment,nowMs});
 }
 if(event.kind==='refund'){
  if(!id(event.refundId,'rfnd')||!id(event.paymentId,'pay'))return review('invalid_inbox_event');
  const record=await readRefund({...scope,paymentId:event.paymentId,providerRefundId:event.refundId});
  if(!record?.order||!record?.refund)return review('unknown_refund');
  if(event.status!=='processed')return assessRefundEvent({event,order:record.order,refund:record.refund});
  const providerRefund=await lookup.refund(event.paymentId,event.refundId);
  return assessRefundEvent({event,order:record.order,refund:record.refund,providerRefund});
 }
 return review('invalid_inbox_event');
}
