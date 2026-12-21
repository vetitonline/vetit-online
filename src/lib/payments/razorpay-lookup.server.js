// Only read-only Test lookups. No payment creation, capture, refund, or transfer.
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
 return Object.freeze({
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
