// Server-only: never import this module into browser or Expo code.
// Verification and normalization only; no HTTP route or provider calls.
import {createHmac,createHash,timingSafeEqual} from 'node:crypto';
const MAX_BYTES=256*1024;
const id=(value,prefix)=>typeof value==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(value);
const eventIdOk=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const amount=value=>Number.isSafeInteger(value)&&value>0;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const money=(entity)=>amount(entity?.amount)&&entity.currency==='INR';
const paymentTypes=new Map([['payment.authorized','authorized'],['payment.captured','captured'],['payment.failed','failed']]);
const refundTypes=new Map([['refund.created','created'],['refund.processed','processed'],['refund.failed','failed']]);

export class WebhookValidationError extends Error {
 constructor(code){super('Webhook rejected');this.code=code;}
}
const reject=code=>{throw new WebhookValidationError(code);};

/** A configured, dedicated Test merchant scope is required. Secrets are never
 * returned or logged. A raw digest complements the unsigned delivery ID in the
 * future durable inbox; resource-level idempotency is also required. */
export function verifyRazorpayWebhook({rawBody,signature,eventId,accountId,environment,secret,previousSecret}){
 if(environment!=='test'||!id(accountId,'acc')||typeof secret!=='string'||!secret.length||Buffer.byteLength(secret)>512||
   (previousSecret!==undefined&&(typeof previousSecret!=='string'||!previousSecret.length||Buffer.byteLength(previousSecret)>512)))reject('configuration');
 if(!(rawBody instanceof Uint8Array)||!rawBody.byteLength||rawBody.byteLength>MAX_BYTES)reject('body_size');
 if(typeof signature!=='string'||!/^[0-9a-f]{64}$/i.test(signature)||!eventIdOk(eventId))reject('headers');
 const bytes=Buffer.from(rawBody),supplied=Buffer.from(signature,'hex');
 let verified=false;
 for(const key of [secret,previousSecret].filter(Boolean)){
  const expected=createHmac('sha256',key).update(bytes).digest();
  // Compare both configured keys without short-circuiting the comparison.
  verified=timingSafeEqual(supplied,expected)||verified;
 }
 if(!verified)reject('signature');
 let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{reject('json');}
 if(!object(data)||data.entity!=='event'||data.account_id!==accountId||typeof data.event!=='string'||data.event.length>80||!Number.isSafeInteger(data.created_at)||data.created_at<=0||!object(data.payload))reject('envelope');
 const common={provider:'razorpay',environment:'test',accountId,eventId,bodyDigest:createHash('sha256').update(bytes).digest('hex'),occurredAt:data.created_at};
 if(paymentTypes.has(data.event)){
  const status=paymentTypes.get(data.event),p=data.payload.payment?.entity;
  if(!object(p)||p.entity!=='payment'||!id(p.id,'pay')||!id(p.order_id,'order')||p.status!==status||!money(p)||p.captured!==(status==='captured'))reject('payment');
  return Object.freeze({...common,kind:'payment',status,paymentId:p.id,providerOrderId:p.order_id,amountMinor:p.amount,currency:'INR'});
 }
 if(refundTypes.has(data.event)){
  const status=refundTypes.get(data.event),r=data.payload.refund?.entity;
  if(!object(r)||r.entity!=='refund'||!id(r.id,'rfnd')||!id(r.payment_id,'pay')||(status==='created'?!['pending','processed','failed'].includes(r.status):r.status!==status)||!money(r))reject('refund');
  return Object.freeze({...common,kind:'refund',status,refundId:r.id,paymentId:r.payment_id,amountMinor:r.amount,currency:'INR'});
 }
 // Other authentic events are not processed by this integration; no payload
 // fields or user data are retained. A future inbox can record this outcome.
 return Object.freeze({...common,kind:'unsupported'});
}
