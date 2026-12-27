// Shared browser/native status contract. No state permits a payment retry.
import {validPolicyUuid as uuid} from './product-return-policy.js';
export const checkoutAttemptStates=Object.freeze(['not_recorded','confirmation_pending','recovery_required','order_recorded','recovery_resolved']);
export function checkoutAttemptCommand(v){
 if(!v||Object.keys(v).length!==2||v.action!=='status'||!uuid(v.holdAttempt))throw Error('Invalid checkout status request');
 return {action:'status',holdAttempt:v.holdAttempt};
}
export function checkoutAttemptReceipt(v,holdAttempt){
 if(!v||Object.keys(v).length!==3||v.apiVersion!==1||v.holdAttempt!==holdAttempt||!uuid(holdAttempt)||!checkoutAttemptStates.includes(v.state))throw Error('Invalid checkout status receipt');
 return {apiVersion:1,holdAttempt,state:v.state};
}
