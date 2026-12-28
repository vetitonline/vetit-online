const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const invalid=()=>{throw Error('Invalid directory interest command or receipt.');};
export const interestClosureReasons=Object.freeze(['not-interested','duplicate','unable-to-confirm','withdrawn','not-eligible']);
const base=['action','expectedActor'];
const fields={read:[...base,'requestId'],submit:[...base,'requestId','directoryId','confirmed'],withdraw:[...base,'requestId','decisionId','confirmed'],queue:[...base,'afterAt','afterId','limit'],resolve:[...base,'requestId','decisionId','evidenceRef','outcome','reason','claimId','reviewed','confirmed']};
function micros(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v))invalid();
 const ms=Date.parse(v);if(!Number.isFinite(ms))invalid();
 return ms*1000+Number((v.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3));
}
const cmp=(a,b)=>micros(a.submittedAt)-micros(b.submittedAt)||(a.requestId===b.requestId?0:a.requestId>b.requestId?1:-1);
export function normalizeDirectoryInterestCommand(mode,v){
 const permitted=mode==='provider'?['read','submit','withdraw']:mode==='admin'?['read','queue','resolve']:[];
 if(!permitted.includes(v?.action)||!exact(v,fields[v.action])||!uuid(v.expectedActor))invalid();
 const keys=fields[v.action];
 for(const k of ['requestId','directoryId','decisionId','evidenceRef'])if(keys.includes(k)&&!uuid(v[k]))invalid();
 if(keys.includes('confirmed')&&v.confirmed!==true)invalid();
 if(v.action==='resolve'){
  if(v.reviewed!==true||!(v.outcome==='claim-linked'&&v.reason==='claim-coordinated'&&uuid(v.claimId)||v.outcome==='closed'&&interestClosureReasons.includes(v.reason)&&v.claimId===null))invalid();
 }
 if(v.action==='queue'){
  if(!Number.isInteger(v.limit)||v.limit<1||v.limit>20||(v.afterAt===null)!==(v.afterId===null))invalid();
  if(v.afterAt!==null){micros(v.afterAt);if(!uuid(v.afterId))invalid();}
 }
 return Object.fromEntries(keys.map(k=>[k,v[k]]));
}
const receiptKeys=['scope','requestId','directoryId','status','reason','claimId','submittedAt','resolvedAt','ownershipVerified','providerVerified','bookingEnabled','feesActivated'];
export function projectDirectoryInterestReceipt(v,c={}){
 if(!exact(v,receiptKeys)||v.scope!=='private-provider-interest'||!uuid(v.requestId)||!uuid(v.directoryId)||['ownershipVerified','providerVerified','bookingEnabled','feesActivated'].some(k=>v[k]!==false))invalid();
 const submitted=micros(v.submittedAt);
 if(v.status==='pending'){
  if(v.reason!==null||v.claimId!==null||v.resolvedAt!==null)invalid();
 }else{
  if(micros(v.resolvedAt)<submitted)invalid();
  if(!(v.status==='claim-linked'&&v.reason==='claim-coordinated'&&uuid(v.claimId)||v.status==='closed'&&[...interestClosureReasons,'requester-withdrew'].includes(v.reason)&&v.claimId===null))invalid();
 }
 if(c.requestId!==undefined&&v.requestId!==c.requestId||c.action==='submit'&&v.directoryId!==c.directoryId||
 c.action==='withdraw'&&(v.status!=='closed'||v.reason!=='requester-withdrew')||
 c.action==='resolve'&&(v.status!==c.outcome||v.reason!==c.reason||v.claimId!==c.claimId))invalid();
 return Object.fromEntries(receiptKeys.map(k=>[k,v[k]]));
}
export function projectDirectoryInterestQueue(v,c){
 if(!exact(v,['state','items','hasMore'])||v.state!=='available'||!Array.isArray(v.items)||typeof v.hasMore!=='boolean'||v.items.length>c.limit||v.hasMore&&v.items.length!==c.limit)invalid();
 const items=v.items.map(r=>{
  if(!exact(r,[...receiptKeys,'requesterId','intakeId'])||!uuid(r.requesterId)||!uuid(r.intakeId))invalid();
  const {requesterId,intakeId,...receipt}=r;
  return {...projectDirectoryInterestReceipt(receipt),requesterId,intakeId};
 });
 let previous=c.afterAt===null?null:{submittedAt:c.afterAt,requestId:c.afterId};
 const seen=new Set();
 for(const item of items){if(item.status!=='pending'||seen.has(item.requestId)||previous&&cmp(previous,item)>=0)invalid();seen.add(item.requestId);previous=item;}
 return {items,hasMore:v.hasMore};
}
