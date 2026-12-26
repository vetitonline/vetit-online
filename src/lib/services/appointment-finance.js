import {appointmentId} from './appointment-lifecycle.js';
import {inboxTime} from '../notifications/private-inbox.js';
import {formatWorkspaceMoney} from '../marketplace/workspace-copy.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';

const states=['not_recorded','pending','authorized','captured','failed','refunded','cancelled','review_required'];
const unknown=()=>({paymentState:'unavailable',amountMinor:null,refund:null,reviewRequired:false});
const minor=v=>Number.isSafeInteger(v)&&v>=0;
const invalid=()=>{throw Error('Invalid appointment finance record');};
export const appointmentFinanceEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const isAppointmentFinanceAdmin=auth=>auth?.state==='authenticated'&&[true,'true'].includes(auth.user?.app_metadata?.vetit_admin);
function normalize(row,booking){
 const bookingId=appointmentId(row?.bookingId);
 if(!Number.isSafeInteger(row.revision)||row.revision<1||row.revision>2147483647||typeof row.currency!=='string'||! /^[A-Z]{3}$/.test(row.currency)||!states.includes(row.paymentState)||typeof row.reviewRequired!=='boolean')invalid();
 const {revision,currency,paymentState,amountMinor,reviewRequired}=row;
 if(booking&&(bookingId!==booking.id||revision!==booking.lifecycle_revision||currency!==booking.currency_code||!minor(booking.price_minor)))invalid();
 if(['review_required','not_recorded'].includes(paymentState)?amountMinor!==null:!minor(amountMinor)||amountMinor===0||booking&&amountMinor!==booking.price_minor)invalid();
 if(paymentState==='review_required'&&!reviewRequired)invalid();
 let refund=null;
 if(row.refund!==null){
  const r=row.refund;
  if(!r||!['none','refund','void','review'].includes(r.action)||!['not_required','review_required','processing','completed','failed'].includes(r.status))invalid();
  const {action,status,requestedMinor,retainedMinor}=r;
  if(['review_required','processing','failed'].includes(status)&&action!=='none'&&!reviewRequired)invalid();
  if(requestedMinor===null||retainedMinor===null){if(requestedMinor!==null||retainedMinor!==null||action==='refund')invalid();}
  else if(!minor(requestedMinor)||!minor(retainedMinor)||!Number.isSafeInteger(requestedMinor+retainedMinor)||!(
    ['captured','refunded'].includes(paymentState)&&requestedMinor+retainedMinor===amountMinor ||
    ['not_recorded','failed','cancelled'].includes(paymentState)&&action==='none'&&status==='not_required'&&requestedMinor===0&&retainedMinor===0
  ))invalid();
  refund={action,status,requestedMinor,retainedMinor};
 }
 let providerRefund;
 if(row.providerRefund!==undefined){
  const evidence=row.providerRefund;
  if(!evidence||evidence.status!=='processed'||!minor(evidence.amountMinor)||evidence.amountMinor===0||reviewRequired||
     refund?.action!=='refund'||refund.status!=='completed'||refund.requestedMinor!==evidence.amountMinor||
     !(paymentState==='refunded'&&evidence.amountMinor===amountMinor||paymentState==='captured'&&evidence.amountMinor<amountMinor))invalid();
  providerRefund={status:'processed',amountMinor:evidence.amountMinor};
 }
 if(refund?.status==='completed'&&refund.action!=='none'&&!reviewRequired&&!providerRefund)invalid();
 return {bookingId,revision,currency,paymentState,amountMinor,refund,reviewRequired,...(providerRefund?{providerRefund}:{})};
}
/** Do not infer funds from earlier raw payment arrays, duplicates, or a stale booking revision. */
export function projectAppointmentFinance(data,booking){
 try{
  if(!Array.isArray(data?.finance)||data.finance.length>200)return unknown();
  const records=data.finance.filter(r=>r?.bookingId===booking.id);
  if(records.length!==1)return unknown();
  return normalize(records[0],booking);
 }catch{return unknown();}
}
export function appointmentFinanceCursor(params){
 const at=params.getAll('beforeAt'),id=params.getAll('beforeId');
 if(!at.length&&!id.length)return {p_before_at:null,p_before_id:null};
 if(at.length!==1||id.length!==1)invalid();
 return {p_before_at:inboxTime(at[0]),p_before_id:appointmentId(id[0])};
}
export function normalizeAppointmentFinanceQueue(value,cursor={p_before_at:null,p_before_id:null}){
 if(value?.state!=='available'||typeof value.more!=='boolean'||!Array.isArray(value.rows)||value.rows.length>20||value.more&&value.rows.length!==20)invalid();
 const seen=new Set();
 // Compare timestamp instants (including sub-millisecond digits) and canonical UUIDs.
 const timeKey=v=>{inboxTime(v);const fraction=v.match(/\.(\d+)/)?.[1]??'';return BigInt(Date.parse(v))*1000n+BigInt((fraction+'000000').slice(3,6));};
 let previous=cursor.p_before_at===null?null:{at:timeKey(cursor.p_before_at),id:cursor.p_before_id};
 const rows=value.rows.map(row=>{
  const r=normalize(row),requestedAt=inboxTime(row.requestedAt),at=timeKey(requestedAt);
  if((!r.refund&&!r.reviewRequired)||seen.has(r.bookingId)||previous&&(at>previous.at||at===previous.at&&r.bookingId>=previous.id))invalid();
  seen.add(r.bookingId);previous={at,id:r.bookingId};return {...r,requestedAt};
 });
 let inbox;
 if(value.inbox!==undefined){
  const v=value.inbox;
  if(!v||!['awaiting','reviewRequired','exhausted','unlinked'].every(k=>minor(v[k]))||!Number.isSafeInteger(v.reviewRequired+v.exhausted)||v.unlinked>v.reviewRequired+v.exhausted)invalid();
  inbox={awaiting:v.awaiting,reviewRequired:v.reviewRequired,exhausted:v.exhausted,unlinked:v.unlinked};
 }
 return {rows,more:value.more,...(inbox?{inbox}:{})};
}
const copy={
 en:{unavailable:'Payment review unavailable.',not_recorded:'No appointment payment record is available.',review_required:'Payment records require reconciliation.',pending:'Pending',authorized:'Authorized',captured:'Captured',failed:'Failed',refunded:'Refund recorded',cancelled:'Cancelled',record:'Recorded payment',review:'Cancellation payment action requires review.',proposed:'Proposed refund',providerProcessed:'Provider-reported refund processed',retained:'Proposed retained amount',void:'Authorization void requires review.',none:'No payment action requested.',disclaimer:'Recorded status only. This screen does not confirm a bank payment or refund.'},
 hi:{unavailable:'भुगतान समीक्षा उपलब्ध नहीं है।',not_recorded:'अपॉइंटमेंट का भुगतान रिकॉर्ड उपलब्ध नहीं है।',review_required:'भुगतान रिकॉर्ड की जाँच आवश्यक है।',pending:'लंबित',authorized:'अधिकृत',captured:'दर्ज भुगतान',failed:'असफल',refunded:'रिफंड दर्ज',cancelled:'रद्द',record:'भुगतान रिकॉर्ड',review:'रद्द करने से जुड़ी भुगतान कार्रवाई की समीक्षा आवश्यक है।',proposed:'प्रस्तावित रिफंड',providerProcessed:'भुगतान प्रदाता के अनुसार रिफंड संसाधित',retained:'प्रस्तावित रखी जाने वाली राशि',void:'भुगतान प्राधिकरण रद्द करने की समीक्षा आवश्यक है।',none:'भुगतान कार्रवाई का अनुरोध नहीं किया गया।',disclaimer:'केवल दर्ज स्थिति। यह स्क्रीन बैंक भुगतान या रिफंड की पुष्टि नहीं करती है।'}
};
export function appointmentFinanceLines(value,language='en'){
 const r=value??unknown(),c=copy[language.toLowerCase().split('-')[0]==='hi'?'hi':'en'];
 const money=v=>formatWorkspaceMoney(v,r.currency,language);
 const lines=[r.amountMinor===null?c[r.paymentState]??c.unavailable:c.record+': '+c[r.paymentState]+' · '+money(r.amountMinor)];
 if(r.refund){
  const f=r.refund;
  if(r.providerRefund){
   lines.push(c.providerProcessed+': '+money(r.providerRefund.amountMinor));
   if(f.retainedMinor>0)lines.push(c.retained+': '+money(f.retainedMinor));
  }else{
   lines.push(f.action==='void'?c.void:f.action==='none'&&f.status==='not_required'&&!r.reviewRequired?c.none:c.review);
   if(f.requestedMinor!==null&&['captured','refunded'].includes(r.paymentState))lines.push(c.proposed+': '+money(f.requestedMinor)+' · '+c.retained+': '+money(f.retainedMinor));
  }
 }else if(r.reviewRequired&&r.paymentState!=='review_required')lines.push(c.review);
 lines.push(c.disclaimer);return lines;
}
