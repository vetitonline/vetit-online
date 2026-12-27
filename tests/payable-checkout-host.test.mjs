import test from 'node:test';import assert from 'node:assert/strict';
import {createTestCheckoutAuthenticator,createTestPayableCheckoutHost} from '../src/lib/payments/payable-checkout-host.server.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const origin='http://127.0.0.1:3010',owner='10000000-0000-4000-8000-000000000001',hold='10000000-0000-4000-8000-000000000002',other='10000000-0000-4000-8000-000000000003';
const req=(headers={},body={action:'status',holdAttempt:hold},path='/api/checkout/attempt-status')=>new Request(origin+path,{method:'POST',headers:{'content-type':'application/json','x-vetit-expected-user':owner,...headers},body:JSON.stringify(body)});
const verified={state:'authenticated',user:{id:owner,is_anonymous:false,email:'must-not-leak@example.invalid',user_metadata:{role:'admin'}},supabase:{private:'client'}};
test('verified auth adapter rejects ambiguous, malformed, missing and anonymous credentials; does not leak user metadata',async()=>{
 let calls=0;const verify=createTestCheckoutAuthenticator({supabaseUrl:TEST_SUPABASE_ORIGIN,verifyRequest:async()=>{calls++;return verified;}});
 for(const headers of [{},{authorization:'Bearer bad',cookie:'session=valid'},{authorization:'Bearer a.b.c',cookie:'session=valid'},{cookie:'x'.repeat(16385)}]){
  assert.equal((await verify(req(headers))).state,'unauthenticated');
 }
 assert.equal(calls,0);
 for(const headers of [{authorization:'Bearer a.b.c'},{cookie:'session=valid',origin}]){
  assert.deepEqual(await verify(req(headers)),{state:'authenticated',user:{id:owner,is_anonymous:false}});
 }
 assert.equal((await verify(req({authorization:'Bearer a.b.c','x-vetit-expected-user':other}))).state,'unauthenticated');
 for(const user of [{id:owner,is_anonymous:true},{id:owner},{id:other,is_anonymous:false}]){
  assert.equal((await createTestCheckoutAuthenticator({supabaseUrl:TEST_SUPABASE_ORIGIN,verifyRequest:async()=>({state:'authenticated',user})})(req({authorization:'Bearer a.b.c'}))).state,'unauthenticated');
 }
 assert.throws(()=>createTestCheckoutAuthenticator({supabaseUrl:'https://other.invalid',verifyRequest:async()=>verified}));
 assert.equal((await createTestCheckoutAuthenticator({supabaseUrl:TEST_SUPABASE_ORIGIN,verifyRequest:async()=>{throw Error('private provider info');}})(req({authorization:'Bearer a.b.c'}))).state,'unavailable');
});
function hostFixture({target={name:'vetit_payment_inbox_scratch',host:'127.0.0.1'},identity=verified}={}){
 let calls=0,connections=0,queries=[],releases=[];
 const pool={connect:async()=>{connections++;return {query:async(sql,params)=>{queries.push(sql);if(sql.startsWith('select current_database'))return {rows:[target]};if(sql.startsWith('select case')){assert.deepEqual(params,[hold,owner,'acc_Synthetic']);return {rows:[{state:'recovery_required'}]};}return {rows:[]};},release:v=>releases.push(v)};}};
 const config={enabled:true,databaseMode:'disposable-test',environment:'test',supabaseUrl:TEST_SUPABASE_ORIGIN,apiOrigin:origin,accountId:'acc_Synthetic',pool,secret:Buffer.alloc(32,7),calculatorMode:'synthetic-test',calculate:async()=>{throw Error('no charge on status');},verifyRequest:async()=>{calls++;return identity;}};
 return {config,host:createTestPayableCheckoutHost(config),queries,releases,counts:()=>[calls,connections]};
}
test('host off by default; live, hosted, unapproved calculator and short secret rejected without DB or Auth',async()=>{
 const f=hostFixture();assert.equal((await createTestPayableCheckoutHost().handle(req())).status,503);
 for(const patch of [{apiOrigin:'https://vetit.online'},{supabaseUrl:'https://other.invalid'},{databaseMode:'hosted'},{environment:'live'},{calculatorMode:'live'},{secret:Buffer.alloc(8)}])assert.throws(()=>createTestPayableCheckoutHost({...f.config,...patch}));
 assert.deepEqual(f.counts(),[0,0]);
});
test('same host verified cookie and native bearer reach real owner-scoped read-only status adapter',async()=>{
 const f=hostFixture();
 for(const headers of [{cookie:'session=valid',origin},{authorization:'Bearer a.b.c'}]){
  const r=await f.host.handle(req(headers));assert.equal(r.status,200);assert.deepEqual(await r.json(),{apiVersion:1,holdAttempt:hold,state:'recovery_required'});
 }
 assert.deepEqual(f.counts(),[2,2]);assert.equal(f.queries.filter(q=>q==='begin read only').length,2);assert.deepEqual(f.releases,[false,false]);
});
test('unknown route, forbidden cookie, wrong user, extra command, and remote database fail closed',async()=>{
 const f=hostFixture();
 assert.equal((await f.host.handle(req({authorization:'Bearer a.b.c'},undefined,'/api/checkout/pay'))).status,404);
 assert.equal((await f.host.handle(req({cookie:'session=valid',origin:'https://other.invalid'}))).status,403);
 assert.equal((await f.host.handle(req({authorization:'Bearer a.b.c','x-vetit-expected-user':other}))).status,401);
 assert.equal((await f.host.handle(req({authorization:'Bearer a.b.c'},{action:'status',holdAttempt:hold,buyerId:other}))).status,400);
 assert.deepEqual(f.counts(),[2,0]);
 const remote=hostFixture({target:{name:'vetit_payment_inbox_scratch',host:'10.0.0.1'}});
 assert.equal((await remote.host.handle(req({authorization:'Bearer a.b.c'}))).status,503);
 assert.deepEqual(remote.queries.length,1);
});
