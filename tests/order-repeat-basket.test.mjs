import test from 'node:test';import assert from 'node:assert/strict';
import {wholeOrderLines,repeatBasketLabels,validateWholeOrderQuote,mergeBrowserRepeatBasket,mergeNativeRepeatBasket,addBrowserRepeatBasket,createRepeatBasketReview} from '../src/lib/buyer/order-repeat-basket.js';
import {mountNativeComponent,drainNativeTasks} from './native-component-harness.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),buyer=id(1),other=id(2),a=id(3),b=id(4),v=id(5);
const order={id:id(6),market_code:'IN',currency_code:'INR',order_status:'fulfilled'};
const item=(n,listing,variant,quantity)=>({id:id(n),listing_id:listing,product_variant_id:variant,quantity,currency_code:'INR',unit_price_minor:10,title_snapshot:'old product'});
const detail={order,truncated:false,items:[item(7,a,v,2),item(8,b,null,3),item(9,a,v,1)]};
const lines=wholeOrderLines(detail);
function quote(input=lines){const rows=input.map((r,i)=>({...r,title:'Current product '+i,category:'Food',sellerName:'Shop',variantLabel:r.variantId?'Current option':null,currencyCode:'INR',unitAmountMinor:500+i*100,lineAmountMinor:(500+i*100)*r.quantity,stockAvailability:r.variantId?'available':'unverified'}));return {apiVersion:1,state:'quote_only',marketCode:'IN',currencyCode:'INR',checkoutEnabled:false,deliveryMinor:null,feesMinor:null,totalMinor:null,lines:rows,subtotalMinor:rows.reduce((n,r)=>n+r.lineAmountMinor,0)};}
test('complete order becomes only exact grouped catalogue selections and quantities; oversized, partial and ineligible orders refuse',()=>{
 assert.deepEqual(lines,[{listingId:a,variantId:v,quantity:3},{listingId:b,variantId:null,quantity:3}]);
 for(const d of [{...detail,truncated:true},{...detail,order:{...order,order_status:'pending'}},{...detail,items:[item(10,a,v,100)]},{...detail,items:[item(10,a,v,99),item(11,a,v,1)]},{...detail,items:[detail.items[0],detail.items[0]]},{...detail,items:[]},{...detail,items:Array.from({length:51},(_,i)=>item(i+100,id(i+200),null,1))}])assert.equal(wholeOrderLines(d),null);
});
test('reject partial, unexpected, repriced mismatch, duplicate and unsafe quote; only exact entire quote is usable',()=>{
 const q=quote();assert.equal(validateWholeOrderQuote(lines,q),q);
 for(const bad of [{...q,lines:[q.lines[0]]},{...q,lines:[q.lines[0],q.lines[0]]},{...q,lines:[{...q.lines[0],quantity:2},q.lines[1]]},{...q,subtotalMinor:0},{...q,checkoutEnabled:true},{...q,lines:[{...q.lines[0],variantId:other},q.lines[1]]},{...q,lines:[{...q.lines[0],unitAmountMinor:0,lineAmountMinor:0},q.lines[1]]}])assert.throws(()=>validateWholeOrderQuote(lines,bad));
});
test('current web and native preview prices and quantities merge without removing unrelated rows or clamping counts',()=>{
 const q=quote(),existing=[{id:a,variantId:v,title:'Old name',pricePaise:2,quantity:4},{id:other,variantId:null,quantity:2,title:'Keep'}];
 const next=mergeBrowserRepeatBasket(existing,q);assert.equal(next[0].quantity,7);assert.equal(next[0].pricePaise,500);assert.equal(next[0].title,'Current product 0');assert.deepEqual(next[1],existing[1]);assert.equal(existing[0].quantity,4);assert.equal(next[2].quantity,3);assert.equal(next[0].orderId,undefined);
 assert.equal(mergeBrowserRepeatBasket([{...existing[0],quantity:98}],q),null);assert.equal(mergeBrowserRepeatBasket(Array.from({length:50},(_,i)=>({id:id(i+100),quantity:1})),q),null);
 const native=mergeNativeRepeatBasket([],q);assert.equal(native[0].variant.id,v);assert.equal(native[0].variant.priceMinor,500);assert.equal(native[1].product.priceMinor,600);assert.equal(native[0].product.imageUrl,null);assert.equal(native[0].quantity,3);
 const again=mergeNativeRepeatBasket(native,q);assert.equal(again[0].quantity,6);assert.equal(native[0].quantity,3);
 const insufficient={...q,lines:[{...q.lines[0],stockAvailability:'insufficient'},q.lines[1]]};assert.equal(mergeNativeRepeatBasket(native,insufficient),null);assert.equal(mergeBrowserRepeatBasket(existing,insufficient),null);
});
test('browser storage adds all or none, preserving corrupted or over-capacity carts',()=>{
 let value='[]',writes=0;const store={getItem:()=>value,setItem:(_k,v)=>{writes++;value=v;}};
 assert.equal(addBrowserRepeatBasket(store,quote()),true);assert.equal(writes,1);assert.equal(JSON.parse(value).length,2);
 value='malformed';assert.equal(addBrowserRepeatBasket(store,quote()),false);assert.equal(writes,1);assert.equal(value,'malformed');
 assert.equal(addBrowserRepeatBasket({getItem:()=>null,setItem:()=>{throw Error();}},quote()),false);
});
function controller(overrides={}){let owner=buyer,commits=0,calls=0,time=0;const states=[];const host=createRepeatBasketReview({lines,actorId:buyer,getIdentity:async()=>({userId:owner,accessToken:'token'}),request:async(input,auth)=>{calls++;assert.deepEqual(input,lines);assert.equal(auth.expectedUserId,buyer);return quote();},commit:()=>{commits++;return true;},render:s=>states.push(s),clock:()=>time,...overrides});return {host,states,counts:()=>({commits,calls}),switch:()=>{owner=other;},advance:n=>{time+=n;}};}
test('review is read-only, separate confirm adds once, and session changes or expired review prevent add',async()=>{
 const c=controller();await c.host.confirm();assert.deepEqual(c.counts(),{commits:0,calls:0});await c.host.review();assert.equal(c.states.at(-1).phase,'ready');assert.equal(c.counts().commits,0);await Promise.all([c.host.confirm(),c.host.confirm()]);assert.equal(c.states.at(-1).phase,'added');assert.deepEqual(c.counts(),{commits:1,calls:1});c.host.dispose();
 const s=controller();await s.host.review();s.switch();await s.host.confirm();assert.equal(s.counts().commits,0);assert.equal(s.states.at(-1).phase,'error');s.host.dispose();
 const e=controller();await e.host.review();e.advance(120000);await e.host.confirm();assert.equal(e.states.at(-1).phase,'expired');assert.equal(e.counts().commits,0);e.host.dispose();
});
test('insufficient stock, quote failure and backgrounded late responses do not add',async()=>{
 const insufficient=controller({request:async()=>{const q=quote();q.lines[0].stockAvailability='insufficient';return q;}});await insufficient.host.review();await insufficient.host.confirm();assert.equal(insufficient.counts().commits,0);insufficient.host.dispose();
 const fail=controller({request:async()=>{throw Error();}});await fail.host.review();assert.equal(fail.states.at(-1).phase,'error');await fail.host.confirm();assert.equal(fail.counts().commits,0);fail.host.dispose();
 let finish;const late=controller({request:()=>new Promise(r=>{finish=r;})});const running=late.host.review();await drainNativeTasks();late.host.clear();finish(quote());await running;assert.equal(late.states.at(-1).phase,'idle');assert.equal(late.counts().commits,0);late.host.dispose();
});
for(const OS of ['ios','android'])test('native complete-order component explicitly reviews then confirms, clears after account change '+OS,async()=>{
 let owner=buyer,adds=0,checks=0;const listeners=new Set(),session={snapshot:()=>({userId:owner}),subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);},getSession:async()=>({userId:owner,accessToken:'token'})};
 const props={lines,actorId:buyer,session,apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321',onAdd:()=>{adds++;return true;}};
 const ui=mountNativeComponent('NativeRepeatBasket.tsx','NativeRepeatBasket',props,{'../../src/lib/commerce/quote-client.js':{requestCheckoutQuote:async(input,options)=>{checks++;assert.deepEqual(input,lines);assert.equal(options.expectedUserId,buyer);return quote();}}},{Platform:{OS}});
 assert.equal(ui.button('Add whole order to cart'),undefined);ui.button('Review whole order').props.onPress();await drainNativeTasks();ui.render();assert.equal(checks,1);assert.equal(adds,0);assert.match(ui.text(),/Current product 0/);
 ui.button('Add whole order to cart').props.onPress();await drainNativeTasks();ui.render();assert.equal(adds,1);assert.match(ui.text(),/All reviewed items were added/);assert.equal(ui.button('Add whole order to cart'),undefined);
 owner=other;for(const listener of listeners)listener({userId:other});ui.render();assert.doesNotMatch(ui.text(),/All reviewed items were added/);ui.unmount();
});

