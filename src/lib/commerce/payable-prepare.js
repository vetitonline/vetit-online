// Shared versioned command/receipt for explicit payable preparation.
// A prepared context is not payment permission, policy acceptance or an order.
import {isAddressRevision} from '../buyer/address-edit.js';
import {validPolicyUuid as uuid} from './product-return-policy.js';
const keys=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===k;
const fail=()=>{throw Error('Invalid payable preparation');};
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function payablePrepareCommand(v){
 if(!keys(v,'action,holdAttempt,selection')||v.action!=='prepare'||!uuid(v.holdAttempt)||!keys(v.selection,'id,revision')||!uuid(v.selection.id)||!isAddressRevision(v.selection.revision))fail();
 return {action:'prepare',holdAttempt:v.holdAttempt,selection:{id:v.selection.id,revision:v.selection.revision}};
}
export function payablePrepareReceipt(v,attempt,now=Date.now()){
 if(!keys(v,'apiVersion,contextRevision,expiresAtMs,holdAttempt,state')||v.apiVersion!==1||v.state!=='prepared'||!uuid(attempt)||v.holdAttempt!==attempt||!digest(v.contextRevision)||!Number.isSafeInteger(v.expiresAtMs)||v.expiresAtMs<=now)fail();
 return {apiVersion:1,state:'prepared',holdAttempt:attempt,contextRevision:v.contextRevision,expiresAtMs:v.expiresAtMs};
}
