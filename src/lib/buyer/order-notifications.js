import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {createPrivateInbox,inboxId as id,inboxTime as time} from '../notifications/private-inbox.js';
import {supportNotificationCopy} from '../support/notifications.js';
export const orderNotificationsEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeOrderNotificationsEnabled=(origin,flag,revision)=>orderNotificationsEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const source=v=>{if(!['order','parcel'].includes(v))throw Error('Invalid notification source');return v;};
const initial=()=>({kind:'list',beforeAt:null,beforeSource:null,beforeId:null});
const parcelStatuses=['parcel_packed','parcel_shipped','parcel_delivered','parcel_cancelled'];
export function parseOrderNotificationQuery(p){
 if(p.getAll('view').length!==1)throw Error('Invalid view');
 if(p.get('view')==='inbox'){
  if(p.size===1)return initial();
  if(p.size!==4||['beforeAt','beforeSource','beforeId'].some(k=>p.getAll(k).length!==1))throw Error('Invalid cursor');
  return{kind:'list',beforeAt:time(p.get('beforeAt')),beforeSource:source(p.get('beforeSource')),beforeId:id(p.get('beforeId'))};
 }
 if(p.get('view')!=='event'||p.size!==3||p.getAll('source').length!==1||p.getAll('referenceId').length!==1)throw Error('Invalid notification query');
 return{kind:'event',source:source(p.get('source')),referenceId:id(p.get('referenceId'))};
}
export function orderNotificationParams(q){
 let p;
 if(q.kind==='list'){
  p=new URLSearchParams({view:'inbox'});
  if(q.beforeAt!==null||q.beforeSource!==null||q.beforeId!==null){p.set('beforeAt',q.beforeAt);p.set('beforeSource',q.beforeSource);p.set('beforeId',q.beforeId);}
 }else if(q.kind==='event')p=new URLSearchParams({view:'event',source:q.source,referenceId:q.referenceId});
 else throw Error('Invalid notification query');
 parseOrderNotificationQuery(p);return p;
}
export function orderNotificationReadCommand(v){
 if(!v||Object.keys(v).sort().join(',')!=='referenceId,source')throw Error('Invalid read command');
 return{source:source(v.source),referenceId:id(v.referenceId)};
}
const key=v=>v.source+':'+v.referenceId;
function item(v){
 const kind=source(v?.source),referenceId=id(v.referenceId),orderId=id(v.orderId),parcelId=v.parcelId===null?null:id(v.parcelId),status=v.status;
 if(kind==='order'?(referenceId!==orderId||parcelId!==null||status!=='order_recorded'):(parcelId===null||!parcelStatuses.includes(status)))throw Error('Invalid order notification');
 const createdAt=time(v.createdAt),readAt=v.readAt===null?null:time(v.readAt);
 if(readAt!==null&&Date.parse(readAt)<Date.parse(createdAt))throw Error('Invalid read date');
 return{source:kind,referenceId,orderId,parcelId,status,createdAt,readAt};
}
export function normalizeOrderNotifications(v,actor,q){
 if(v?.state!=='available'||id(v.accountId)!==id(actor))throw Error('Invalid notification account');
 if(q.kind==='event'){
  const row=item(v.item);if(key(row)!==key(q))throw Error('Invalid notification identity');
  return{kind:'event',state:'available',accountId:id(actor),item:row};
 }
 if(q.kind!=='list'||!Array.isArray(v.rows)||v.rows.length>20||typeof v.more!=='boolean'||v.more&&v.rows.length!==20)throw Error('Invalid notification page');
 const rows=v.rows.map(item);
 if(new Set(rows.map(key)).size!==rows.length||q.beforeId&&rows.some(r=>r.referenceId===q.beforeId&&r.source===q.beforeSource))throw Error('Invalid notification page');
 return{kind:'list',state:'available',accountId:id(actor),rows,more:v.more};
}
export function normalizeOrderNotificationReceipt(v,actor,command){
 if(v?.state!=='read'||id(v.accountId)!==id(actor))throw Error('Invalid read receipt');
 const row=item(v.item);if(key(row)!==key(command)||row.readAt===null)throw Error('Unconfirmed notification');
 return{state:'read',accountId:id(actor),item:row};
}
const inbox=createPrivateInbox({path:'/api/buyer/order-notifications',parseQuery:parseOrderNotificationQuery,params:orderNotificationParams,readCommand:orderNotificationReadCommand,normalize:normalizeOrderNotifications,receipt:normalizeOrderNotificationReceipt,initial,key,
 next:last=>({kind:'list',beforeAt:last.createdAt,beforeSource:last.source,beforeId:last.referenceId})});
export const orderNotificationsResponse=inbox.response;
export const requestOrderNotifications=inbox.request;
export const createOrderNotificationWorkspace=inbox.workspace;
export const orderNotificationCopy=language=>{
 const hi=language==='hi',base=supportNotificationCopy(language);
 return{...base,title:hi?'ऑर्डर सूचनाएँ':'Order notifications',notice:hi?'केवल ऐप में दर्ज ऑर्डर और पार्सल अपडेट। ये भुगतान या रिफंड की पुष्टि नहीं हैं। ईमेल, एसएमएस और पुश चालू नहीं हैं।':'Recorded order and parcel updates only. They do not confirm payment or refunds. Email, SMS and push delivery are not enabled.',empty:hi?'कोई ऑर्डर सूचना नहीं।':'No order notifications.',open:hi?'ऑर्डर देखें':'View order',back:hi?'ऑर्डर सूचनाओं पर लौटें':'Back to order notifications',latest:hi?'नवीनतम ऑर्डर अपडेट':'Order updates — newest first',parcel:hi?'पार्सल':'Parcel',order:hi?'ऑर्डर':'Order'};
};
export function orderNotificationLabel(status,language){
 const labels=language==='hi'?{order_recorded:'ऑर्डर दर्ज हुआ',parcel_packed:'पार्सल पैक किया गया',parcel_shipped:'पार्सल भेजा गया',parcel_delivered:'पार्सल डिलीवर के रूप में दर्ज',parcel_cancelled:'पार्सल रद्द के रूप में दर्ज'}:{order_recorded:'Order recorded',parcel_packed:'Parcel marked packed',parcel_shipped:'Parcel marked shipped',parcel_delivered:'Parcel marked delivered',parcel_cancelled:'Parcel marked cancelled'};
 return labels[status];
}
