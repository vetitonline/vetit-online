// Single explicit disposable-only composition. No hosted route, actual provider
// creation, payment, privileged Supabase key or automatic startup.
import {createTestPayableChargeAuthority} from '../commerce/payable-charge-authority.server.js';
import {createTestReturnPolicyAcceptance} from './return-policy-acceptance.server.js';
import {createLockedReturnPolicyRegistryReader} from './return-policy-registry-reader.server.js';
import {createTestCheckoutAttemptStatus} from './checkout-attempt-status.server.js';
import {createLockedCheckout,readCatalogue} from './disposable-checkout-readers.server.js';
import {createTestPayableCheckoutRouter} from './payable-checkout-router.server.js';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {parseBearerAccessToken} from '../supabase/auth-token.js';
import {validPolicyUuid as uuid} from '../commerce/product-return-policy.js';
const unavailable=()=>Response.json({apiVersion:1,state:'unavailable'},{status:503,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization, Cookie'}});
const loopback=value=>{try{const u=new URL(value);return value===u.origin&&['127.0.0.1','[::1]','localhost'].includes(u.hostname)&&['http:','https:'].includes(u.protocol);}catch{return false;}};
// Verifier is server-owned. It must obtain an identity using verified Auth
// getUser, never session decoding or the expected-user request header.
export function createTestCheckoutAuthenticator({supabaseUrl,verifyRequest}={}){
 if(supabaseUrl!==TEST_SUPABASE_ORIGIN||typeof verifyRequest!=='function')throw Error('Verified Test identity configuration required');
 return async request=>{
  const authorization=request.headers.get('authorization'),cookie=request.headers.get('cookie');
  // Do not fall back from malformed bearer to cookies or accept ambiguous
  // credentials. Native transport intentionally omits cookies.
  if(authorization!==null&&(!parseBearerAccessToken(authorization)||cookie!==null))return {state:'unauthenticated'};
  if(authorization===null&&(!cookie||cookie.length>16384))return {state:'unauthenticated'};
  let result;try{result=await verifyRequest(request);}catch{return {state:'unavailable'};}
  if(result?.state==='unavailable')return {state:'unavailable'};
  const user=result?.user;
  if(result?.state!=='authenticated'||!uuid(user?.id)||user.is_anonymous!==false||request.headers.get('x-vetit-expected-user')!==user.id)return {state:'unauthenticated'};
  return {state:'authenticated',user:{id:user.id,is_anonymous:false}};
 };
}
export function createTestPayableCheckoutHost({enabled=false,databaseMode,environment,supabaseUrl,apiOrigin,accountId,pool,secret,calculatorMode,calculate,verifyRequest}={}){
 if(enabled!==true)return Object.freeze({handle:async()=>unavailable()});
 if(databaseMode!=='disposable-test'||environment!=='test'||supabaseUrl!==TEST_SUPABASE_ORIGIN||!loopback(apiOrigin)||calculatorMode!=='synthetic-test'||
  typeof accountId!=='string'||!/^acc_[A-Za-z0-9]{1,96}$/.test(accountId)||typeof pool?.connect!=='function'||!Buffer.isBuffer(secret)||secret.length<32||typeof calculate!=='function')throw Error('Disposable loopback checkout host required');
 const cfg={enabled:true,databaseMode,environment,accountId,pool};
 const authenticate=createTestCheckoutAuthenticator({supabaseUrl,verifyRequest});
 const checkoutSecret=Buffer.from(secret);
 const readLockedCheckout=createLockedCheckout(checkoutSecret);
 const chargeAuthority=createTestPayableChargeAuthority({...cfg,secret:checkoutSecret,calculate});
 const policyAcceptance=createTestReturnPolicyAcceptance({...cfg,readLockedCheckout,readLockedPublishedPolicies:createLockedReturnPolicyRegistryReader({readLockedCatalogue:readCatalogue})});
 const attemptStatus=createTestCheckoutAttemptStatus(cfg);
 const handle=createTestPayableCheckoutRouter({...cfg,supabaseUrl,apiOrigin,authenticate,chargeAuthority,policyAcceptance,attemptStatus});
 return Object.freeze({handle});
}
