import {createPrivateInbox,inboxId as id,inboxTime as time} from '../notifications/private-inbox.js';
const version=v=>{if(!Number.isInteger(v)||v<1||v>2147483647)throw Error('Invalid notification version');return v;};
const parseVersion=v=>{if(typeof v!=='string'||!/^[1-9]\d{0,9}$/.test(v))throw Error('Invalid notification version');return version(Number(v));};
const statuses=['acknowledged','escalated','resolved'];
const initial=()=>({kind:'list',beforeAt:null,beforeCaseId:null,beforeVersion:null});
export function parseSupportNotificationQuery(p){
 if(p.getAll('view').length!==1)throw Error('Invalid view');
 if(p.get('view')==='inbox'){
  if(p.size===1)return initial();
  if(p.size!==4||['beforeAt','beforeCaseId','beforeVersion'].some(k=>p.getAll(k).length!==1))throw Error('Invalid cursor');
  return{kind:'list',beforeAt:time(p.get('beforeAt')),beforeCaseId:id(p.get('beforeCaseId')),beforeVersion:parseVersion(p.get('beforeVersion'))};
 }
 if(p.get('view')!=='event'||p.size!==3||p.getAll('caseId').length!==1||p.getAll('version').length!==1)throw Error('Invalid notification query');
 return{kind:'event',caseId:id(p.get('caseId')),version:parseVersion(p.get('version'))};
}
export function supportNotificationParams(q){
 let p;
 if(q.kind==='list'){
  p=new URLSearchParams({view:'inbox'});
  if(q.beforeAt!==null||q.beforeCaseId!==null||q.beforeVersion!==null){
   p.set('beforeAt',q.beforeAt);p.set('beforeCaseId',q.beforeCaseId);p.set('beforeVersion',String(q.beforeVersion));
  }
 }else if(q.kind==='event')p=new URLSearchParams({view:'event',caseId:q.caseId,version:String(q.version)});
 else throw Error('Invalid notification query');
 parseSupportNotificationQuery(p);return p;
}
export function supportNotificationReadCommand(v){
 if(!v||Object.keys(v).sort().join(',')!=='caseId,version')throw Error('Invalid read command');
 return{caseId:id(v.caseId),version:version(v.version)};
}
const item=v=>{
 if(!statuses.includes(v?.status))throw Error('Invalid notification status');
 const createdAt=time(v.createdAt),readAt=v.readAt===null?null:time(v.readAt);
 if(readAt!==null&&Date.parse(readAt)<Date.parse(createdAt))throw Error('Invalid read date');
 return{caseId:id(v.caseId),version:version(v.version),status:v.status,createdAt,readAt};
};
const key=v=>v.caseId+':'+v.version;
export function normalizeSupportNotifications(v,actor,q){
 if(v?.state!=='available'||id(v.accountId)!==id(actor))throw Error('Invalid notification account');
 if(q.kind==='event'){
  const row=item(v.item);if(key(row)!==key(q))throw Error('Invalid notification identity');
  return{kind:'event',state:'available',accountId:id(actor),item:row};
 }
 if(q.kind!=='list'||!Array.isArray(v.rows)||v.rows.length>20||typeof v.more!=='boolean'||v.more&&v.rows.length!==20)throw Error('Invalid notification page');
 const rows=v.rows.map(item);
 if(new Set(rows.map(key)).size!==rows.length||q.beforeCaseId&&rows.some(r=>r.caseId===q.beforeCaseId&&r.version===q.beforeVersion))throw Error('Invalid notification page');
 return{kind:'list',state:'available',accountId:id(actor),rows,more:v.more};
}
export function normalizeSupportNotificationReceipt(v,actor,command){
 if(v?.state!=='read'||id(v.accountId)!==id(actor))throw Error('Invalid read receipt');
 const row=item(v.item);if(key(row)!==key(command)||row.readAt===null)throw Error('Unconfirmed notification');
 return{state:'read',accountId:id(actor),item:row};
}
const inbox=createPrivateInbox({path:'/api/account/support-notifications',parseQuery:parseSupportNotificationQuery,params:supportNotificationParams,readCommand:supportNotificationReadCommand,normalize:normalizeSupportNotifications,receipt:normalizeSupportNotificationReceipt,initial,key,
 next:last=>({kind:'list',beforeAt:last.createdAt,beforeCaseId:last.caseId,beforeVersion:last.version})});
export const supportNotificationsResponse=inbox.response;
export const requestSupportNotifications=inbox.request;
export function createSupportNotificationWorkspace(options){
 const host=inbox.workspace(options);
 return{...host,markRead:(caseId,version)=>host.markRead({caseId,version})};
}
export const supportNotificationCopy=language=>language==='hi'?{
 title:'सहायता सूचनाएँ',notice:'केवल ऐप में सहायता अपडेट। ईमेल, एसएमएस और पुश वितरण चालू नहीं हैं।',loading:'सूचनाएँ जाँच रहे हैं…',marking:'पढ़ी गई स्थिति दर्ज कर रहे हैं…',unavailable:'सूचनाएँ उपलब्ध नहीं हैं।',uncertain:'पढ़ी गई स्थिति की पुष्टि नहीं हुई। फिर जाँचें।',confirmed:'पढ़ी गई स्थिति की पुष्टि हुई।',unconfirmed:'सूचना अभी अपठित है।',empty:'कोई सहायता सूचना नहीं।',unread:'अपठित',read:'पढ़ी गई',mark:'पढ़ा हुआ दर्ज करें',open:'अनुरोध की बातचीत देखें',newest:'नई सूचनाएँ',older:'पुरानी सूचनाएँ',recheck:'पढ़ी गई स्थिति जाँचें',back:'सहायता पर लौटें'
}:{
 title:'Support notifications',notice:'In-app support updates only. Email, SMS and push delivery are not enabled.',loading:'Checking notifications…',marking:'Marking notification as read…',unavailable:'Notifications are unavailable.',uncertain:'Read status not confirmed. Check the notification again.',confirmed:'Read status confirmed.',unconfirmed:'The notification is still unread.',empty:'No support notifications.',unread:'Unread',read:'Read',mark:'Mark as read',open:'View case conversation',newest:'Newest notifications',older:'Older notifications',recheck:'Check read status',back:'Back to support requests'
};
