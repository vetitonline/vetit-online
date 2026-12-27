import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPayablePolicyConsent,requestPayablePolicy} from '../src/lib/commerce/payable-policy-client.js';
import {createTestPayablePolicyHandler} from '../src/lib/payments/payable-policy-api.server.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),holdAttempt=id(2),origin='http://127.0.0.1:3010',manifestDigest='a'.repeat(64),checkoutDigest='b'.repeat(64);
const disclosureText='Synthetic only: product returns require a review.';
function fixture(){return {state:'review_required',holdAttempt,marketCode:'IN',currencyCode:'INR',manifestDigest,checkoutDigest,expiresAtMs:Date.now()+30000,acceptedAtMs:null,subtotalMinor:2000,deliveryMinor:400,taxMinor:100,totalMinor:2500,
 lines:[{listingId:id(3),variantId:id(4),title:'Synthetic SKU',sellerSku:'TEST-SKU',quantity:2,unitMinor:1000,lineMinor:2000,policyRevision:'RETURN-TEST',releaseId:id(5),locale:'en-IN',disclosureText,disclosureDigest:createHash('sha256').update(disclosureText).digest('hex')}]};}
const accepted=v=>({...v,state:'already_accepted',acceptedAtMs:Date.now()});
const command={action:'review',holdAttempt};
const opts={enabled:true,baseUrl:origin,testApiOrigin:origin,expectedUserId:owner};
const transport=(backend,calls)=>{
 const handler=createTestPayablePolicyHandler({enabled:true,databaseMode:'disposable-test',environment:'test',supabaseUrl:TEST_SUPABASE_ORIGIN,authenticate:async()=>({state:'authenticated',user:{id:owner,is_anonymous:false}}),backend});
 return async(url,init)=>{calls.push({url,init});const headers=new Headers(init.headers);if(!headers.has('authorization'))headers.set('origin',origin);return handler(new Request(url,{...init,headers}));};
};
function controller(read,getIdentity=async()=>({userId:owner}),overrides={}){let states=[];const c=createPayablePolicyConsent({...opts,holdAttempt,getIdentity,render:s=>states.push(s),read,...overrides});return {c,states,last:()=>states.at(-1)};}
test('cookie web and bearer native use exact Test origin with expected account, no redirects or token in body',async()=>{
 const v=fixture(),calls=[];const fetchImpl=transport({review:async()=>v,accept:async()=>assert.fail()},calls);
 for(const accessToken of [undefined,'a.b.c']){const x=await requestPayablePolicy(command,{...opts,accessToken,fetchImpl});assert.deepEqual(x,v);}
 assert.deepEqual(calls.map(x=>[x.url,x.init.credentials,x.init.redirect,x.init.cache,x.init.headers['x-vetit-expected-user'],x.init.headers.authorization,JSON.parse(x.init.body)]),[
 [origin+'/api/checkout/payable-policy','same-origin','error','no-store',owner,undefined,command],[origin+'/api/checkout/payable-policy','omit','error','no-store',owner,'Bearer a.b.c',command]]);
 for(const bad of [{enabled:false},{baseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'},{testApiOrigin:'https://other.example'},{expectedUserId:''},{accessToken:'x y'}])await assert.rejects(requestPayablePolicy(command,{...opts,...bad,fetchImpl}));
 assert.equal(calls.length,2);
});
test('explicit acceptance binds what was shown and durably verifies server readback, no repeat or payment action',async()=>{
 let v=fixture(),calls=[],writes=[];const fetchImpl=transport({review:async()=>v,accept:async x=>{writes.push(x);v=accepted(v);return {state:'accepted',manifestDigest,acceptedAtMs:v.acceptedAtMs};}},calls);
 const {c,last}=controller((cmd,o)=>requestPayablePolicy(cmd,{...o,fetchImpl}));
 try{await c.accept();assert.equal(calls.length,0);await c.review();assert.equal(last().canAccept,true);assert.equal(last().review.totalMinor,2500);assert.equal(last().review.lines[0].disclosureText,disclosureText);assert.throws(()=>{last().review.manifestDigest='c'.repeat(64);});await Promise.all([c.accept(),c.accept()]);assert.equal(last().phase,'already_accepted');assert.equal(last().canAccept,false);await c.accept();assert.equal(writes.length,1);assert.deepEqual(writes[0],{holdAttempt,buyerId:owner,accepted:true,checkoutDigest,manifestDigest});assert.equal(calls.length,2);}
 finally{c.dispose();}
});
test('changed terms and uncertain outcome require a new explicit read, never automatically repeat acceptance',async()=>{
 for(const [failure,expected] of [[Object.assign(Error(),{status:409,state:'review_changed'}),'review_changed'],[Error(),'uncertain']]){
  let count=0,reviewCount=0;const v=fixture();const {c,last}=controller(async cmd=>{if(cmd.action==='review'){reviewCount++;return v;}count++;throw failure;});
  try{await c.review();await c.accept();assert.equal(last().phase,expected);assert.equal(last().review,null);await c.accept();assert.equal(count,1);await c.review();assert.equal(reviewCount,2);assert.equal(last().canAccept,true);}finally{c.dispose();}
 }
});
test('corrupt acceptance readback, switched account and late response do not show consent',async()=>{
 const v=fixture();let user=owner,write=0;const {c,last}=controller(async cmd=>{if(cmd.action==='review')return v;write++;return {...accepted(v),totalMinor:2501,taxMinor:101};},async()=>({userId:user}));
 try{await c.review();await c.accept();assert.equal(last().phase,'uncertain');await c.review();user=id(9);await c.accept();assert.equal(last().phase,'signin');assert.equal(write,1);}finally{c.dispose();}
 let release;const pending=new Promise(r=>{release=r;});const late=controller(()=>pending);
 try{const running=late.c.review();await Promise.resolve();late.c.clear();release(v);await running;assert.equal(late.last().phase,'idle');assert.equal(late.last().review,null);}finally{late.c.dispose();}
});
test('disabled, expired and timeout states cannot authorize or replay',async()=>{
 let calls=0;const disabled=controller(async()=>{calls++;return fixture();},undefined,{enabled:false});await disabled.c.review();assert.equal(disabled.last().phase,'disabled');disabled.c.dispose();assert.equal(calls,0);
 const v={...fixture(),expiresAtMs:Date.now()+200};const expired=controller(async()=>v);try{await expired.c.review();await new Promise(r=>setTimeout(r,240));assert.equal(expired.last().phase,'expired');await expired.c.accept();assert.equal(expired.last().canAccept,false);}finally{expired.c.dispose();}
 const slow=controller(async()=>new Promise(()=>{}),undefined,{timeoutMs:5});try{await slow.c.review();assert.equal(slow.last().phase,'unavailable');}finally{slow.c.dispose();}
});
