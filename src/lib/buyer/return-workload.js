// Staff-only workflow counts. Never infer policy eligibility or refund amount.
import {allowTestReturnProgress,returnQueueStages} from './return-intake.js';
import {returnSafetyEnabled} from '../commerce/return-policy-screening.js';
export const returnWorkloadStages=Object.freeze(Object.keys(returnQueueStages).filter(k=>k!=='all'));
export const allowTestReturnWorkload=(origin,intake,decisions,progress,safety,workload)=>
 allowTestReturnProgress(origin,intake,decisions,progress)&&returnSafetyEnabled(origin,safety)&&workload==='true';
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const count=v=>Number.isSafeInteger(v)&&v>=0;
const timestamp=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v))return false;
 const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString().slice(0,23)===v.slice(0,23);
};
export function normalizeReturnWorkload(v){
 if(!exact(v,['state','total','stages'])||v.state!=='available'||!count(v.total)||!Array.isArray(v.stages)||v.stages.length!==returnWorkloadStages.length)throw Error('Return workload unavailable');
 let total=0;const rows=new Map();
 for(const row of v.stages){
  if(!exact(row,['stage','count','ownCount','oldestRequestedAt'])||!returnWorkloadStages.includes(row.stage)||rows.has(row.stage)||
    !count(row.count)||!count(row.ownCount)||row.ownCount>row.count||!(row.count===0?row.oldestRequestedAt===null:timestamp(row.oldestRequestedAt)))
   throw Error('Invalid workload stage');
  total+=row.count;if(!count(total))throw Error('Invalid workload total');
  rows.set(row.stage,{stage:row.stage,count:row.count,ownCount:row.ownCount,oldestRequestedAt:row.oldestRequestedAt});
 }
 if(total!==v.total)throw Error('Workload total mismatch');
 return {state:'available',total,stages:returnWorkloadStages.map(stage=>rows.get(stage))};
}
