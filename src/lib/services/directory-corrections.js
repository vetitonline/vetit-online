const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const invalid=()=>{throw Error('Invalid directory correction command or receipt.');};
export const correctionReasons=Object.freeze(['incorrect-contact','incorrect-details','privacy','owner-request','source-rights','duplicate','stale']);
const types=['correct','remove'],outcomes=['withdrawn','no-change'];
const base=['action','expectedActor'];
const fields={read:[...base,'requestId'],submit:[...base,'requestId','directoryId','requestType','reason','confirmed'],queue:[...base,'afterAt','afterId','limit'],resolve:[...base,'requestId','decisionId','evidenceRef','outcome','reviewed','confirmed']};
// PostgreSQL may include six fractional-second digits. Preserve them for cursors.
function micros(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v))invalid();
 const millis=Date.parse(v);if(!Number.isFinite(millis))invalid();
 return millis*1000+Number((v.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3));
}
const cmp=(a,b)=>micros(a.submittedAt)-micros(b.submittedAt)|| (a.requestId===b.requestId?0:a.requestId>b.requestId?1:-1);
export function normalizeDirectoryCorrectionCommand(mode,v){
 const permitted=mode==='reporter'?['read','submit']:mode==='admin'?['read','queue','resolve']:[];
 if(!permitted.includes(v?.action)||!exact(v,fields[v.action])||!uuid(v.expectedActor))invalid();
 const keys=fields[v.action];
 for(const k of ['requestId','directoryId','decisionId','evidenceRef'])if(keys.includes(k)&&!uuid(v[k]))invalid();
 if(keys.includes('confirmed')&&v.confirmed!==true)invalid();
 if(v.action==='submit'&&(!types.includes(v.requestType)||!correctionReasons.includes(v.reason)))invalid();
 if(v.action==='resolve'&&(!outcomes.includes(v.outcome)||v.reviewed!==true))invalid();
 if(v.action==='queue'){
  if(!Number.isInteger(v.limit)||v.limit<1||v.limit>20||(v.afterAt===null)!==(v.afterId===null))invalid();
  if(v.afterAt!==null){micros(v.afterAt);if(!uuid(v.afterId))invalid();}
 }
 return Object.fromEntries(keys.map(k=>[k,v[k]]));
}
const receiptKeys=['scope','requestId','directoryId','requestType','reason','status','submittedAt','resolvedAt','publicationChangedByRequest','providerVerified','bookingEnabled'];
export function projectDirectoryCorrectionReceipt(v,c={}){
 if(!exact(v,receiptKeys)||v.scope!=='private-directory-correction'||!uuid(v.requestId)||!uuid(v.directoryId)||!types.includes(v.requestType)||!correctionReasons.includes(v.reason)||
 !['pending',...outcomes].includes(v.status)||['publicationChangedByRequest','providerVerified','bookingEnabled'].some(k=>v[k]!==false))invalid();
 const submitted=micros(v.submittedAt);
 if(v.status==='pending'?v.resolvedAt!==null:micros(v.resolvedAt)<submitted)invalid();
 if(c.requestId!==undefined&&v.requestId!==c.requestId||c.action==='submit'&&(v.directoryId!==c.directoryId||v.requestType!==c.requestType||v.reason!==c.reason)||c.action==='resolve'&&v.status!==c.outcome)invalid();
 return Object.fromEntries(receiptKeys.map(k=>[k,v[k]]));
}
export function projectDirectoryCorrectionQueue(v,c){
 if(!exact(v,['state','items','hasMore'])||v.state!=='available'||!Array.isArray(v.items)||typeof v.hasMore!=='boolean'||v.items.length>c.limit||v.hasMore&&v.items.length!==c.limit)invalid();
 const items=v.items.map(r=>projectDirectoryCorrectionReceipt(r));
 let previous=c.afterAt===null?null:{submittedAt:c.afterAt,requestId:c.afterId};
 const seen=new Set();
 for(const item of items){if(item.status!=='pending'||seen.has(item.requestId)||previous&&cmp(previous,item)>=0)invalid();seen.add(item.requestId);previous=item;}
 return {items,hasMore:v.hasMore};
}
