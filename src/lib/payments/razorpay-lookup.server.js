// Only read-only Test lookups. No payment creation, capture, refund, or transfer.
import {isTestOrderReceipt,validOrderAmounts} from './order-receipt.server.js';
const limit=256*1024;
const id=(value,prefix)=>typeof value==='string'&&new RegExp('^'+prefix+'_[A-Za-z0-9]{1,96}$').test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const nonnegative=value=>Number.isSafeInteger(value)&&value>=0;
export class RazorpayLookupError extends Error{constructor(code){super('Payment lookup unavailable');this.code=code;}}
const fail=code=>{throw new RazorpayLookupError(code);};
async function boundedJson(response){
 if(!response.body||Number(response.headers.get('content-length'))>limit)fail('body_size');
 const reader=response.body.getReader(),parts=[];let size=0;
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;if(size>limit){void reader.cancel().catch(()=>{});fail('body_size');}parts.push(value);
  }
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,size)));}catch{fail('json');}
 }finally{reader.releaseLock();}
}
/** Config must be supplied by the trusted server, with a separately verified
 * Test merchant account/key binding. The API response does not attest the
 * account ID; the configured credentials define that scope. */
export function createRazorpayTestLookup({enabled=false,environment,accountId,keyId,keySecret,fetchImpl=fetch,timeoutMs=5000}={}){
 if(enabled!==true||environment!=='test'||!id(accountId,'acc')||
   typeof keyId!=='string'||!/^rzp_test_[A-Za-z0-9]{1,96}$/.test(keyId)||
   typeof keySecret!=='string'||!keySecret.length||Buffer.byteLength(keySecret)>512||/[\r\n]/.test(keySecret)||
   !Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>10000)fail('configuration');
 const scope={provider:'razorpay',environment:'test',accountId};
 const authorization='Basic '+Buffer.from(keyId+':'+keySecret).toString('base64');
 async function read(path){
  const controller=new AbortController();let timer;
  const operation=async()=>{
   let response;try{response=await fetchImpl('https://api.razorpay.com/v1'+path,{method:'GET',headers:{accept:'application/json',authorization},redirect:'error',cache:'no-store',signal:controller.signal});}catch{fail('network');}
   if(!response.ok||response.redirected)fail('provider');
   if(response.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')fail('content_type');
   return boundedJson(response);
  };
  try{return await Promise.race([operation(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new RazorpayLookupError('timeout'));},timeoutMs);})]);}
  finally{clearTimeout(timer);controller.abort();}
 }
 function projectOrder(row,receipt){
  const value={...scope,id:row?.id,receipt:row?.receipt,currency:row?.currency,status:row?.status,
    amountMinor:row?.amount,paidMinor:row?.amount_paid,dueMinor:row?.amount_due,attempts:row?.attempts};
  if(row?.entity!=='order'||!id(value.id,'order')||value.receipt!==receipt||value.currency!=='INR'||!validOrderAmounts(value))fail('order');
  return Object.freeze(value);
 }
 return Object.freeze({
  // The list filter may return multiple or partial matches. Only one exact
  // result followed by an independent fetch of that order is a candidate.
  // An empty list is NOT evidence of no order or permission to create again.
  async orderByReceipt(receipt){
   if(!isTestOrderReceipt(receipt))fail('identifier');
   const list=await read('/orders?receipt='+encodeURIComponent(receipt)+'&count=2&skip=0');
   if(list?.entity!=='collection'||!Array.isArray(list.items)||!Number.isSafeInteger(list.count)||list.count!==list.items.length||list.count>2)fail('order_collection');
   if(!list.count)return Object.freeze({state:'not_observed'});
   if(list.count!==1||list.items[0]?.receipt!==receipt)return Object.freeze({state:'ambiguous'});
   const candidate=projectOrder(list.items[0],receipt);
   const verified=projectOrder(await read('/orders/'+candidate.id),receipt);
   if(candidate.id!==verified.id||candidate.amountMinor!==verified.amountMinor)fail('order');
   return Object.freeze({state:'candidate',order:verified});
  },
  // Appointment receipts cannot be used in product hold lookup/binding.
  // A trusted orchestrator supplies the exact already-observed Test order.
  async appointmentOrderCandidate(orderId){
   if(!id(orderId,'order'))fail('identifier');
   const row=await read('/orders/'+orderId);
   if(row?.entity!=='order'||row.id!==orderId)fail('order');
   // A product receipt (or missing appointment receipt) is not an appointment
   // binding. Never reconstruct an intent from unrelated provider metadata.
   if(typeof row.receipt!=='string'||!/^va_[0-9a-f]{32}$/.test(row.receipt))return null;
   return projectOrder(row,row.receipt);
  },
  async appointmentOrder(orderId,receipt){
   if(!id(orderId,'order')||typeof receipt!=='string'||!/^va_[0-9a-f]{32}$/.test(receipt))fail('identifier');
   const verified=projectOrder(await read('/orders/'+orderId),receipt);
   if(verified.id!==orderId)fail('order');
   return verified;
  },
  async payment(paymentId){
   if(!id(paymentId,'pay'))fail('identifier');
   const p=await read('/payments/'+paymentId);
   if(p?.entity!=='payment'||p.id!==paymentId||!id(p.order_id,'order')||p.currency!=='INR'||!positive(p.amount)||
     !nonnegative(p.amount_refunded)||p.amount_refunded>p.amount||!['created','authorized','captured','refunded','failed'].includes(p.status)||typeof p.captured!=='boolean')fail('payment');
   return Object.freeze({...scope,id:p.id,orderId:p.order_id,currency:'INR',amountMinor:p.amount,amountRefundedMinor:p.amount_refunded,status:p.status,captured:p.captured});
  },
  async refund(paymentId,refundId){
   if(!id(paymentId,'pay')||!id(refundId,'rfnd'))fail('identifier');
   const r=await read('/payments/'+paymentId+'/refunds/'+refundId);
   if(r?.entity!=='refund'||r.id!==refundId||r.payment_id!==paymentId||r.currency!=='INR'||!positive(r.amount)||!['pending','processed','failed'].includes(r.status))fail('refund');
   return Object.freeze({...scope,id:r.id,paymentId:r.payment_id,currency:'INR',amountMinor:r.amount,status:r.status});
  },
 });
}
