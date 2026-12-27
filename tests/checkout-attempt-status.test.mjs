import test from 'node:test';
import assert from 'node:assert/strict';
import {createTestCheckoutAttemptStatus} from '../src/lib/payments/checkout-attempt-status.server.js';
import {createTestPayableCheckoutRouter} from '../src/lib/payments/payable-checkout-router.server.js';
import {readCheckoutAttemptStatus} from '../src/lib/commerce/checkout-attempt-status-client.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const holdAttempt='a0000000-0000-4000-8000-000000000001',buyerId='b0000000-0000-4000-8000-000000000001',other='b0000000-0000-4000-8000-000000000002',key={holdAttempt,buyerId};
const cfg={enabled:true,databaseMode:'disposable-test',environment:'test',accountId:'acc_Test'};
const origin='http://127.0.0.1',view=state=>({apiVersion:1,holdAttempt,state});
function fixture({target={name:'vetit_payment_inbox_scratch',host:'127.0.0.1'},rows=[{state:'confirmation_pending'}],badCommit=false}={}){
 const queries=[],releases=[];
 const pool={connect:async()=>({query:async(sql,params)=>{queries.push(sql);
  if(sql.startsWith('select current_database'))return {rows:[target]};
  if(sql.startsWith('select case')){assert.deepEqual(params,[holdAttempt,buyerId,cfg.accountId]);assert.match(sql,/where h.attempt=\$1 and h.buyer=\$2/);return {rows};}
  if(sql==='commit'&&badCommit)throw Error('unknown');return {rows:[]};
 },release:x=>releases.push(x)})};
 return {adapter:createTestCheckoutAttemptStatus({...cfg,pool}),queries,releases};
}
test('read-only single owner snapshot; no private provider fields returned',async()=>{
 for(const state of ['not_recorded','confirmation_pending','recovery_required','order_recorded','recovery_resolved']){
  const f=fixture({rows:[{state,provider_order_id:'private'}]});
  assert.deepEqual(await f.adapter.read(key),view(state));assert.ok(f.queries.includes('begin read only'));assert.equal(f.queries.filter(x=>x.startsWith('select case')).length,1);assert.deepEqual(f.releases,[false]);
 }
});
test('disabled, remote, absent, malformed, and uncertain projection fails closed',async()=>{
 assert.equal((await createTestCheckoutAttemptStatus().read(key)).state,'unavailable');
 assert.throws(()=>createTestCheckoutAttemptStatus({...cfg,environment:'live'}));
 for(const options of [{target:{name:'vetit_payment_inbox_scratch',host:'10.0.0.2'}},{rows:[{state:'pay_again'}]},{rows:[{},{}]},{badCommit:true}]){
  const f=fixture(options);assert.equal((await f.adapter.read(key)).state,'unavailable');assert.deepEqual(f.releases,[true]);
 }
 const f=fixture({rows:[]});assert.equal((await f.adapter.read(key)).state,'not_found');
});
function route({identity=buyerId,read,anonymous=false}={}){
 return createTestPayableCheckoutRouter({...cfg,supabaseUrl:TEST_SUPABASE_ORIGIN,apiOrigin:origin,chargeAuthority:{review:async()=>{throw Error();}},policyAcceptance:{review:async()=>{throw Error();},accept:async()=>{throw Error();}},attemptStatus:{read:read??(async k=>{assert.deepEqual(k,key);return view('recovery_required');})},authenticate:async()=>({state:'authenticated',user:{id:identity,is_anonymous:anonymous}})});
}
const req=(headers={},body={action:'status',holdAttempt})=>new Request(origin+'/api/checkout/attempt-status',{method:'POST',headers:{origin,'content-type':'application/json','x-vetit-expected-user':buyerId,...headers},body:JSON.stringify(body)});
test('route derives owner from verified session, rejects wrong origin/account/extra fields',async()=>{
 let reads=0;const handler=route({read:async k=>{reads++;assert.deepEqual(k,key);return view('recovery_required');}});
 assert.equal((await handler(req({origin:'https://elsewhere.invalid'}))).status,403);
 assert.equal((await handler(req({'x-vetit-expected-user':other}))).status,401);
 assert.equal((await handler(req({}, {action:'status',holdAttempt,buyerId:other}))).status,400);
 assert.equal((await route({anonymous:true})(req())).status,401);
 assert.equal(reads,0);
 const res=await handler(req());assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'private, no-store');assert.deepEqual(await res.json(),view('recovery_required'));assert.equal(reads,1);
 assert.equal((await route({read:async()=>({state:'not_found'})})(req())).status,404);
 assert.equal((await route({read:async()=>({...view('recovery_required'),providerId:'private'})})(req())).status,503);
});
const opts={enabled:true,baseUrl:origin,testApiOrigin:origin,expectedUserId:buyerId,getIdentity:async()=>({userId:buyerId,accessToken:'a.b.c'})};
test('shared native and browser transport reads once; validates identity before and after',async()=>{
 for(const token of ['a.b.c',undefined]){
  let calls=0,identities=0;const result=await readCheckoutAttemptStatus(holdAttempt,{...opts,getIdentity:async()=>{identities++;return {userId:buyerId,accessToken:token};},fetchImpl:(url,init)=>{calls++;assert.equal(init.credentials,token?'omit':'same-origin');return route()(new Request(url,{...init,headers:{...init.headers,origin}}));}});
  assert.deepEqual(result,view('recovery_required'));assert.equal(calls,1);assert.equal(identities,2);
 }
 let identities=0;await assert.rejects(readCheckoutAttemptStatus(holdAttempt,{...opts,getIdentity:async()=>({userId:++identities===1?buyerId:other}),fetchImpl:async()=>Response.json(view('order_recorded'))}));
});
test('no retry or stale publication after malformed, abort or timeout',async()=>{
 let calls=0;await assert.rejects(readCheckoutAttemptStatus(holdAttempt,{...opts,fetchImpl:async()=>{calls++;return Response.json({...view('order_recorded'),holdAttempt:other});}}));assert.equal(calls,1);
 const c=new AbortController();c.abort();await assert.rejects(readCheckoutAttemptStatus(holdAttempt,{...opts,signal:c.signal,fetchImpl:async()=>{calls++;}}));assert.equal(calls,1);
 await assert.rejects(readCheckoutAttemptStatus(holdAttempt,{...opts,timeoutMs:5,fetchImpl:async()=>{calls++;return new Promise(()=>{});}}));assert.equal(calls,2);
});
