import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as hold from '../src/lib/commerce/checkout-hold.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {isSameOriginMutation} from '../src/lib/api/request-security.js';
import {readJsonBody} from '../src/lib/api/json-body.js';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
const source=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),attempt=id(2),listing=id(3),variant=id(4),foreign=id(5),origin='https://test.example.invalid';
const line={listingId:listing,variantId:variant,quantity:2,unitAmountMinor:500,stockAvailability:'available'};
const quote={state:'quote_only',checkoutEnabled:false,marketCode:'IN',currencyCode:'INR',subtotalMinor:1000,lines:[line]};
const reserve=hold.prepareHoldReview(quote,owner,attempt);
const status=hold.normalizeHoldCommand({action:'status',expectedActorId:owner});
const release=hold.normalizeHoldCommand({action:'release',attemptId:attempt,expectedActorId:owner,confirmed:true});
const receipt={state:'held',attemptId:attempt,expiresAt:'2026-12-24T15:00:00.123456Z',lines:[{listingId:listing,variantId:variant,quantity:2,unitAmountMinor:500}],subtotalMinor:1000};
const released={...receipt,state:'released'};
test('hold creation requires explicit positive price review, variant availability, exact subtotal and isolated Test flag',()=>{
 assert.equal(hold.allowTestCheckoutHold(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(hold.allowTestCheckoutHold(TEST_SUPABASE_ORIGIN,'false'),false);
 assert.equal(hold.allowTestCheckoutHold('https://aaqnglzqcfdytythqzju.supabase.co','true'),false);
 for(const bad of [{...quote,checkoutEnabled:true},{...quote,subtotalMinor:999},{...quote,lines:[{...line,variantId:null}]},{...quote,lines:[{...line,stockAvailability:'unverified'}]},{...quote,lines:[{...line,unitAmountMinor:0}]}])assert.throws(()=>hold.prepareHoldReview(bad,owner,attempt));
 assert.throws(()=>hold.normalizeHoldCommand({...reserve,confirmed:false}));
 assert.throws(()=>hold.normalizeHoldCommand({...release,confirmed:false}));
});
test('command consolidates compatible duplicate variants, rejects conflicting reviewed unit prices, invalid attempt and overflow',()=>{
 const a={...reserve.lines[0],quantity:1};
 assert.deepEqual(hold.normalizeHoldCommand({...reserve,lines:[a,a]}),reserve);
 for(const bad of [{...reserve,attemptId:null},{...reserve,expectedActorId:'anything'},{...reserve,lines:[a,{...a,expectedUnitAmountMinor:900}]},{...reserve,lines:[{...a,quantity:99,expectedUnitAmountMinor:Number.MAX_SAFE_INTEGER}]},{...status,lines:[a]}])assert.throws(()=>hold.normalizeHoldCommand(bad));
 assert.deepEqual(status,{action:'status',attemptId:null,expectedActorId:owner,lines:[]});
});
test('receipt is exact, privacy-projected and never treats absent or expired reservation as successful creation',()=>{
 assert.deepEqual(hold.normalizeHoldReceipt({...receipt,privateStockId:id(8),lines:[{...receipt.lines[0],warehouse:id(9)}]},reserve),receipt);
 for(const bad of [{...receipt,state:'expired'},{...receipt,state:'closed'},{...receipt,attemptId:foreign},{...receipt,subtotalMinor:999},{...receipt,lines:[{...receipt.lines[0],quantity:1}]},{...receipt,lines:[{...receipt.lines[0],variantId:foreign}]},{...receipt,lines:[receipt.lines[0],receipt.lines[0]]},{state:'none'}])assert.throws(()=>hold.normalizeHoldReceipt(bad,reserve));
 assert.deepEqual(hold.normalizeHoldReceipt({state:'none'},status),{state:'none'});
 assert.equal(hold.normalizeHoldReceipt({...receipt,state:'expired'},status).state,'expired');
 assert.deepEqual(hold.normalizeHoldReceipt(released,release),released);
 assert.throws(()=>hold.normalizeHoldReceipt(receipt,release));
});
test('server derives actor and sends only reviewed selection fields; conflicts have private generic output',async()=>{
 let calls=0;
 const run=(input=reserve,options={})=>hold.executeHoldCommand({input,actorId:owner,enabled:true,invoke:async args=>{calls++;assert.deepEqual(args,{p_action:'reserve',p_attempt:attempt,p_lines:[{listing_id:listing,variant_id:variant,quantity:2,expected_unit_minor:500}]});return{data:receipt,error:null};},...options});
 const r=await run({...reserve,buyerId:foreign,stockId:foreign,subtotalMinor:1});assert.equal(r.status,200);assert.deepEqual(r.body,{apiVersion:1,ownerId:owner,hold:receipt});
 assert.equal((await run(reserve,{enabled:false})).status,503);assert.equal((await run(reserve,{actorId:foreign})).status,401);assert.equal(calls,1);
 for(const [code,expected] of [['42501',403],['40001',409],['P0001',409],['55000',503]]){
  const bad=await run(reserve,{invoke:async()=>({error:{code,message:'private'},data:null})});assert.equal(bad.status,expected);assert.doesNotMatch(JSON.stringify(bad.body),/private/);
 }
});
test('shared account-bound transport supports reserve, recovery status and release without replay',async()=>{
 let calls=0;
 const read=(c,answer,accessToken)=>hold.requestCheckoutHold(c,{baseUrl:origin,accessToken,fetchImpl:async(url,opts)=>{calls++;assert.equal(url,origin+'/api/checkout/hold');assert.equal(opts.credentials,accessToken?'omit':'same-origin');assert.equal(opts.headers['x-vetit-expected-user'],owner);assert.equal(opts.cache,'no-store');assert.deepEqual(JSON.parse(opts.body),c);return Response.json({apiVersion:1,ownerId:owner,hold:answer});}});
 assert.deepEqual(await read(reserve,receipt,'signed-token'),receipt);
 assert.deepEqual(await read(status,receipt),receipt);assert.deepEqual(await read(release,released,'signed-token'),released);
 const failed=await assert.rejects(hold.requestCheckoutHold(reserve,{baseUrl:origin,fetchImpl:async()=>{calls++;return Response.json({}, {status:409});}}),{status:409});assert.equal(calls,4);
 await assert.rejects(hold.requestCheckoutHold(reserve,{baseUrl:'https://vetit.online',fetchImpl:()=>{throw Error('must not dispatch');}}));assert.equal(calls,4);
 await assert.rejects(hold.requestCheckoutHold(status,{baseUrl:origin,fetchImpl:async()=>Response.json({apiVersion:1,ownerId:foreign,hold:receipt})}),{status:503});
});
test('actual hold HTTP route validates flag, exact expected identity, origin and action before RPC',async()=>{
 const code=source('src/pages/api/checkout/hold.ts').replaceAll('import.meta.env','env');
 const output=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const env={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_CHECKOUT_HOLD:'true'},exports={};let calls=0,actor=owner,authenticated=true;
 const modules={'../../../lib/commerce/checkout-hold.js':hold,'../../../lib/api/json-body.js':{readJsonBody},'../../../lib/api/request-security.js':{isSameOriginMutation},'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>authenticated?{state:'authenticated',user:{id:actor},supabase:{}}:{state:'unauthenticated'}},'../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:async(_c,name,args)=>{calls++;assert.equal(name,'vetit_test_checkout_hold');return{data:args.p_action==='release'?released:receipt,error:null};}}};
 new Function('require','exports','env',output)(name=>modules[name],exports,env);
 const post=(body=reserve,headers={},path='/api/checkout/hold')=>exports.POST({request:new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','x-vetit-expected-user':owner,...headers},body:JSON.stringify(body)}),cookies:{}});
 assert.equal((await post()).status,200);assert.equal((await post(status)).status,200);assert.equal((await post(release)).status,200);assert.equal(calls,3);
 assert.equal((await post(reserve,{origin:'https://foreign.example.invalid'})).status,403);
 assert.equal((await post(reserve,{},'/api/checkout/hold?owner='+foreign)).status,400);
 assert.equal((await post({...reserve,expectedActorId:foreign})).status,401);
 actor=foreign;assert.equal((await post()).status,401);actor=owner;
 authenticated=false;assert.equal((await post()).status,401);authenticated=true;
 env.VETIT_TEST_CHECKOUT_HOLD='false';assert.equal((await post()).status,503);assert.equal(calls,3);
});
test('device boundary rejects unsigned, query-based or non-POST hold request',()=>{
 const req=(path,method='POST',headers={})=>nativeTestApiRejection(new Request(origin+path,{method,headers}));
 const bearer={authorization:'Bearer synthetic.header.signature'};
 assert.equal(req('/api/checkout/hold','POST',bearer),undefined);
 assert.equal(req('/api/checkout/hold').status,401);
 assert.equal(req('/api/checkout/hold','GET',bearer).status,404);
 assert.equal(req('/api/checkout/hold?attempt='+attempt,'POST',bearer).status,400);
});
test('private bridge SQL has disabled gate, recent expiry drain, one active buyer hold, exact price and no payment mutation',()=>{
 const sql=source('supabase/test-project/checkout-hold-bridge.proposal.sql');
 assert.match(sql,/enabled boolean not null default false/);assert.match(sql,/last_drained_at < clock_timestamp\(\)-interval '90 seconds'/);
 assert.match(sql,/vetit_stock\.release_expired_authoritative\(\)/);assert.match(sql,/expires_at<=clock_timestamp\(\)\) then null else clock_timestamp\(\)/);
 assert.match(sql,/to_regclass\('vetit_payments.checkout_bindings'\) is not null/);assert.match(sql,/pg_advisory_xact_lock\(hashtextextended\('vetit-unpaid-hold:'\|\|actor::text,0\)\)/);
 assert.match(sql,/x.buyer=actor and x.attempt<>p_attempt[\s\S]*x.released_at is null and x.consumed_order_id is null/);
 assert.match(sql,/s.unit_paise is distinct from r.expected_unit_minor/);assert.match(sql,/vetit_stock.reserve_authoritative\(p_attempt,actor,accepted\)/);
 assert.match(sql,/where attempt=p_attempt and buyer=actor for update[\s\S]*vetit_stock.release_authoritative\(p_attempt,actor\)/);
 assert.match(sql,/x.attempt=p_attempt and x.buyer=actor/);assert.doesNotMatch(sql,/insert into public\.orders|insert into vetit_payments|grant execute on function vetit_stock\.drain/);
 assert.match(sql,/revoke all on function public.vetit_test_checkout_hold\(text,uuid,jsonb\) from public,anon,authenticated/);
 assert.match(source('.env.example'),/VETIT_TEST_CHECKOUT_HOLD=false/);
});
