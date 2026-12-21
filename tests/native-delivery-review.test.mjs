import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDeliveryReview,deliveryChoices} from '../src/lib/commerce/delivery-review.js';
import {requestBuyerAddresses,newDeliveryAddress} from '../src/lib/buyer/address-book.js';
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,owner=id(1),addressId=id(2),other=id(3),another=id(4);
const revision='2026-12-21T10:00:00.123456+00:00',next='2026-12-21T10:00:01.000Z';
const address={...newDeliveryAddress({recipientName:'Synthetic buyer',addressLine1:'Synthetic street',city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',phone:'synthetic-phone',isDefault:true}),id:addressId,updatedAt:revision};
const auth={userId:owner,accessToken:'synthetic-token'};
function fixture(options={}){let rows=[address],identity=auth,reads=0,states=[];const host=createDeliveryReview({getIdentity:async()=>identity,read:async opts=>{assert.equal(opts.expectedUserId,identity.userId);assert.equal(opts.command,undefined);reads++;return rows;},render:s=>states.push(s),...options});return{host,states,reads:()=>reads,set:v=>{rows=v;},identity:v=>{identity=v;}};}
test('only complete India delivery addresses are eligible and unnecessary private fields are never shown',()=>{
 const choices=deliveryChoices([address,{...address,id:other,countryCode:'GB'},{...address,id:another,postalCode:null}]);
 assert.equal(choices.length,1);assert.equal(choices[0].id,addressId);assert.match(choices[0].summary,/411001/);
 assert.doesNotMatch(JSON.stringify(choices),/synthetic-phone|latitude|longitude|accessToken/);
 assert.throws(()=>deliveryChoices([address,address]));assert.throws(()=>deliveryChoices([{...address,updatedAt:'invalid'}]));
});
test('load never auto-selects a default and explicit choice verifies an authenticated GET again',async()=>{
 const f=fixture();await f.host.load();assert.equal(f.states.at(-1).selectedId,null);assert.equal(f.states.at(-1).phase,'ready');
 await f.host.choose(other);assert.equal(f.reads(),1);await f.host.choose(addressId);assert.equal(f.reads(),2);assert.equal(f.states.at(-1).selectedId,addressId);
 await f.host.load();assert.equal(f.states.at(-1).selectedId,null);f.host.dispose();
});
test('changed revision, changed displayed details or deletion invalidate selection and require a new choice',async()=>{
 for(const rows of [[{...address,updatedAt:next}],[{...address,addressLine1:'Changed street'}],[]]){
  const f=fixture();await f.host.load();f.set(rows);await f.host.choose(addressId);assert.equal(f.states.at(-1).phase,'changed');assert.equal(f.states.at(-1).selectedId,null);
  if(rows.length){await f.host.choose(addressId);assert.equal(f.states.at(-1).selectedId,addressId);}f.host.dispose();
 }
});
test('an identity change before a choice stops the read; one after the read hides all private addresses',async()=>{
 const f=fixture();await f.host.load();f.identity({...auth,userId:other});await f.host.choose(addressId);assert.equal(f.reads(),1);assert.deepEqual(f.states.at(-1),{phase:'signin',choices:[],selectedId:null});f.host.dispose();
 let checks=0;const g=fixture({getIdentity:async()=>++checks===1?auth:{...auth,userId:other}});await g.host.load();assert.equal(g.states.at(-1).phase,'signin');assert.equal(g.states.at(-1).choices.length,0);g.host.dispose();
});
test('clearing the review aborts and suppresses stale responses on cart or background changes',async()=>{
 let finish,started,signal,reads=0;const gate=new Promise(r=>{started=r;});
 const f=fixture({read:async options=>{if(++reads===1){signal=options.signal;started();return new Promise(r=>{finish=r;});}return [];}});
 const pending=f.host.load();await gate;f.host.clear();assert.equal(signal.aborted,true);await f.host.load();finish([address]);await pending;assert.deepEqual(f.states.at(-1),{phase:'empty',choices:[],selectedId:null});f.host.dispose();
});
test('a timeout clears private data and permits a fresh read without accepting late response',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let finish,readCount=0;
 const f=fixture({timeoutMs:10,read:()=>++readCount===1?new Promise(r=>{finish=r;}):Promise.resolve([address])});
 const pending=f.host.load();await Promise.resolve();t.mock.timers.tick(10);await pending;assert.equal(f.states.at(-1).phase,'error');finish([address]);await Promise.resolve();await f.host.load();assert.equal(f.states.at(-1).phase,'ready');assert.equal(f.states.at(-1).selectedId,null);f.host.dispose();
});
test('real shared address transport makes only GETs for web cookies and native bearer',async()=>{
 const raw={id:addressId,updated_at:revision,label:null,recipient_name:address.recipientName,phone:address.phone,address_line1:address.addressLine1,address_line2:null,locality:null,city:address.city,state_region:address.stateRegion,postal_code:address.postalCode,country_code:'IN',is_default:true};
 for(const accessToken of [undefined,'synthetic-token']){
  let calls=0;const f=fixture({getIdentity:async()=>({userId:owner,accessToken}),read:opts=>requestBuyerAddresses({...opts,baseUrl:'https://test.example',fetchImpl:async(url,init)=>{
   calls++;assert.equal(new URL(url).pathname,'/api/buyer/addresses');assert.equal(init.method,'GET');assert.equal(init.body,undefined);assert.equal(init.credentials,accessToken?'omit':'same-origin');assert.equal(init.headers['x-vetit-expected-user'],owner);
   return Response.json({state:'available',addresses:[raw]});
  }})});
  await f.host.load();await f.host.choose(addressId);assert.equal(calls,2);assert.equal(f.states.at(-1).selectedId,addressId);f.host.dispose();
 }
});
test('both checkout interfaces use the destination review, and order/payment buttons remain disabled',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.match(read('src/pages/checkout.astro'),/<CheckoutDeliveryReview\/>/);assert.match(read('src/pages/checkout.astro'),/id="quote-payment"[^>]*disabled/);
 assert.match(read('src/components/CheckoutDeliveryReview.astro'),/host\.choose\(choice.id\)/);
 assert.match(read('mobile/src/NativeCheckoutReview.tsx'),/<NativeCheckoutDestination/);
 assert.match(read('mobile/src/NativeCheckoutDestination.tsx'),/controller\.clear\(\)/);
 assert.match(read('mobile/App.tsx'),/setAccountScreen\('addresses'\)/);
 assert.match(read('mobile/App.tsx'),/<Pressable disabled style=\{\[styles.primaryButton,styles.buttonDisabled\]/);
});
