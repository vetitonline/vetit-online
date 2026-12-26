import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {repeatTarget,repeatHref,readRepeatTarget,repeatOption,repeatOptionMessage,repeatCopy} from '../src/lib/buyer/order-repeat.js';
const listingId='10000000-0000-4000-8000-000000000001',variantId='10000000-0000-4000-8000-000000000002',other='10000000-0000-4000-8000-000000000003';
const order={market_code:'IN',currency_code:'INR',order_status:'fulfilled',id:other};
const line={listing_id:listingId,product_variant_id:variantId,currency_code:'INR',title_snapshot:'Old title',quantity:20,unit_price_minor:123,order_id:other};
const product={id:listingId,priceIsFrom:false,currencyCode:'INR',priceMinor:700,variants:[{id:variantId,label:'Current 5 kg',active:true,priceMinor:800,currencyCode:'INR'}]};
test('repeat purchase projects only current catalogue identity, not order/payment/history details',()=>{
 const t=repeatTarget(order,line);assert.deepEqual(t,{listingId,variantId});
 const href=repeatHref(t);assert.equal(href,'/products/'+listingId+'?buyAgain='+variantId);
 const url=new URL(href,'https://example.invalid');assert.deepEqual(readRepeatTarget(listingId,url.searchParams),t);
 for(const x of [other,'123','20','Old title'])assert.ok(!href.includes(x)||x==='20'&&listingId.includes(x));
 assert.deepEqual(repeatTarget(order,{...line,product_variant_id:null}),{listingId,variantId:null});
 assert.equal(repeatHref({listingId,variantId:null}),'/products/'+listingId+'?buyAgain=standard');
});
test('repeat actions are absent for pending, cancelled/refunded or foreign market and invalid identifiers',()=>{
 for(const order_status of ['pending','cancelled','refunded','unknown'])assert.equal(repeatTarget({...order,order_status},line),null);
 for(const patch of [{market_code:'GB'},{currency_code:'USD'}])assert.equal(repeatTarget({...order,...patch},line),null);
 for(const patch of [{currency_code:'GBP'},{listing_id:'../../checkout'},{product_variant_id:'https://example.invalid'},{product_variant_id:undefined}])assert.equal(repeatTarget(order,{...line,...patch}),null);
 for(const q of ['','buyAgain=','buyAgain=../../checkout','buyAgain=standard&buyAgain='+variantId])assert.equal(readRepeatTarget(listingId,new URLSearchParams(q)),null);
 assert.equal(readRepeatTarget('bad',new URLSearchParams('buyAgain=standard')),null);
});
test('previous option is matched only against today’s active priced catalogue; no old price, quantity or silent substitute',()=>{
 const t=repeatTarget(order,line);
 assert.deepEqual(repeatOption(product,t),{state:'option',label:'Current 5 kg'});
 assert.deepEqual(repeatOption(product,{listingId,variantId:null}),{state:'standard'});
 for(const variant of [{...product.variants[0],active:false},{...product.variants[0],priceMinor:0},{...product.variants[0],currencyCode:'GBP'},{...product.variants[0],id:other}])assert.deepEqual(repeatOption({...product,variants:[variant]},t),{state:'unavailable'});
 assert.deepEqual(repeatOption({...product,variants:[]},t),{state:'unavailable'});
 assert.deepEqual(repeatOption({...product,priceIsFrom:true},{listingId,variantId:null}),{state:'unavailable'});
 assert.equal(repeatOption({...product,id:other},t),null);
 assert.equal(repeatOption(null,t),null);
 assert.match(repeatOptionMessage({state:'option',label:'Current 5 kg'},'en'),/Current 5 kg/);
 assert.equal(repeatCopy('ta'),repeatCopy('en'));assert.notEqual(repeatCopy('hi').action,repeatCopy('en').action);
});
test('web and native navigate to a fresh public listing; no automatic cart operation',()=>{
 const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const web=read('src/pages/orders.astro'),product=read('src/pages/products/[id].astro'),account=read('mobile/src/NativeAccount.tsx'),app=read('mobile/App.tsx');
 assert.match(web,/again\.href=repeatHref\(target\)/);assert.match(web,/again\.rel='noreferrer'/);
 assert.match(product,/readRepeatTarget\(productId,Astro.url.searchParams\)/);assert.match(product,/candidate\?\.id\.toLowerCase\(\)!==repeat\.listingId/);assert.match(product,/repeatOption\(product,repeat\)/);
 assert.match(account,/onBuyAgain=\{onBuyAgain\}/);
 const handler=app.match(/onBuyAgain=\{target=>\{([^}]+)\{key:target\.listingId,loading:true,data:null,error:null\}\);\}\}/)?.[0];
 assert.ok(handler);assert.match(handler,/setRawDetailKey\(target.listingId\)/);assert.match(handler,/setTab\('shop'\)/);assert.doesNotMatch(handler,/addToCart|setCart|checkout|payment/i);
 assert.match(app,/detail\.key===detailKey\?detail\.data/);assert.match(app,/repeatOption\(product,buyAgain\?\?null\)/);
});
