import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createTestPayablePolicyHandler} from '../src/lib/payments/payable-policy-api.server.js';
import {payablePolicyCommand,payablePolicyReview} from '../src/lib/commerce/payable-policy-consent.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const buyerId=id(1),holdAttempt=id(2),manifestDigest='a'.repeat(64),checkoutDigest='b'.repeat(64);
const disclosureText='Synthetic only: review terms and contact support for product issues.';
const makeView=()=>({state:'review_required',holdAttempt,marketCode:'IN',currencyCode:'INR',manifestDigest,checkoutDigest,
 expiresAtMs:Date.now()+60000,acceptedAtMs:null,subtotalMinor:2000,deliveryMinor:400,taxMinor:100,totalMinor:2500,buyerId,
 lines:[{listingId:id(3),variantId:id(4),title:'Synthetic product',sellerSku:'TEST-SKU',quantity:2,unitMinor:1000,lineMinor:2000,
 policyRevision:'RETURN-TEST',releaseId:id(5),locale:'en-IN',disclosureText,disclosureDigest:createHash('sha256').update(disclosureText).digest('hex'),sellerId:id(6),autoLimitMinor:2000}]});
const cfg={enabled:true,databaseMode:'disposable-test',environment:'test',supabaseUrl:TEST_SUPABASE_ORIGIN,
 authenticate:async()=>({state:'authenticated',user:{id:buyerId,is_anonymous:false}})};
const review={action:'review',holdAttempt};
const accept={action:'accept',holdAttempt,accepted:true,manifestDigest,checkoutDigest};
const request=(body=review,headers={},url='http://localhost/api/checkout/payable-policy')=>new Request(url,{method:'POST',
 headers:{origin:'http://localhost','content-type':'application/json','x-vetit-expected-user':buyerId,...headers},body:JSON.stringify(body)});
function fixture(overrides={}){
 let view=makeView(),calls=[];
 const backend={review:async x=>{calls.push(['review',x]);return view;},accept:async x=>{
  calls.push(['accept',x]);view={...view,state:'already_accepted',acceptedAtMs:Date.now()};
  return {state:'accepted',manifestDigest,acceptedAtMs:view.acceptedAtMs};
 }};
 return {handler:createTestPayablePolicyHandler({...cfg,backend,...overrides}),calls};
}
test('review shows exact payable amount and disclosures without staff, buyer or seller internals; acceptance is an explicit action',async()=>{
 const {handler,calls}=fixture();
 const response=await handler(request());assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
 const body=await response.json();assert.equal(body.totalMinor,2500);assert.equal(body.lines[0].disclosureText,disclosureText);
 assert.equal(body.buyerId,undefined);assert.equal(body.lines[0].sellerId,undefined);assert.equal(body.lines[0].autoLimitMinor,undefined);
 assert.deepEqual(calls,[['review',{holdAttempt,buyerId}]]);
 const res=await handler(request(accept));assert.equal(res.status,200);assert.equal((await res.json()).state,'already_accepted');
 assert.deepEqual(calls.slice(1),[['accept',{holdAttempt,buyerId,accepted:true,manifestDigest,checkoutDigest}],['review',{holdAttempt,buyerId}]]);
});
test('reject disabled, live, missing authentication, account switch, cross-origin, extra commands, and passive consent',async()=>{
 for(const overrides of [{enabled:false},{environment:'live'},{supabaseUrl:'https://vetit.online'}]){
  const {handler,calls}=fixture(overrides);assert.equal((await handler(request())).status,503);assert.equal(calls.length,0);
 }
 const anon=fixture({authenticate:async()=>({state:'authenticated',user:{id:buyerId,is_anonymous:true}})});
 assert.equal((await anon.handler(request())).status,401);assert.equal(anon.calls.length,0);
 const {handler,calls}=fixture();
 for(const [r,status] of [[request(review,{'x-vetit-expected-user':id(9)}),401],[request(review,{origin:'https://other.example'}),403],
  [request(accept,{'sec-fetch-site':'cross-site',authorization:'Bearer a.b.c'}),403],[request({...accept,buyerId}),400],
  [request({...accept,accepted:false}),400],[request({...review,accepted:true}),400],[request(review,{},'http://localhost/api/checkout/payable-policy?x=1'),400],
  [request(review,{'content-type':'text/plain'}),415],[request({...accept,manifestDigest:'not-a-digest'}),400]]){
  assert.equal((await handler(r)).status,status);
 }
 assert.equal(calls.length,0);
 const native=await handler(request(review,{origin:'',authorization:'Bearer a.b.c'}));assert.equal(native.status,200);
});
test('current review, changed terms, uncertain write, expired and corrupt read all fail closed',async()=>{
 for(const bad of [{...makeView(),totalMinor:2001},{...makeView(),expiresAtMs:1},{...makeView(),lines:[{...makeView().lines[0],disclosureText:'changed'}]},
  {...makeView(),lines:[{...makeView().lines[0],releaseId:null}]}]){
  const {handler}=fixture({backend:{review:async()=>bad,accept:async()=>assert.fail()}});
  assert.equal((await handler(request())).status,503);
 }
 for(const state of ['review_changed','new_checkout_required']){
  const {handler}=fixture({backend:{review:async()=>makeView(),accept:async()=>({state})}});
  assert.equal((await handler(request(accept))).status,409);
 }
 const {handler}=fixture({backend:{review:async()=>makeView(),accept:async()=>({state:'accepted',manifestDigest,acceptedAtMs:1})}});
 assert.equal((await handler(request(accept))).status,503); // never claim acceptance without durable re-read
 assert.throws(()=>payablePolicyReview({...makeView(),subtotalMinor:1000},holdAttempt));
 assert.throws(()=>payablePolicyCommand({...accept,action:'pay'}));
});
