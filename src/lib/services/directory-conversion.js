import {directoryStates} from './directory-public.js';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const invalid=()=>{throw Error('Invalid conversion summary.');};
export const directoryConversionCountKeys=Object.freeze(['released','visible','expired','withdrawn','claimOffered','claimAccepted','ownershipAssociated','awaitingReview','associatedVisible']);
export function normalizeDirectoryConversionQuery(params){
 if(!(params instanceof URLSearchParams)||[...params.keys()].some(k=>!['state','city'].includes(k))||['state','city'].some(k=>params.getAll(k).length>1))invalid();
 const region=params.get('state')?.trim()||null,city=params.get('city')?.trim()||null;
 if(region!==null&&!directoryStates.includes(region)||city!==null&&(region===null||city.length>100||/[\p{Cc}\p{Cf}]/u.test(city)))invalid();
 return {region,city};
}
export function projectDirectoryConversionSummary(v,scope){
 if(!exact(v,['state','scope','market','cohort','region','city','snapshotAt','counts','contactEventsMeasured','bookingsMeasured','feesActivated'])||
 v.state!=='available'||v.scope!=='private-directory-conversion'||v.market!=='IN'||v.cohort!=='ever-released'||v.region!==scope.region||v.city!==scope.city||
 typeof v.snapshotAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v.snapshotAt)||!Number.isFinite(Date.parse(v.snapshotAt))||
 ['contactEventsMeasured','bookingsMeasured','feesActivated'].some(k=>v[k]!==false)||!exact(v.counts,directoryConversionCountKeys)||directoryConversionCountKeys.some(k=>!Number.isSafeInteger(v.counts[k])||v.counts[k]<0))invalid();
 const c=v.counts;
 if(c.visible+c.expired+c.withdrawn!==c.released||c.claimOffered>c.released||c.claimAccepted>c.claimOffered||c.ownershipAssociated+c.awaitingReview>c.claimAccepted||c.associatedVisible>Math.min(c.visible,c.ownershipAssociated))invalid();
 return {...v,counts:Object.fromEntries(directoryConversionCountKeys.map(k=>[k,c[k]]))};
}
