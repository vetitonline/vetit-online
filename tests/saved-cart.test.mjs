import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeSavedCart,normalizeSavedCartCommand,allowSavedCartWrites,mutateSavedCart,requestSavedCart,cartQuoteLines} from '../src/lib/buyer/saved-cart.js';
import {createSavedCartWorkspace} from '../src/lib/buyer/saved-cart-workspace.js';
import {requestCheckoutQuote} from '../src/lib/commerce/quote-client.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),cart=id(2),item=id(3),listing=id(4),other=id(5);
const updated='2026-12-21T10:00:00.000Z',later='2026-12-21T10:00:01.000Z';
const raw={id:item,listing_id:listing,product_variant_id:null,quantity:2,updated_at:updated,title:'Dog food',variantLabel:null,private:'not returned'};
const body={apiVersion:1,state:'available',writeEnabled:true,cart:{id:cart,market_code:'IN',currency_code:'INR',status:'active'},items:[raw]};
const base={expectedUserId:actor,confirmed:true,cartId:cart,itemId:item,expectedUpdatedAt:updated};
const add={action:'add',expectedUserId:actor,confirmed:true,listingId:listing,quantity:2};
test('saved rows are constrained to India/INR, deduplicated and minimally projected',()=>{
 const value=normalizeSavedCart(body);assert.equal(value.items[0].private,undefined);assert.equal(value.items[0].title,'Dog food');
 assert.deepEqual(cartQuoteLines(value.items),[{listingId:listing,quantity:2}]);
 for(const bad of [{...body,cart:{...body.cart,market_code:'GB'}},{...body,items:[raw,{...raw,id:other}]},{...body,items:[{...raw,updated_at:'invalid'}]},{...body,cart:null}])assert.throws(()=>normalizeSavedCart(bad));
});
test('write flag defaults off and exact Test project is required',()=>{
 assert.equal(allowSavedCartWrites(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(allowSavedCartWrites(TEST_SUPABASE_ORIGIN,undefined),false);
 assert.equal(allowSavedCartWrites('https://aaqnglzqcfdytythqzju.supabase.co','true'),false);
 assert.throws(()=>normalizeSavedCartCommand({...add,confirmed:false}));assert.throws(()=>normalizeSavedCartCommand({...base,action:'quantity',quantity:100}));assert.throws(()=>normalizeSavedCartCommand({...base,action:'remove',expectedUpdatedAt:'bad'}));
});
function db({existing=true,conflict=false,stale=false}={}){
 const calls=[];
 const client={from(table){
  const q={table,kind:'select',filters:[]};calls.push(q);
  return {select(){return this;},eq(k,v){q.filters.push([k,v]);return this;},is(k,v){q.filters.push([k,v]);return this;},insert(v){q.kind='insert';q.value=v;return this;},update(v){q.kind='update';q.value=v;return this;},delete(){q.kind='delete';return this;},
  async maybeSingle(){
   if(table==='carts')return {data:{id:cart}};
   if(q.kind==='select')return {data:existing?{id:item}:null};
   if(q.kind==='insert'&&conflict)return {error:{code:'23505'}};
   return {data:stale?null:{id:item}};
  }};
 }};
 return {client,calls};
}
test('add-only rejects existing selection without overwrite and refuses concurrent insert conflict',async()=>{
 const run=async (opts)=>{const f=db(opts);await assert.rejects(mutateSavedCart({client:f.client,actor,input:add,enabled:true,verifySelection:async()=>{}}),e=>e.status===409);return f.calls;};
 const first=await run({existing:true});assert.ok(!first.some(q=>q.kind==='insert'||q.kind==='update'));
 const second=await run({existing:false,conflict:true});assert.ok(second.some(q=>q.kind==='insert'));assert.ok(!second.some(q=>q.kind==='update'));
});
test('add validates current catalogue selection and uses only authenticated cart, product and quantity',async()=>{
 const f=db({existing:false});let verified=false;
 const result=await mutateSavedCart({client:f.client,actor,input:{...add,price:1,profileId:other},enabled:true,verifySelection:async line=>{assert.equal(line.listingId,listing);verified=true;}});
 assert.equal(verified,true);assert.equal(result.itemId,item);
 assert.deepEqual(f.calls.find(q=>q.kind==='insert').value,{cart_id:cart,listing_id:listing,product_variant_id:null,quantity:2});
 assert.deepEqual(f.calls[0].filters,[['profile_id',actor],['market_code','IN'],['currency_code','INR'],['status','active']]);
});
test('quantity and deletion compare exact active cart, row and revision; stale changes are not accepted',async()=>{
 for(const action of ['quantity','remove']){
  const f=db();await mutateSavedCart({client:f.client,actor,input:{...base,action,quantity:3},enabled:true,now:Date.parse(updated),verifySelection:async()=>{}});
  const target=f.calls.find(q=>q.kind!=='select');assert.deepEqual(target.filters,[['cart_id',cart],['id',item],['updated_at',updated]]);
  if(action==='quantity')assert.deepEqual(target.value,{quantity:3,updated_at:'2026-12-21T10:00:00.001Z'});
  await assert.rejects(mutateSavedCart({client:db({stale:true}).client,actor,input:{...base,action,quantity:3},enabled:true,verifySelection:async()=>{}}),e=>e.status===409);
 }
});
test('disabled write and unexpected account never query database',async()=>{
 const f=db();for(const [enabled,user] of [[false,actor],[true,other]])await assert.rejects(mutateSavedCart({client:f.client,actor:user,input:add,enabled,verifySelection:async()=>{}}));
 assert.equal(f.calls.length,0);
});
test('client uses expected account, private no-cache GET and no redirects',async()=>{
 const value=await requestSavedCart({baseUrl:'https://test.example.invalid',expectedUserId:actor,accessToken:'token',fetchImpl:async(url,opts)=>{
  assert.equal(url,'https://test.example.invalid/api/buyer/cart?view=saved');assert.equal(opts.method,'GET');assert.equal(opts.headers['x-vetit-expected-user'],actor);assert.equal(opts.headers.authorization,'Bearer token');assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');return {ok:true,json:async()=>body};
 }});assert.equal(value.cartId,cart);
 await assert.rejects(requestSavedCart({baseUrl:'https://test.example.invalid',expectedUserId:actor,fetchImpl:async()=>({ok:true,redirected:true})}));
});
const saved=normalizeSavedCart(body);
function workspace(overrides={}){
 const states=[];const f=createSavedCartWorkspace({userId:actor,getIdentity:async()=>({userId:actor,accessToken:'token'}),render:state=>states.push(state),request:async()=>saved,...overrides});return {f,states};
}
test('workspace review uses saved quantities only and does not merge or write on load',async()=>{
 let writes=0;const {f,states}=workspace({request:async opts=>{if(opts.command)writes++;return saved;},quote:async lines=>{assert.deepEqual(lines,[{listingId:listing,quantity:2}]);return {subtotalMinor:500};}});
 await f.load();assert.equal(states.at(-1).price.subtotalMinor,500);await f.apply(add);assert.equal(writes,0);f.dispose();
});
test('successful update requires matching receipt and verified readback, no double submission',async()=>{
 let writes=0,read=0,done;
 const {f,states}=workspace({request:async opts=>{if(opts.command){writes++;await new Promise(resolve=>{done=resolve;});return {itemId:item};}return ++read===1?saved:{...saved,items:[{...saved.items[0],quantity:3,updatedAt:later}]};}});
 await f.load();const action={...base,action:'quantity',quantity:3};const pending=f.apply(action);await Promise.resolve();await f.apply(action);done();await pending;assert.equal(writes,1);assert.equal(states.at(-1).data.items[0].quantity,3);f.dispose();
});
test('ambiguous receipt blocks retry until refresh; cleared account suppresses late read',async()=>{
 let writes=0;const {f,states}=workspace({request:async opts=>{if(opts.command){writes++;return {itemId:item};}return saved;}});
 await f.load();await f.apply({...base,action:'quantity',quantity:3});assert.equal(states.at(-1).phase,'uncertain');await f.apply({...base,action:'quantity',quantity:3});assert.equal(writes,1);f.dispose();
 let done;const g=workspace({request:()=>new Promise(resolve=>{done=resolve;})});const pending=g.f.load();await new Promise(setImmediate);g.f.clear();done(saved);await pending;assert.equal(g.states.at(-1).phase,'idle');g.f.dispose();
});
test('both surfaces use shared saved workspace and gate account writes at server',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('src/pages/cart.astro'),/<SavedCart\s*\/>/);
 assert.match(read('mobile/App.tsx'),/<NativeSavedCart /);
 assert.match(read('src/components/buyer/SavedCart.astro'),/createSavedCartWorkspace/);
 assert.match(read('mobile/src/NativeSavedCart.tsx'),/createSavedCartWorkspace/);
 const api=read('src/pages/api/buyer/cart.ts');assert.match(api,/VETIT_TEST_SAVED_CART_ACTIONS/);assert.match(api,/x-vetit-expected-user/);assert.match(api,/isSameOriginMutation/);
});

test('saved basket uses existing quote client and rejects mismatched price receipts',async()=>{
 const rows=cartQuoteLines(saved.items);
 const response={apiVersion:1,state:'quote_only',checkoutEnabled:false,marketCode:'IN',currencyCode:'INR',deliveryMinor:null,feesMinor:null,totalMinor:null,subtotalMinor:600,lines:[{listingId:listing,variantId:null,quantity:2,currencyCode:'INR',title:'Dog food',category:'Dogs',sellerName:'Test seller',unitAmountMinor:300,lineAmountMinor:600}]};
 const invoke=body=>requestCheckoutQuote(rows,{baseUrl:'https://test.example.invalid',accessToken:'token',fetchImpl:async(url,options)=>{assert.equal(url,'https://test.example.invalid/api/checkout/quote');assert.deepEqual(JSON.parse(options.body),{lines:rows});return {ok:true,json:async()=>body};}});
 assert.equal((await invoke(response)).subtotalMinor,600);
 await assert.rejects(invoke({...response,subtotalMinor:1}));
});
