import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAddressEdit,updateExistingDeliveryAddress} from '../src/lib/buyer/address-edit.js';
import {createAddressBook,requestBuyerAddresses,newDeliveryAddress,AddressBookError} from '../src/lib/buyer/address-book.js';
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,owner=id(1),addressId=id(2),other=id(3);
const revision='2026-12-21T10:00:00.123456+00:00',next='2026-12-21T10:00:01.000Z';
const input={recipientName:'Synthetic buyer',addressLine1:'Synthetic street',city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',isDefault:true};
const saved={...newDeliveryAddress(input),id:addressId,updatedAt:revision};
const edit={...input,id:addressId,expectedUpdatedAt:revision,recipientName:'Updated recipient'};
const fixture=({missing=false,stale=false,error=null}={})=>{
 const calls=[];
 const current={address_line1:input.addressLine1,address_line2:null,locality:null,city:input.city,state_region:input.stateRegion,postal_code:input.postalCode};
 const client={from(table){assert.equal(table,'addresses');let write=false,filters=[],fields;const query={select:()=>query,eq:(key,val)=>{filters.push([key,val]);return query;},update:value=>{write=true;fields=value;return query;},maybeSingle:async()=>{calls.push({write,filters,fields});return write?{data:stale?null:{id:addressId,updated_at:next},error}:{data:missing?null:current};}};return query;}};
 return{client,calls};
};
test('edit validation requires an existing UUID, original revision and valid India details',()=>{
 for(const patch of [{id:null},{expectedUpdatedAt:'now'},{postalCode:'bad'},{stateRegion:''}])assert.throws(()=>normalizeAddressEdit({...edit,...patch}));
 assert.equal(normalizeAddressEdit({...edit,profileId:other,latitude:9}).latitude,null);
});
test('update is scoped to owner, India, displayed revision and existing address ID; preserves default and coordinates on name-only edits',async()=>{
 const f=fixture();assert.deepEqual(await updateExistingDeliveryAddress(f.client,owner,{...edit,isDefault:false,profileId:other},Date.parse(next)),{status:200,addressId});
 for(const call of f.calls)assert.deepEqual(call.filters,[['id',addressId],['profile_id',owner],['country_code','IN'],['updated_at',revision]]);
 const fields=f.calls[1].fields;assert.equal(fields.recipient_name,'Updated recipient');assert.equal(fields.updated_at,next);assert.equal(fields.is_default,undefined);assert.equal(fields.profile_id,undefined);assert.equal(fields.latitude,undefined);
});
test('physical address edits clear obsolete coordinates and stale/foreign records cannot overwrite newer details',async()=>{
 const f=fixture();await updateExistingDeliveryAddress(f.client,owner,{...edit,addressLine1:'New synthetic street'},Date.parse(next));assert.equal(f.calls[1].fields.latitude,null);assert.equal(f.calls[1].fields.longitude,null);
 const missing=fixture({missing:true});assert.equal((await updateExistingDeliveryAddress(missing.client,owner,edit)).status,409);assert.equal(missing.calls.length,1);
 const stale=fixture({stale:true});assert.equal((await updateExistingDeliveryAddress(stale.client,owner,edit)).status,409);
});
test('shared transport uses PATCH for a displayed address and rejects an edit without revision',async()=>{
 let calls=0;const options={baseUrl:'https://test.example',expectedUserId:owner,fetchImpl:async(_url,init)=>{calls++;assert.equal(init.method,'PATCH');assert.equal(init.headers['x-vetit-expected-user'],owner);const body=JSON.parse(init.body);assert.equal(body.id,addressId);assert.equal(body.expectedUpdatedAt,revision);return Response.json({state:'saved',addressId});}};
 await assert.rejects(requestBuyerAddresses({...options,command:{...input,id:other}}));assert.equal(calls,0);
 assert.deepEqual(await requestBuyerAddresses({...options,command:edit}),{addressId});assert.equal(calls,1);
});
function host(mode){let writes=0,data=[saved];const states=[];
 const controller=createAddressBook({userId:owner,getIdentity:async()=>({userId:owner}),render:s=>states.push(s),request:async o=>{
  if(o.command){writes++;assert.equal(o.command.id,addressId);assert.equal(o.command.isDefault,true);if(mode==='conflict')throw new AddressBookError(409);data=[{...saved,recipientName:edit.recipientName,updatedAt:mode==='stale'?revision:next}];return{addressId};}return data;
 }});return {controller,states,writes:()=>writes};
}
test('edit verifies updated fields and a newer readback revision, not just a same-ID receipt',async()=>{
 for(const mode of ['success','stale','conflict']){
  const f=host(mode);await f.controller.load();assert.equal(f.controller.prepare({...edit,id:other}),false);assert.equal(f.controller.prepare({...edit,expectedUpdatedAt:next}),false);assert.equal(f.controller.prepare({...edit,isDefault:false}),true);await f.controller.confirm();assert.equal(f.writes(),1);
  assert.equal(f.states.at(-1).phase,mode==='success'?'success':mode==='stale'?'uncertain':'conflict');await f.controller.confirm();assert.equal(f.writes(),1);f.controller.dispose();
 }
});
