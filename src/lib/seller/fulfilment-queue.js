// One bounded cursor and filter contract shared by web, native, and the read API.
// No caller-supplied business IDs, raw PostgREST expressions or offsets.
import {parseAppointmentTimestamp} from '../services/appointment-slots.js';
export const FULFILMENT_VIEWS=Object.freeze(['all','outstanding','pending','packed','shipped','delivered','cancelled']);
const names=['fulfilmentView','fulfilmentBeforeAt','fulfilmentBeforeId','fulfilmentId'];
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const invalid=()=>{throw Error('Invalid fulfilment scope');};
function instant(v){
 const n=parseAppointmentTimestamp(v);
 // PostgreSQL uses microseconds; compare the remainder after JS milliseconds.
 const remainder=(/\.(\d{1,6})(?:Z|[+-]\d{2}:\d{2})$/i.exec(v)?.[1]??'').padEnd(6,'0').slice(3);
 return BigInt(n)*1000n+BigInt(remainder);
}
export function parseFulfilmentQuery(params,{ignoreOther=false}={}){
 for(const k of params.keys())if((!ignoreOther&&!names.includes(k))||names.includes(k)&&params.getAll(k).length!==1)invalid();
 if(!names.some(k=>params.has(k)))return null;
 const exact=params.get('fulfilmentId'),view=params.get('fulfilmentView'),at=params.get('fulfilmentBeforeAt'),id=params.get('fulfilmentBeforeId');
 if(exact!==null){
  if(!uuid(exact)||view!==null||at!==null||id!==null)invalid();
  return{kind:'exact',fulfilmentId:exact.toLowerCase()};
 }
 if(!FULFILMENT_VIEWS.includes(view)||(at===null)!==(id===null))invalid();
 if(at!==null){if(!uuid(id))invalid();instant(at);}
 return{kind:'page',view,beforeAt:at,beforeId:id?.toLowerCase()??null};
}
export function fulfilmentQueryParams(q){
 const p=new URLSearchParams();
 if(q===null||q===undefined)return p;
 if(q.kind==='exact'&&Object.keys(q).sort().join(',')==='fulfilmentId,kind')p.set('fulfilmentId',q.fulfilmentId);
 else if(q.kind==='page'&&Object.keys(q).sort().join(',')==='beforeAt,beforeId,kind,view'){
  p.set('fulfilmentView',q.view);
  if(q.beforeAt!==null||q.beforeId!==null){if(typeof q.beforeAt!=='string'||typeof q.beforeId!=='string')invalid();p.set('fulfilmentBeforeAt',q.beforeAt);p.set('fulfilmentBeforeId',q.beforeId);}
 }else invalid();
 parseFulfilmentQuery(p);return p;
}
export const firstFulfilmentPage=(view='all')=>parseFulfilmentQuery(new URLSearchParams({fulfilmentView:view}));
export function olderFulfilmentPage(q,section){
 if(!section||section.state!=='available'||!section.more||section.rows.length!==25)return null;
 const last=section.rows.at(-1);
 try{return parseFulfilmentQuery(new URLSearchParams({fulfilmentView:q?.kind==='page'?q.view:'all',fulfilmentBeforeAt:last.created_at,fulfilmentBeforeId:last.id}));}catch{return null;}
}
export const exactFulfilment=id=>parseFulfilmentQuery(new URLSearchParams({fulfilmentId:id}));
const outstanding=['pending','packed','shipped'];
export const fulfilmentStatuses=view=>view==='all'?null:view==='outstanding'?outstanding:[view];
function compare(row,at,id){
 const x=instant(row.created_at),y=instant(at);
 return x<y?-1:x>y?1:row.id.toLowerCase()<id.toLowerCase()?-1:row.id.toLowerCase()>id.toLowerCase()?1:0;
}
// Validate returned scope as well as request syntax; do not trust a partial,
// incorrectly sorted or out-of-scope response to drive a status change.
export function assertFulfilmentPage(section,q){
 if(!q)return section;
 q=parseFulfilmentQuery(fulfilmentQueryParams(q));
 if(section.state!=='available')return section;
 const rows=section.rows;
 if(q.kind==='exact'){
  if(section.more||rows.length>1||rows.some(r=>r.id!==q.fulfilmentId))invalid();
  return section;
 }
 if(section.more&&rows.length!==25)invalid();
 const statuses=fulfilmentStatuses(q.view);
 for(let i=0;i<rows.length;i++){
  const r=rows[i];if(!uuid(r.id))invalid();instant(r.created_at);
  if(statuses&&!statuses.includes(r.status)||q.beforeAt&&compare(r,q.beforeAt,q.beforeId)>=0||i&&compare(r,rows[i-1].created_at,rows[i-1].id)>=0)invalid();
 }
 return section;
}
export function fulfilmentViewLabel(view,language='en'){
 const en={all:'All fulfilments',outstanding:'Outstanding',pending:'Awaiting packing',packed:'Packed',shipped:'Shipped',delivered:'Delivered',cancelled:'Cancelled'};
 const hi={all:'सभी शिपमेंट',outstanding:'लंबित शिपमेंट',pending:'पैकिंग बाकी',packed:'पैक किए गए',shipped:'भेजे गए',delivered:'वितरित',cancelled:'रद्द'};
 return (language==='hi'?hi:en)[view];
}
