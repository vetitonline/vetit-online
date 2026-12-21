import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAddressBook,newDeliveryAddress,requestBuyerAddresses,AddressBookError} from '../src/lib/buyer/address-book.js';
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,owner=id(1),addressId=id(2),other=id(3);
const baseUrl='https://test.vetit.example';
const input={recipientName:'Synthetic buyer',addressLine1:'Synthetic street',city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',isDefault:true};
const updatedAt='2026-12-21T10:00:00.123456+00:00';
const raw={id:addressId,updated_at:updatedAt,label:null,recipient_name:input.recipientName,phone:null,address_line1:input.addressLine1,address_line2:null,locality:null,city:input.city,state_region:input.stateRegion,postal_code:input.postalCode,country_code:'IN',is_default:true,latitude:18,longitude:73,profile_id:owner,internal:'private'};
const saved={...newDeliveryAddress(input),id:addressId,updatedAt};
const identity={userId:owner,accessToken:'synthetic-token'};
const response=addresses=>Response.json({state:'available',addresses});
test('shared address client projects only validated addresses without location coordinates or account metadata',async()=>{
 for(const accessToken of [undefined,'synthetic-token']){
  const addresses=await requestBuyerAddresses({baseUrl,accessToken,expectedUserId:owner,fetchImpl:async(url,init)=>{
   assert.equal(new URL(url).pathname,'/api/buyer/addresses');assert.equal(init.credentials,accessToken?'omit':'same-origin');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers['x-vetit-expected-user'],owner);
   return response([raw]);
  }});
  assert.deepEqual(addresses,[saved]);assert.equal(addresses[0].latitude,null);assert.ok(!JSON.stringify(addresses).includes('private'));
 }
});
test('new India addresses validate PIN and state, never send a caller profile, location or edit identifier',async()=>{
 for(const patch of [{postalCode:'bad'},{stateRegion:''},{addressLine1:''}])assert.throws(()=>newDeliveryAddress({...input,...patch}));
 let calls=0;const result=await requestBuyerAddresses({baseUrl,command:{...input,profileId:other,latitude:5,countryCode:'GB'},fetchImpl:async(_url,init)=>{
  calls++;const body=JSON.parse(init.body);assert.equal(body.id,null);assert.equal(body.countryCode,'IN');assert.equal(body.latitude,null);assert.equal(body.profileId,undefined);return Response.json({state:'saved',addressId});
 }});
 assert.deepEqual(result,{addressId});assert.equal(calls,1);
});
test('redirects, duplicate IDs and unconfirmed saves fail without reading redirected content',async()=>{
 let reads=0;
 await assert.rejects(requestBuyerAddresses({baseUrl,fetchImpl:async()=>({ok:true,redirected:true,json:async()=>{reads++;}})}),{status:503});assert.equal(reads,0);
 for(const rows of [[raw,raw],[{...raw,id:'bad'}],[{...raw,country_code:'not-country'}]])await assert.rejects(requestBuyerAddresses({baseUrl,fetchImpl:async()=>response(rows)}),{status:503});
 await assert.rejects(requestBuyerAddresses({baseUrl,command:input,fetchImpl:async()=>Response.json({state:'saved',addressId:'bad'})}),{status:503});
});
function fixture(options={}){
 let data=[],writes=0;const states=[];
 const host=createAddressBook({userId:owner,getIdentity:async()=>identity,render:s=>states.push(s),request:async options=>{assert.equal(options.expectedUserId,owner);if(options.command){writes++;data=[saved];return{addressId};}return data;},...options});
 return {host,states,writes:()=>writes};
}
test('a new address requires explicit review and confirmation and verified refreshed contents',async()=>{
 const f=fixture();await f.host.load();assert.equal(f.host.prepare(input),true);assert.equal(f.writes(),0);
 f.host.cancel();await f.host.confirm();assert.equal(f.writes(),0);
 assert.equal(f.host.prepare(input),true);const pending=f.host.confirm();assert.equal(f.host.confirm(),pending);await pending;
 assert.equal(f.writes(),1);assert.equal(f.states.at(-1).phase,'success');assert.deepEqual(f.states.at(-1).addresses,[saved]);f.host.dispose();
});
test('uncertain writes are not resent, even after refreshing; mismatched receipts do not claim success',async()=>{
 for(const mode of ['lost','mismatch']){
  let writes=0;const f=fixture({request:async options=>{if(options.command){writes++;if(mode==='lost')throw new AddressBookError(503);return{addressId};}return writes?[{...saved,city:'Different'}]:[];}});
  await f.host.load();f.host.prepare(input);await f.host.confirm();assert.equal(f.states.at(-1).phase,'uncertain');assert.equal(f.host.prepare(input),false);await f.host.confirm();await f.host.load();assert.equal(f.states.at(-1).phase,'uncertain');assert.equal(writes,1);f.host.dispose();
 }
});
test('identity change before dispatch prevents write; changed identity after read hides private data',async()=>{
 let current=owner,writes=0;const f=fixture({getIdentity:async()=>({...identity,userId:current}),request:async o=>{if(o.command){writes++;return{addressId};}return [saved];}});
 await f.host.load();f.host.prepare({...input,addressLine1:'Another synthetic street'});current=other;await f.host.confirm();assert.equal(writes,0);assert.equal(f.states.at(-1).phase,'signin');assert.deepEqual(f.states.at(-1).addresses,[]);f.host.dispose();
});
test('background clear aborts late address response and allows a fresh read',async()=>{
 let finish,started;const gate=new Promise(r=>{started=r;});let reads=0;
 const f=fixture({request:async()=>{if(++reads===1){started();return new Promise(r=>{finish=r;});}return [];}});
 const pending=f.host.load();await gate;f.host.clear();await f.host.load();finish([saved]);await pending;assert.equal(f.states.at(-1).phase,'ready');assert.deepEqual(f.states.at(-1).addresses,[]);f.host.dispose();
});
test('web and native account surfaces link address book, API rejects a changed expected account',()=>{
 const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 assert.match(read('src/pages/account.astro'),/href: '\/addresses'/);assert.match(read('mobile/src/NativeAccount.tsx'),/<NativeAddressBook/);
 assert.match(read('src/pages/addresses.astro'),/private, no-store/);assert.match(read('src/pages/addresses.astro'),/host\.confirm\(\)/);
 const api=read('src/pages/api/buyer/addresses.ts');assert.equal((api.match(/expectedUser !== null && expectedUser !== auth.user.id/g)||[]).length,2);
});

test('a fresh read blocks an exact already-saved address instead of duplicating a prior save',async()=>{
 let writes=0;const f=fixture({request:async o=>{if(o.command){writes++;return{addressId};}return [saved];}});
 await f.host.load();assert.equal(f.host.prepare(input),true);assert.equal(f.states.at(-1).phase,'duplicate');await f.host.confirm();assert.equal(writes,0);f.host.dispose();
});
