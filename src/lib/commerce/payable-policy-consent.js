// Shared web/native data contract for the future payable Test consent screen.
// A subtotal quote or a policy preview alone cannot authorize acceptance.
import {validPolicyUuid as uuid} from './product-return-policy.js';
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const positive=v=>integer(v)&&v>0;
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const keys=(v,expected)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===expected;
const fail=()=>{throw Error('Invalid payable policy review');};
export function payablePolicyCommand(v){
 if(!uuid(v?.holdAttempt))fail();
 if(v.action==='review'&&keys(v,'action,holdAttempt'))return {action:'review',holdAttempt:v.holdAttempt};
 if(v.action==='accept'&&keys(v,'accepted,action,checkoutDigest,holdAttempt,manifestDigest')&&v.accepted===true&&digest(v.checkoutDigest)&&digest(v.manifestDigest))
  return {action:'accept',holdAttempt:v.holdAttempt,accepted:true,checkoutDigest:v.checkoutDigest,manifestDigest:v.manifestDigest};
 fail();
}
export function payablePolicyReview(v,attempt,nowMs=Date.now()){
 if(!v||!['review_required','already_accepted'].includes(v.state)||v.holdAttempt!==attempt||!uuid(attempt)||v.marketCode!=='IN'||v.currencyCode!=='INR'||
  !digest(v.manifestDigest)||!digest(v.checkoutDigest)||!positive(v.expiresAtMs)||v.expiresAtMs<=nowMs||
  !positive(v.subtotalMinor)||!integer(v.deliveryMinor)||!integer(v.taxMinor)||!positive(v.totalMinor)||v.totalMinor!==v.subtotalMinor+v.deliveryMinor+v.taxMinor||
  (v.state==='review_required'?v.acceptedAtMs!==null:!integer(v.acceptedAtMs)||v.acceptedAtMs>nowMs||v.acceptedAtMs>=v.expiresAtMs)||
  !Array.isArray(v.lines)||v.lines.length<1||v.lines.length>50)fail();
 const lines=v.lines.map(l=>{
  if(![l?.listingId,l?.variantId,l?.releaseId].every(uuid)||!text(l.title,512)||!text(l.sellerSku,256)||!positive(l.quantity)||l.quantity>99||
   !positive(l.unitMinor)||!positive(l.lineMinor)||l.lineMinor!==l.quantity*l.unitMinor||!/^RETURN-[A-Z0-9._-]+$/.test(l.policyRevision??'')||
   l.policyRevision.length>64||l.locale!=='en-IN'||!text(l.disclosureText,8192)||!digest(l.disclosureDigest))fail();
  return {listingId:l.listingId,variantId:l.variantId,title:l.title,sellerSku:l.sellerSku,quantity:l.quantity,unitMinor:l.unitMinor,lineMinor:l.lineMinor,
   policyRevision:l.policyRevision,releaseId:l.releaseId,locale:l.locale,disclosureText:l.disclosureText,disclosureDigest:l.disclosureDigest};
 });
 if(new Set(lines.map(l=>l.variantId)).size!==lines.length||lines.reduce((n,l)=>n+l.lineMinor,0)!==v.subtotalMinor)fail();
 return {state:v.state,holdAttempt:attempt,marketCode:'IN',currencyCode:'INR',manifestDigest:v.manifestDigest,checkoutDigest:v.checkoutDigest,
  expiresAtMs:v.expiresAtMs,acceptedAtMs:v.acceptedAtMs,subtotalMinor:v.subtotalMinor,deliveryMinor:v.deliveryMinor,taxMinor:v.taxMinor,totalMinor:v.totalMinor,lines};
}
