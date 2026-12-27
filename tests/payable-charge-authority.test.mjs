import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createTestPayableChargeAuthority} from '../src/lib/commerce/payable-charge-authority.server.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const buyer=id(1),attempt=id(2),addressId=id(3),sku=id(4),seller=id(5),revision='2026-12-22T10:00:00.123456Z';
const key={holdAttempt:attempt,buyerId:buyer,selection:{id:addressId,revision}};
function fixture(){let open=0,stored=null,calculations=0,writes=0,now=10000;const calls=[];
 const h={attempt,buyer,accepted_quote:{[sku]:{listing:id(6),variant:id(7),seller,qty:2,unitPaise:5000}},expires_at:new Date(60000),released_at:null,consumed_order_id:null};
 const a={id:addressId,profile_id:buyer,revision,country_code:'IN',recipient_name:'Synthetic Buyer',phone:'9876543210',address_line1:'Synthetic Test Street',city:'Chennai',state_region:'Tamil Nadu',postal_code:'600001'};
 const target={name:'vetit_payment_inbox_scratch',host:'127.0.0.1'};
 const pool={async connect(){let begun=false;return {async query(sql,args=[]){calls.push([sql,args]);const one=r=>({rows:r?[r]:[]});
  if(sql.includes('current_database()'))return one(target);
  if(sql.startsWith('begin')){begun=true;open++;return one(null);}
  if(sql==='commit'||sql==='rollback'){assert.equal(begun,true);begun=false;open--;return one(null);}
  if(sql.startsWith('set local'))return one(null);
  assert.equal(begun,true);
  if(sql.includes('from vetit_stock.authoritative_holds'))return one(args[0]===h.attempt&&args[1]===h.buyer?h:null);
  if(sql.includes('from public.addresses'))return one(args[0]===a.id&&args[1]===a.profile_id?a:null);
  if(sql.includes('clock_timestamp()'))return one({now_ms:String(now)});
  if(sql.includes('from vetit_stock.reviewed_checkouts'))return one(stored);
  if(sql.startsWith('insert into vetit_stock.reviewed_checkouts')){assert.equal(stored,null);writes++;stored={attempt:args[0],buyer:args[1],address_id:args[2],address_revision:args[3],charges:JSON.parse(args[4])};return one({attempt:args[0]});}
  assert.fail(sql);
 },release(){assert.equal(begun,false);}};}};
 const quote=r=>({state:'charges_reviewed',environment:'test',marketCode:'IN',currency:'INR',requestDigest:r.requestDigest,quoteId:'synthetic-1',policyVersion:'synthetic-v1',expiresAtMs:50000,delivery:[{sellerId:seller,serviceable:true,amountBasis:'all_in',amountMinor:400}],tax:[{inventoryId:sku,treatment:'additional',additionalTaxMinor:100}]});
 const calculate=async r=>{calculations++;assert.equal(open,0);assert.equal(r.buyerId,undefined);assert.equal(r.holdAttempt,undefined);assert.doesNotMatch(JSON.stringify(r),/Synthetic Buyer|9876543210|Synthetic Test Street/);return quote(r);};
 const cfg={enabled:true,environment:'test',databaseMode:'disposable-test',pool,secret:Buffer.alloc(32,7),calculate};
 return {h,a,target,cfg,calls,quote,calculate,stats:()=>({open,calculations,writes}),setNow:n=>{now=n;},stored:()=>stored};
}
test('locked read, sanitized server calculator outside transaction, exact immutable readback and repeat',async()=>{
 const f=fixture(),service=createTestPayableChargeAuthority(f.cfg);const review=await service.review(key);assert.equal(review.totalMinor,10500);assert.equal(review.deliveryMinor,400);assert.equal(review.taxMinor,100);assert.deepEqual(await service.review(key),review);assert.deepEqual(f.stats(),{open:0,calculations:1,writes:1});assert.equal(f.stored().buyer,buyer);assert.ok(f.calls.filter(([sql])=>sql.includes('authoritative_holds')).every(([sql])=>sql.endsWith('for update')));
});
test('disabled, wrong environment/database/host and spoofed owner or browser amount never reach calculator',async()=>{
 const f=fixture();for(const overrides of [{enabled:false},{environment:'live'},{databaseMode:'hosted'},{secret:Buffer.alloc(1)}])assert.throws(()=>createTestPayableChargeAuthority({...f.cfg,...overrides}));const service=createTestPayableChargeAuthority(f.cfg);for(const bad of [{...key,buyerId:id(9)},{...key,selection:{id:id(9),revision}},{...key,charges:{}},{...key,totalMinor:1},{...key,selection:{...key.selection,addressLine1:'forged'}}])await assert.rejects(service.review(bad));f.target.host='10.0.0.1';await assert.rejects(service.review(key));assert.deepEqual(f.stats(),{open:0,calculations:0,writes:0});
});
test('recheck hold, address and expiry after calculator completes, no stale charge write',async()=>{
 for(const mutate of [f=>{f.h.accepted_quote[sku].qty=3;},f=>{f.a.revision='2026-12-22T10:00:00.123457Z';},f=>{f.a.address_line1='Changed Test Street';},f=>{f.h.released_at=new Date(10001);},f=>f.setNow(50001)]){const f=fixture(),service=createTestPayableChargeAuthority({...f.cfg,calculate:async r=>{const c=await f.calculate(r);mutate(f);return c;}});await assert.rejects(service.review(key));assert.equal(f.stats().writes,0);}
});
test('unexpected provider fields, missing charge components and unserviceable destination fail closed',async()=>{
 for(const mutate of [c=>{c.private='not allowed';},c=>{c.delivery[0].recipient='private';},c=>{c.tax=[];},c=>{c.delivery[0].serviceable=false;},c=>{c.requestDigest='b'.repeat(64);},c=>{c.currency='GBP';}]){const f=fixture(),service=createTestPayableChargeAuthority({...f.cfg,calculate:async r=>{const c=await f.calculate(r);mutate(c);return c;}});await assert.rejects(service.review(key));assert.equal(f.stats().writes,0);}
});
test('immutable existing charge review never silently changes address or refreshes with new calculator',async()=>{const f=fixture(),service=createTestPayableChargeAuthority(f.cfg);await service.review(key);f.a.revision='2026-12-22T10:00:00.123457Z';await assert.rejects(service.review({...key,selection:{id:addressId,revision:f.a.revision}}));assert.equal(f.stats().calculations,1);assert.equal(f.stats().writes,1);});
test('SQL requires exact disposable target, active owned hold, immutable evidence, no browser grants',()=>{const sql=readFileSync(new URL('../docs/offline/payment-charge-authority.sql',import.meta.url),'utf8');for(const expected of [/current_database\(\) <> 'vetit_payment_inbox_scratch'/,/host\(inet_server_addr\(\)\) is distinct from '127.0.0.1'/,/enable row level security/,/before insert or update or delete/,/checkout_intents/,/return_policy_acceptances/,/profile_id=new.buyer/,/charges are immutable/])assert.match(sql,expected);assert.doesNotMatch(sql,/grant\s+(select|insert|update|delete|execute)/i);});

test('calculator timeout aborts outside transaction and late result cannot write',async()=>{const f=fixture();let release,signal;const service=createTestPayableChargeAuthority({...f.cfg,calculatorTimeoutMs:10,calculate:(r,o)=>{signal=o.signal;return new Promise(resolve=>{release=()=>resolve(f.quote(r));});}});await assert.rejects(service.review(key),/timed out/);assert.equal(signal.aborted,true);release();await Promise.resolve();assert.equal(f.stats().writes,0);assert.equal(f.stats().open,0);});
