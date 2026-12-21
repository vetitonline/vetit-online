import {assessRecordedRazorpayEvent} from './payment-event-worker.server.js';

/** Run at most one durable assessment; no background scheduler or payment writes.
 * On read/provider failure, record a bounded retry. A failed completion commit
 * remains ambiguous: do not resend or apply the decision. Lease recovery handles it. */
export async function runOnePaymentInboxAssessment({inbox,readOrder,readRefund,lookup,nowMs}){
 const claim=await inbox.claim();
 if(!claim)return {state:'idle'};
 let decision;
 try{decision=await assessRecordedRazorpayEvent({event:claim.event,readOrder,readRefund,lookup,nowMs});}
 catch{return inbox.retry(claim);}
 return inbox.finish(claim,decision);
}
