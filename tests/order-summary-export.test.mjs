import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOrderSummaryExport,authorizeOrderSummaryExport,downloadOrderSummary} from '../src/lib/buyer/order-summary-export.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const order={id:id(1),market_code:'IN',order_status:'refunded',currency_code:'INR',subtotal_minor:25050,delivery_minor:125,tax_minor:77,total_minor:25252,created_at:'2026-12-27T10:00:00Z'};
const item={id:id(2),listing_id:id(3),business_id:id(4),product_variant_id:null,title_snapshot:'Pet bedding',quantity:2,unit_price_minor:12525,currency_code:'INR'};
const detail={apiVersion:1,state:'available',order,items:[item],truncated:false,fulfilments:[{tracking_reference:'PRIVATE_TRACKING'}],payment:{state:'recorded',status:'captured',providerReference:'PRIVATE_PAYMENT'},address:'PRIVATE_ADDRESS'};
test('recorded summary has exact original INR amounts, explicit qualification and no private payment or address data',()=>{
 const result=buildOrderSummaryExport(detail);assert.equal(result.filename,'vetit-order-summary-'+id(1)+'.txt');
 assert.match(result.text,/Not a tax invoice, payment receipt, or proof of payment/);
 assert.match(result.text,/Pet bedding — 2 × INR 125\.25 = INR 250\.50/);assert.match(result.text,/Order total: INR 252\.52/);
 assert.match(result.text,/Refunded/);
 assert.doesNotMatch(result.text,/PRIVATE_|Captured|amount paid/i);
 assert.ok(Object.isFrozen(result));assert.match(buildOrderSummaryExport(detail,'hi').text,/भुगतान का प्रमाण नहीं/);
});
test('incomplete, inconsistent, duplicate, unsupported market or control-character order summary fails closed',()=>{
 for(const invalid of [{...detail,truncated:true},{...detail,items:[]},{...detail,items:[item,item]},{...detail,items:[{...item,unit_price_minor:12524}]},{...detail,items:[{...item,title_snapshot:'Item\nTotal: 0'}]},{...detail,order:{...order,total_minor:0}},{...detail,order:{...order,market_code:'GB'}},{...detail,items:[{...item,currency_code:'GBP'}]}])assert.equal(buildOrderSummaryExport(invalid),null);
});
test('explicit summary export rechecks identity and current detail, refusing stale account, timeout and failed handoff',async()=>{
 const summary=buildOrderSummaryExport(detail);let actions=0,current=true,actor=id(1);
 const options={summary,actorId:id(1),getIdentity:async()=>({userId:actor}),isCurrent:()=>current,emit:()=>actions++};
 assert.equal(await authorizeOrderSummaryExport(options),true);assert.equal(actions,1);
 actor=id(2);assert.equal(await authorizeOrderSummaryExport(options),false);actor=id(1);
 assert.equal(await authorizeOrderSummaryExport({...options,getIdentity:async()=>{current=false;return {userId:actor};}}),false);current=true;
 assert.equal(await authorizeOrderSummaryExport({...options,getIdentity:()=>new Promise(()=>{}),timeoutMs:1}),false);
 assert.equal(await authorizeOrderSummaryExport({...options,emit:()=>{throw Error();}}),false);assert.equal(actions,1);
});
test('local browser download uses text blob and revokes temporary URL',async()=>{
 const summary=buildOrderSummaryExport(detail);let blob,removed=false,clicked=false,revoked=false,scheduled;
 const link={click(){clicked=true;},remove(){removed=true;}};
 downloadOrderSummary(summary,{document:{createElement:()=>link,body:{append(){}}},urlApi:{createObjectURL:value=>{blob=value;return 'blob:local';},revokeObjectURL:value=>{assert.equal(value,'blob:local');revoked=true;}},schedule:callback=>{scheduled=callback;}});
 assert.equal(await blob.text(),summary.text);assert.equal(link.download,summary.filename);assert.equal(link.href,'blob:local');assert.equal(clicked,true);assert.equal(removed,true);scheduled();assert.equal(revoked,true);
});
