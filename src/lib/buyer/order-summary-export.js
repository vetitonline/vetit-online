import {normalizeOrderSummary,normalizeOrderItem,orderId} from './order-contract.js';
import {workspaceCopy,orderStatusLabel} from '../marketplace/workspace-copy.js';
const en={heading:'Vetit Online — recorded order summary',notInvoice:'Not a tax invoice, payment receipt, or proof of payment. Amounts are recorded order amounts, not current outstanding balance.',reference:'Order reference',action:'Save order summary',share:'Share order summary',notice:'Includes order reference, product names, quantities and recorded prices. Save or share only where intended.',unavailable:'Order summary could not be saved. Refresh the order and try again.'};
const hi={heading:'Vetit Online — दर्ज ऑर्डर का सारांश',notInvoice:'यह कर चालान, भुगतान रसीद या भुगतान का प्रमाण नहीं है। राशियाँ दर्ज ऑर्डर की हैं, वर्तमान बकाया राशि नहीं।',reference:'ऑर्डर संदर्भ',action:'ऑर्डर का सारांश सहेजें',share:'ऑर्डर का सारांश साझा करें',notice:'इसमें ऑर्डर संदर्भ, उत्पादों के नाम, मात्राएँ और दर्ज कीमतें हैं। केवल इच्छित स्थान पर सहेजें या साझा करें।',unavailable:'ऑर्डर का सारांश सहेजा नहीं जा सका। ऑर्डर फिर लोड करें और प्रयास करें।'};
export const orderSummaryExportCopy=language=>language==='hi'?hi:en;
const money=minor=>{const n=BigInt(minor);return 'INR '+n/100n+'.'+(n%100n).toString().padStart(2,'0');};
const unsafe=/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
// This is deliberately a minimal textual projection, never a tax document,
// proof of payment, provider receipt, or disclosure of private delivery data.
export function buildOrderSummaryExport(detail,language='en'){
 try{
  if(detail?.apiVersion!==1||detail.state!=='available'||detail.truncated!==false||!Array.isArray(detail.items)||!detail.items.length||detail.items.length>100)return null;
  const order=normalizeOrderSummary(detail.order),ref=orderId(order.id);
  if(order.market_code!=='IN'||order.currency_code!=='INR')return null;
  const ids=new Set(),rows=[];let subtotal=0n;
  for(const raw of detail.items){
   const row=normalizeOrderItem(raw,order.currency_code),id=orderId(row.id),title=row.title_snapshot.trim();
   if(ids.has(id)||!title||title.length>1000||unsafe.test(title))return null;
   ids.add(id);const line=BigInt(row.quantity)*BigInt(row.unit_price_minor);subtotal+=line;
   rows.push({title,quantity:row.quantity,unit:row.unit_price_minor,total:line});
  }
  if(subtotal!==BigInt(order.subtotal_minor))return null;
  const c=orderSummaryExportCopy(language),common=workspaceCopy(language);
  const text=[c.heading,c.notInvoice,'',c.reference+': '+ref,common.date+': '+order.created_at,orderStatusLabel(order.order_status,language),'',common.items,
   ...rows.map((r,i)=>(i+1)+'. '+r.title+' — '+r.quantity+' × '+money(r.unit)+' = '+money(r.total)),
   '',common.subtotal+': '+money(order.subtotal_minor),common.delivery+': '+money(order.delivery_minor),common.tax+': '+money(order.tax_minor),common.total+': '+money(order.total_minor),'',c.notInvoice].join('\n');
  return Object.freeze({filename:'vetit-order-summary-'+ref+'.txt',text});
 }catch{return null;}
}
// Authorize the explicit local export against the verified current identity;
// the caller also checks that the exact displayed detail has not been replaced.
export async function authorizeOrderSummaryExport({summary,actorId,getIdentity,isCurrent,emit,timeoutMs=5000}){
 const controller=new AbortController();let timer;
 try{
  if(!summary||!isCurrent()||typeof emit!=='function')return false;
  const actor=orderId(actorId);
  const auth=await Promise.race([getIdentity(controller.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Identity timeout'));},timeoutMs);})]);
  if(controller.signal.aborted||orderId(auth?.userId)!==actor||!isCurrent())return false;
  clearTimeout(timer);await emit(summary);return true;
 }catch{return false;}finally{clearTimeout(timer);controller.abort();}
}
export function downloadOrderSummary(summary,{document:doc=globalThis.document,urlApi=globalThis.URL,schedule=setTimeout}={}){
 const objectUrl=urlApi.createObjectURL(new Blob([summary.text],{type:'text/plain;charset=utf-8'}));
 let link;
 try{
  link=doc.createElement('a');link.href=objectUrl;link.download=summary.filename;link.rel='noopener noreferrer';doc.body.append(link);link.click();
 }finally{link?.remove();schedule(()=>urlApi.revokeObjectURL(objectUrl),30000);}
}
