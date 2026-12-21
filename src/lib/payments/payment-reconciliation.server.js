// Server-only pure decision helper. Call only with authenticated provider
// lookup data and trusted local payment/refund records. It does not mutate them.
const positive=value=>Number.isSafeInteger(value)&&value>0;
const nonnegative=value=>Number.isSafeInteger(value)&&value>=0;
const id=(value,prefix)=>typeof value==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(value);
const scope=(a,b)=>a?.provider==='razorpay'&&b?.provider==='razorpay'&&a.environment==='test'&&b.environment==='test'&&id(a.accountId,'acc')&&a.accountId===b.accountId;
const review=reason=>({decision:'manual_review',reason});
const observe=reason=>({decision:'observe_only',reason});

/** A recommendation is not settlement. A later atomic ledger transaction
 * must recheck the order, unique provider identifiers and reservation expiry.
 * The payload is never an authority for local order amount, owner or seller. */
export function assessPaymentEvent({event,order,providerPayment,nowMs=Date.now()}){
 if(event?.kind!=='payment'||!scope(event,order)||order.marketCode!=='IN'||order.currency!=='INR'||event.currency!=='INR'||!positive(order.totalMinor)||
   event.amountMinor!==order.totalMinor||!id(order.providerOrderId,'order')||event.providerOrderId!==order.providerOrderId||!id(event.paymentId,'pay'))return review('order_mismatch');
 if(event.status==='authorized'||event.status==='failed')return observe('non_capture_event');
 if(event.status!=='captured')return review('unsupported_state');
 // An independent authenticated lookup must agree; a signed historical
 // snapshot by itself cannot confirm a current capture or release stock.
 if(!scope(event,providerPayment)||providerPayment.id!==event.paymentId||providerPayment.orderId!==order.providerOrderId||
   providerPayment.currency!=='INR'||providerPayment.amountMinor!==order.totalMinor||providerPayment.status!=='captured'||providerPayment.captured!==true||
   !nonnegative(providerPayment.amountRefundedMinor)||providerPayment.amountRefundedMinor>order.totalMinor)return review('provider_mismatch');
 if(order.capturedPaymentId){
  if(!id(order.capturedPaymentId,'pay')||order.capturedPaymentId!==event.paymentId)return review('different_captured_payment');
  return observe('capture_already_recorded');
 }
 if(providerPayment.amountRefundedMinor!==0)return review('payment_already_refunded');
 if(order.paymentState!=='pending'||order.orderState!=='pending'||order.reservationState!=='active'||
   !Number.isFinite(nowMs)||!Number.isFinite(order.reservationExpiresAtMs)||order.reservationExpiresAtMs<=nowMs)return review('order_or_reservation_unavailable');
 return {decision:'capture_candidate',providerPaymentId:event.paymentId,providerOrderId:event.providerOrderId,amountMinor:event.amountMinor,currency:'INR'};
}

/** Accept only an already recorded local refund request for the same captured
 * payment. Unknown/partial/multiple refunds need explicit ledger handling. */
export function assessRefundEvent({event,order,refund,providerRefund}){
 if(event?.kind!=='refund'||!scope(event,order)||!scope(event,refund)||order.marketCode!=='IN'||order.currency!=='INR'||event.currency!=='INR'||
   !positive(order.totalMinor)||!id(order.capturedPaymentId,'pay')||event.paymentId!==order.capturedPaymentId||
   refund.paymentId!==event.paymentId||!id(event.refundId,'rfnd')||refund.providerRefundId!==event.refundId||
   refund.currency!=='INR'||!positive(refund.amountMinor)||refund.amountMinor!==event.amountMinor||event.amountMinor>order.totalMinor)return review('refund_mismatch');
 if(event.status==='created'||event.status==='failed')return observe('non_processed_refund');
 if(event.status!=='processed')return review('unsupported_state');
 if(!scope(event,providerRefund)||providerRefund.id!==event.refundId||providerRefund.paymentId!==event.paymentId||providerRefund.currency!=='INR'||
   providerRefund.amountMinor!==refund.amountMinor||providerRefund.status!=='processed')return review('provider_mismatch');
 if(refund.state==='processed')return observe('refund_already_recorded');
 if(refund.state!=='pending'||!['captured','partially_refunded'].includes(order.paymentState)||!nonnegative(order.refundedMinor)||
   order.refundedMinor>order.totalMinor||refund.amountMinor>order.totalMinor-order.refundedMinor)return review('refund_limit_or_state');
 return {decision:'refund_candidate',providerRefundId:event.refundId,providerPaymentId:event.paymentId,amountMinor:event.amountMinor,currency:'INR'};
}
