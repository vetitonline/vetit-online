import {verifyRazorpayWebhook} from './razorpay-webhook.server.js';

/** No route or database adapter is installed. The supplied inbox must perform
 * one atomic transaction with UNIQUE account/environment/event and body-digest
 * constraints, and return only after durable commit. A delivery ID is not signed.
 * A conflict must not be acknowledged as a duplicate. */
export async function acceptRazorpayTestEvent({configuration,delivery,inbox}){
 if(typeof inbox?.record!=='function')throw Error('Durable inbox required');
 const event=verifyRazorpayWebhook({...configuration,rawBody:delivery.rawBody,signature:delivery.signature,eventId:delivery.eventId});
 const receipt=await inbox.record(event);
 if(!receipt||!['stored','duplicate'].includes(receipt.state)||receipt.provider!==event.provider||
   receipt.environment!==event.environment||receipt.accountId!==event.accountId||receipt.bodyDigest!==event.bodyDigest||
   (receipt.state==='stored'&&receipt.eventId!==event.eventId))throw Error('Webhook intake not confirmed');
 // A replay with a different unsigned delivery ID may match the same digest.
 // Only a storage-confirmed identical signed body is acknowledged.
 return {state:receipt.state};
}