test('private titles stay out of selected quote requests; changed or empty selection cannot confirm stale quotes',async()=>{
 const sent=[],committed=[],states=[];
 const host=createRepeatBasketReview({lines,actorId:buyer,selectable:true,getIdentity:async()=>({userId:buyer}),
  request:async input=>{sent.push(input);return quote(input);},commit:q=>{committed.push(q);return true;},render:s=>states.push(s)});
 assert.deepEqual(repeatBasketLabels(detail,lines),['old product','old product']);
 await host.review();assert.deepEqual(sent[0],lines);assert.equal(states.at(-1).phase,'ready');const oldQuote=states.at(-1).quote;
 host.toggleSelection(0);assert.deepEqual(states.at(-1),{phase:'idle',selectedIndices:[1]});
 await host.confirm();assert.equal(committed.length,0);
 host.toggleSelection(1);await host.review();assert.equal(sent.length,1);assert.deepEqual(states.at(-1).selectedIndices,[]);
 host.toggleSelection(1);await host.review();assert.deepEqual(sent[1],[lines[1]]);assert.doesNotMatch(JSON.stringify(sent),/old product|unit_price_minor/);
 assert.equal(states.at(-1).quote.lines.length,1);
 await host.confirm(oldQuote);assert.equal(committed.length,0);await host.confirm(states.at(-1).quote);await host.confirm();assert.equal(committed.length,1);assert.equal(committed[0].lines[0].listingId,b);
 host.clear();assert.deepEqual(states.at(-1),{phase:'idle',selectedIndices:[0,1]});host.dispose();
});
test('selected quote refuses unexpected items and sign-in change; selected existing cart rows stay atomic',async()=>{
 const sent=[],existing=[{id:a,variantId:v,quantity:4,title:'Unrelated existing row'}];
 let owner=buyer,result,attempts=0;
 const host=createRepeatBasketReview({lines,actorId:buyer,selectable:true,getIdentity:async()=>({userId:owner}),
  request:async selected=>{sent.push(selected);return ++attempts===1?quote():quote(selected);},
  commit:q=>{result=mergeBrowserRepeatBasket(existing,q);return !!result;},render:()=>{}});
 host.toggleSelection(0);await host.review();await host.confirm();assert.equal(result,undefined);
 await host.review();owner=other;await host.confirm();assert.equal(result,undefined);
 owner=buyer;await host.review();await host.confirm();
 assert.deepEqual(result[0],existing[0]);assert.equal(result[1].id,b);assert.equal(result[1].quantity,3);
 assert.ok(sent.every(x=>x.length===1&&x[0].listingId===b));host.dispose();
});
for(const OS of ['ios','android'])test('native checks selected previous items and re-quotes after selection changes '+OS,async()=>{
 const listeners=new Set(),session={snapshot:()=>({userId:buyer}),subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);},getSession:async()=>({userId:buyer,accessToken:'token'})};
 const calls=[],added=[];const props={lines,labels:['Historical food','Historical bedding'],actorId:buyer,session,apiBaseUrl:'http://localhost:4321',testApiOrigin:'http://localhost:4321',onAdd:q=>{added.push(q);return true;}};
 const ui=mountNativeComponent('NativeRepeatBasket.tsx','NativeRepeatBasket',props,{'../../src/lib/commerce/quote-client.js':{requestCheckoutQuote:async input=>{calls.push(input);return quote(input);}}},{Platform:{OS}});
 const boxes=()=>ui.nodes().filter(n=>n.props.accessibilityRole==='checkbox');
 assert.equal(boxes().length,2);assert.ok(boxes().every(x=>x.props.accessibilityState.checked));
 ui.button('Review whole order').props.onPress();await drainNativeTasks();ui.render();
 assert.ok(ui.button('Add whole order to cart'));boxes()[0].props.onPress();ui.render();
 assert.equal(ui.button('Add whole order to cart'),undefined);assert.equal(ui.button('Add selected items to cart'),undefined);
 boxes()[1].props.onPress();ui.render();assert.equal(ui.button('Review selected items').props.disabled,true);
 boxes()[1].props.onPress();ui.render();ui.button('Review selected items').props.onPress();await drainNativeTasks();ui.render();
 assert.deepEqual(calls,[lines,[lines[1]]]);ui.button('Add selected items to cart').props.onPress();await drainNativeTasks();ui.render();
 assert.equal(added.length,1);assert.equal(added[0].lines[0].listingId,b);ui.unmount();
});
