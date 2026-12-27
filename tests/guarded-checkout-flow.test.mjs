import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {createGuardedCheckoutFlow,guardedCheckoutFlowKey} from '../src/lib/commerce/guarded-checkout-flow.js';
import {createPayablePreparation,requestPreparedPayableContext} from '../src/lib/commerce/payable-prepare-client.js';
import {createPayablePolicyConsent,requestPayablePolicy} from '../src/lib/commerce/payable-policy-client.js';
import {createTestPayableCheckoutRouter} from '../src/lib/payments/payable-checkout-router.server.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),holdAttempt=id(2),origin='http://127.0.0.1:3010',manifestDigest='a'.repeat(64),checkoutDigest='b'.repeat(64),selection={id:id(3),revision:'2026-12-22T10:00:00.123456Z'};
const disclosureText='Synthetic exact terms.';
function fixture(){
 const expiresAtMs=Date.now()+30000,context={enabled:true,expectedUserId:owner,holdAttempt,holdExpiresAtMs:expiresAtMs+1000,selection,cartRevision:'cart-1',baseUrl:origin,testApiOrigin:origin};
 let view={state:'review_required',holdAttempt,marketCode:'IN',currencyCode:'INR',manifestDigest,checkoutDigest,expiresAtMs,acceptedAtMs:null,subtotalMinor:2000,deliveryMinor:400,taxMinor:100,totalMinor:2500,lines:[{listingId:id(4),variantId:id(5),title:'Synthetic product',sellerSku:'SKU',quantity:2,unitMinor:1000,lineMinor:2000,policyRevision:'RETURN-TEST',releaseId:id(6),locale:'en-IN',disclosureText,disclosureDigest:createHash('sha256').update(disclosureText).digest('hex')}]};
 let reads=0,writes=0;const charges={state:'payable_reviewed',holdState:'active',marketCode:'IN',currency:'INR',holdAttempt,buyerId:owner,checkoutDigest,expiresAtMs,subtotalMinor:2000,deliveryMinor:400,taxMinor:100,totalMinor:2500};
 const handler=createTestPayableCheckoutRouter({enabled:true,databaseMode:'disposable-test',environment:'test',supabaseUrl:TEST_SUPABASE_ORIGIN,apiOrigin:origin,authenticate:async()=>({state:'authenticated',user:{id:owner,is_anonymous:false}}),chargeAuthority:{review:async()=>{reads++;return charges;}},policyAcceptance:{review:async()=>view,accept:async()=>{writes++;view={...view,state:'already_accepted',acceptedAtMs:Date.now()};return {state:'accepted',manifestDigest:view.manifestDigest,acceptedAtMs:view.acceptedAtMs};}}});
 const fetchImpl=(url,init)=>{const headers=new Headers(init.headers);if(!headers.has('authorization'))headers.set('origin',origin);return handler(new Request(url,{...init,headers}));};
 return {context,view:()=>view,change:patch=>{view={...view,...patch};},fetchImpl,counts:()=>[reads,writes]};
}
function flowFixture(f,accessToken,getIdentity=async()=>({userId:owner,accessToken})){
 let state;const flow=createGuardedCheckoutFlow({context:f.context,getIdentity,render:v=>{state=v;},createPreparation:o=>createPayablePreparation({...o,prepare:(cmd,opts)=>requestPreparedPayableContext(cmd,{...opts,fetchImpl:f.fetchImpl})})});
 return {flow,last:()=>state,getIdentity};
}
function createConsent(f,ctx,getIdentity){
 let state;const c=createPayablePolicyConsent({...ctx,expectedManifestDigest:ctx.contextRevision,expectedExpiresAtMs:ctx.expiresAtMs,getIdentity,render:v=>{state=v;},read:(cmd,opts)=>requestPayablePolicy(cmd,{...opts,fetchImpl:f.fetchImpl})});return {c,last:()=>state};
}
test('web cookie/native bearer flow prepares exact context, explicit review then acceptance, no automatic write',async()=>{
 for(const token of [undefined,'a.b.c']){
  const f=fixture(),h=flowFixture(f,token);
  try{assert.equal(h.last().consentContext,null);assert.equal(h.last().statusContext.holdAttempt,holdAttempt);
   await Promise.all([h.flow.prepare(),h.flow.prepare()]);assert.equal(h.last().phase,'prepared');assert.deepEqual(f.counts(),[1,0]);
   const {c,last}=createConsent(f,h.last().consentContext,h.getIdentity);try{await c.accept();assert.deepEqual(f.counts(),[1,0]);await c.review();assert.equal(last().review.totalMinor,2500);await c.accept();assert.equal(last().phase,'already_accepted');assert.deepEqual(f.counts(),[1,1]);}finally{c.dispose();}
  }finally{h.flow.dispose();}
 }
});
test('changed manifest or expiry since preparation invalidates review and cannot accept',async()=>{
 for(const patch of [{manifestDigest:'c'.repeat(64)},{expiresAtMs:Date.now()+50000}]){
  const f=fixture(),h=flowFixture(f,'a.b.c');try{await h.flow.prepare();const c=createConsent(f,h.last().consentContext,h.getIdentity);f.change(patch);
   try{await c.c.review();assert.equal(c.last().phase,'review_changed');assert.equal(c.last().review,null);await c.c.accept();assert.equal(f.counts()[1],0);}finally{c.c.dispose();}
  }finally{h.flow.dispose();}
 }
});
test('missing/invalid scope fails closed, long cart revision does not leak into recovery context; expired hold cannot prepare',async()=>{
 const f=fixture();for(const patch of [{enabled:false},{baseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'},{selection:{...selection,revision:'bad'}},{cartRevision:''}])assert.equal(guardedCheckoutFlowKey({...f.context,...patch}),null);
 f.context.cartRevision='x'.repeat(256);f.context.holdExpiresAtMs=Date.now()-1;const h=flowFixture(f);
 try{assert.ok(h.last().statusContext.contextRevision.length<256);await h.flow.prepare();assert.equal(h.last().phase,'expired');assert.equal(h.last().consentContext,null);assert.deepEqual(f.counts(),[0,0]);}finally{h.flow.dispose();}
});
test('context clear or switched account suppresses late prep; no acceptance context survives',async()=>{
 const f=fixture();let resolve,ownerNow=owner;const getIdentity=async()=>({userId:ownerNow});const h=flowFixture({...f,fetchImpl:(_url,init)=>new Promise((r,reject)=>{resolve=r;init.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});})},undefined,getIdentity);
 try{const running=h.flow.prepare();await new Promise(r=>setTimeout(r,0));h.flow.clear();resolve(Response.json({apiVersion:1,state:'prepared',holdAttempt,contextRevision:manifestDigest,expiresAtMs:f.view().expiresAtMs}));await running;assert.equal(h.last().consentContext,null);
 ownerNow=id(9);await h.flow.prepare();assert.equal(h.last().phase,'signin');assert.equal(h.last().consentContext,null);}finally{h.flow.dispose();}
});
