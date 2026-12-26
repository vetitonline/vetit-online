import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {createPrivateInbox,inboxId as id,inboxTime as time} from '../notifications/private-inbox.js';
import {orderNotificationCopy} from './order-notifications.js';
export const paymentNotificationsEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativePaymentNotificationsEnabled=(origin,flag,revision)=>paymentNotificationsEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const source=v=>{if(!['payment','refund'].includes(v))throw Error('Invalid notification source');return v;};
const initial=()=>({kind:'list',beforeAt:null,beforeSource:null,beforeOrder:null,beforeId:null});
const identity=v=>{
 const kind=source(v.source),orderId=id(v.orderId),referenceId=id(v.referenceId);
 if(kind==='payment'&&orderId!==referenceId)throw Error('Invalid capture reference');
 return{source:kind,orderId,referenceId};
};
export function parsePaymentNotificationQuery(p){
 if(p.getAll('view').length!==1)throw Error('Invalid view');
 if(p.get('view')==='inbox'){
  if(p.size===1)return initial();
  if(p.size!==5||['beforeAt','beforeSource','beforeOrder','beforeId'].some(k=>p.getAll(k).length!==1))throw Error('Invalid cursor');
  const fields=identity({source:p.get('beforeSource'),orderId:p.get('beforeOrder'),referenceId:p.get('beforeId')});
  return{kind:'list',beforeAt:time(p.get('beforeAt')),beforeSource:fields.source,beforeOrder:fields.orderId,beforeId:fields.referenceId};
 }
 if(p.get('view')!=='event'||p.size!==4||['source','orderId','referenceId'].some(k=>p.getAll(k).length!==1))throw Error('Invalid notification query');
 return{kind:'event',...identity({source:p.get('source'),orderId:p.get('orderId'),referenceId:p.get('referenceId')})};
}
export function paymentNotificationParams(q){
 let p;
 if(q.kind==='list'){
  p=new URLSearchParams({view:'inbox'});
  if([q.beforeAt,q.beforeSource,q.beforeOrder,q.beforeId].some(v=>v!==null)){p.set('beforeAt',q.beforeAt);p.set('beforeSource',q.beforeSource);p.set('beforeOrder',q.beforeOrder);p.set('beforeId',q.beforeId);}
 }else if(q.kind==='event')p=new URLSearchParams({view:'event',...identity(q)});
 else throw Error('Invalid notification query');
 parsePaymentNotificationQuery(p);return p;
}
export function paymentNotificationReadCommand(v){
 if(!v||Object.keys(v).sort().join(',')!=='orderId,referenceId,source')throw Error('Invalid read command');
 return identity(v);
}
const key=v=>v.source+':'+v.orderId+':'+v.referenceId;
function item(v){
 const fields=identity(v??{}),status=v.status,amountMinor=v.amountMinor;
 if((fields.source==='payment'?status!=='capture_recorded':status!=='refund_processed')||v.currency!=='INR'||!Number.isSafeInteger(amountMinor)||amountMinor<=0)throw Error('Invalid recorded payment outcome');
 const createdAt=time(v.createdAt),readAt=v.readAt===null?null:time(v.readAt);
 if(readAt!==null&&Date.parse(readAt)<Date.parse(createdAt))throw Error('Invalid read date');
 return{...fields,status,amountMinor,currency:'INR',createdAt,readAt};
}
export function normalizePaymentNotifications(v,actor,q){
 if(v?.state!=='available'||id(v.accountId)!==id(actor))throw Error('Invalid notification account');
 if(q.kind==='event'){
  const row=item(v.item);if(key(row)!==key(q))throw Error('Invalid notification identity');
  return{kind:'event',state:'available',accountId:id(actor),item:row};
 }
 if(q.kind!=='list'||!Array.isArray(v.rows)||v.rows.length>20||typeof v.more!=='boolean'||v.more&&v.rows.length!==20)throw Error('Invalid notification page');
 const rows=v.rows.map(item);
 if(new Set(rows.map(key)).size!==rows.length||q.beforeId&&rows.some(r=>r.referenceId===q.beforeId&&r.source===q.beforeSource&&r.orderId===q.beforeOrder))throw Error('Invalid notification page');
 return{kind:'list',state:'available',accountId:id(actor),rows,more:v.more};
}
export function normalizePaymentNotificationReceipt(v,actor,command){
 if(v?.state!=='read'||id(v.accountId)!==id(actor))throw Error('Invalid read receipt');
 const row=item(v.item);if(key(row)!==key(command)||row.readAt===null)throw Error('Unconfirmed notification');
 return{state:'read',accountId:id(actor),item:row};
}
const inbox=createPrivateInbox({path:'/api/buyer/payment-notifications',parseQuery:parsePaymentNotificationQuery,params:paymentNotificationParams,readCommand:paymentNotificationReadCommand,normalize:normalizePaymentNotifications,receipt:normalizePaymentNotificationReceipt,initial,key,
 next:last=>({kind:'list',beforeAt:last.createdAt,beforeSource:last.source,beforeOrder:last.orderId,beforeId:last.referenceId})});
export const paymentNotificationsResponse=inbox.response;
export const requestPaymentNotifications=inbox.request;
export const createPaymentNotificationWorkspace=inbox.workspace;
export const paymentNotificationCopy=language=>{
 const hi=language==='hi',base=orderNotificationCopy(language);
 return{...base,title:hi?'भुगतान और रिफंड सूचनाएँ':'Payment and refund notifications',notice:hi?'केवल टेस्ट में दर्ज लेनदेन। रिफंड संसाधित होने का अर्थ बैंक खाते में धन पहुँचना नहीं है। ईमेल, एसएमएस और पुश चालू नहीं हैं।':'Recorded Test transaction outcomes only. A processed refund does not confirm that money has reached your bank account. Email, SMS and push delivery are not enabled.',empty:hi?'कोई भुगतान या रिफंड सूचना नहीं।':'No payment or refund notifications.',back:hi?'भुगतान सूचनाओं पर लौटें':'Back to payment and refund notifications',latest:hi?'नवीनतम लेनदेन अपडेट':'Payment and refund updates — newest first'};
};
export function paymentNotificationLabel(status,language){
 const labels=language==='hi'?{capture_recorded:'भुगतान कैप्चर दर्ज हुआ',refund_processed:'रिफंड संसाधित होने का रिकॉर्ड'}:{capture_recorded:'Payment capture recorded',refund_processed:'Refund processed — recorded'};
 return labels[status];
}
