import test from 'node:test';
import assert from 'node:assert/strict';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {providerSetupCorrectionsEnabled,providerSetupCorrectionQuery,normalizeProviderSetupCorrection,projectProviderSetupCorrection,readProviderSetupCorrection,editProviderSetupCorrection} from '../src/lib/seller/provider-setup-corrections.js';
const businessId='10000000-0000-4000-8000-000000000001',locationId='10000000-0000-4000-8000-000000000002',other='10000000-0000-4000-8000-000000000003';
const target={businessId,locationId},revision='a'.repeat(64),next='b'.repeat(64);
const details={providerType:'groomer',biography:'Synthetic details',addressLine1:'',locality:'',city:'Pune',stateRegion:'Maharashtra',postalCode:'411001',latitude:null,longitude:null};
const command={...target,expectedRevision:revision,details};
const preview={apiVersion:1,scope:'private_setup_only',...target,revision,details,outcome:'preview'};
const saved={...preview,revision:next,outcome:'updated'};
const refreshed={...saved,outcome:'preview'};
test('correction feature and exact target fields are Test-only and narrow',()=>{
 assert.equal(providerSetupCorrectionsEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 assert.equal(providerSetupCorrectionsEnabled(TEST_SUPABASE_ORIGIN,true),false);
 assert.equal(providerSetupCorrectionsEnabled('https://live.invalid','true'),false);
 assert.deepEqual(providerSetupCorrectionQuery(new URLSearchParams(target)),target);
 for(const q of ['','businessId='+businessId,'businessId='+businessId+'&locationId='+locationId+'&locationId='+other,'businessId='+businessId+'&locationId=bad'])assert.throws(()=>providerSetupCorrectionQuery(new URLSearchParams(q)));
 assert.deepEqual(normalizeProviderSetupCorrection(command),command);
 for(const patch of [{scope:'published'},{expectedRevision:'bad'},{details:{...details,publishedStatus:'published'}},{details:{...details,latitude:18.52}},{details:{...details,postalCode:'bad'}}])assert.throws(()=>normalizeProviderSetupCorrection({...command,...patch}));
});
test('exact read projection refuses mismatched owner target, hidden fields and noncanonical data',async()=>{
 const client={rpc:async(name,args)=>{assert.equal(name,'read_provider_setup_correction_v1');assert.deepEqual(args,{p_business:businessId,p_location:locationId});return{data:preview,error:null};}};
 assert.deepEqual(await readProviderSetupCorrection(client,target),preview);
 for(const patch of [{locationId:other},{scope:'published'},{outcome:'updated'},{privateNote:'hidden'},{details:{...details,city:' Pune '}},{details:{...details,verified:true}}])assert.throws(()=>projectProviderSetupCorrection({...preview,...patch},target));
});
test('one exact revision write; fresh matching receipt required; no auto retry',async()=>{
 let writes=0,reads=0;
 const client={rpc:async(name,args)=>{writes++;assert.equal(name,'edit_provider_setup_correction_v1');assert.deepEqual(args,{p_business:businessId,p_location:locationId,p_expected:revision,p_details:details});return{data:saved,error:null};}};
 assert.deepEqual(await editProviderSetupCorrection(client,command,async t=>{reads++;assert.equal(t.locationId,locationId);return refreshed;}),saved);
 assert.equal(writes,1);assert.equal(reads,1);
 await assert.rejects(editProviderSetupCorrection(client,command,async()=>({...refreshed,revision})),e=>e.status===503);
 assert.equal(writes,2);
 const stale={rpc:async()=>({error:{code:'40001'}})};
 await assert.rejects(editProviderSetupCorrection(stale,command,async()=>{throw Error('unexpected read');}),e=>e.status===409);
 await assert.rejects(editProviderSetupCorrection(client,{...command,expectedRevision:'bad'},async()=>refreshed));
 assert.equal(writes,2);
 const noChange={rpc:async()=>({data:{...preview,outcome:'unchanged'},error:null})};
 assert.equal((await editProviderSetupCorrection(noChange,command,async()=>preview)).outcome,'unchanged');
});
