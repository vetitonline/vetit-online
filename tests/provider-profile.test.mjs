import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeProviderProfile,requestProviderProfile} from '../src/lib/services/provider-profile.js';
import {readPublicProviderProfile} from '../src/lib/services/provider-profile.server.js';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {nativeTestApiRejection} from '../src/lib/api/native-test-boundary.ts';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const business=id(1),service=id(2),location=id(3),foreign=id(4),other=id(5);
const now=new Date('2026-12-23T00:00:00Z');
const listing={id:service,business_id:business,title:'Consultation',categories:{name:'Veterinary',moderation_status:'active'},service_offerings:{duration_minutes:30,provider_location_id:location,appointment_required:true},listing_markets:[{market_code:'IN',availability_status:'available',compliance_status:'approved'}]};
const rule={service_listing_id:service,weekday:3,start_local_time:'09:00:00',end_local_time:'17:00:00',timezone:'Asia/Kolkata',effective_from:null,effective_to:null};
const fixture=()=>({businesses:{id:business,display_name:'Synthetic Clinic',owner_id:foreign},provider_profiles:{business_id:business,provider_type:'veterinary_clinic',biography:'Public biography',contact_email:'clinic@example.invalid',contact_phone:'+91 1234567890',private_document:'secret'},markets:{market_status:'active',currency_code:'INR'},listings:[listing,{...listing,id:other,title:'Walk-in',service_offerings:{...listing.service_offerings,appointment_required:false}}],listing_prices:[{listing_id:service,amount_minor:25000,currency_code:'INR'}],service_availability_rules:[rule,{...rule,effective_to:'2026-12-01',weekday:1}],provider_locations:[{id:location,business_id:business,address_line1:'Synthetic address',locality:null,city:'Chennai',latitude:1}]});
function db(values=fixture()){
 const log=[];
 return{log,from(table){const q={};for(const op of ['select','eq','is','order','limit','in','lte','or'])q[op]=(...args)=>{log.push([table,op,...args]);return q;};q.maybeSingle=()=>Promise.resolve({data:values[table],error:null});q.then=(resolve,reject)=>Promise.resolve({data:values[table],error:null}).then(resolve,reject);return q;}};
}
test('anonymous profile scopes published and approved listings, public locations and effective weekly hours',async()=>{
 const client=db(),r=await readPublicProviderProfile(client,business,now);
 assert.equal(r.state,'available');assert.equal(r.listings.length,2);assert.equal(r.listings[0].amountMinor,25000);assert.equal(r.listings[1].appointmentRequired,false);assert.equal(r.listings[1].amountMinor,null);
 assert.deepEqual(r.locations,[{address_line1:'Synthetic address',locality:null,city:'Chennai'}]);assert.equal(r.availability.length,1);assert.doesNotMatch(JSON.stringify(r),/owner_id|private_document|latitude|secret/);
 for(const expected of [['businesses','eq','verification_status','verified'],['provider_profiles','eq','published_status','published'],['provider_profiles','eq','credential_verification_status','verified'],['listings','eq','moderation_status','published'],['listings','eq','listing_markets.compliance_status','approved'],['provider_locations','eq','is_public',true],['provider_locations','eq','business_id',business],['listing_prices','eq','currency_code','INR']])assert.ok(client.log.some(row=>JSON.stringify(row)===JSON.stringify(expected)),JSON.stringify(expected));
});
test('missing or unpublished profile and inactive markets stop before listing reads',async()=>{
 for(const changed of [{businesses:null},{provider_profiles:null},{markets:{market_status:'inactive',currency_code:'INR'}}]){
  const client=db({...fixture(),...changed});assert.deepEqual(await readPublicProviderProfile(client,business,now),{state:'not_found'});assert.ok(!client.log.some(r=>r[0]==='listings'));
 }
});
test('cross-provider locations, foreign prices, foreign hours and unapproved service data fail closed',async()=>{
 const f=fixture();
 for(const changed of [{provider_locations:[{...f.provider_locations[0],business_id:foreign}]},{listing_prices:[{...f.listing_prices[0],listing_id:foreign}]},{service_availability_rules:[{...rule,service_listing_id:foreign}]},{listings:[{...listing,listing_markets:[]}]}])await assert.rejects(readPublicProviderProfile(db({...f,...changed}),business,now));
});
test('client validates identity and protocol, projects only allowed fields and makes a credential-free GET',async()=>{
 const result=await readPublicProviderProfile(db(),business,now);
 const request=options=>requestProviderProfile({baseUrl:'https://test.example.invalid',businessId:business,...options});
 assert.deepEqual(await request({fetchImpl:async(url,init)=>{assert.equal(url,'https://test.example.invalid/api/services/provider?businessId='+business);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.method,'GET');return Response.json({apiVersion:1,...result,secret:'ignore'});}}),result);
 assert.deepEqual(await request({fetchImpl:async()=>Response.json({apiVersion:1,state:'not_found'},{status:404})}),{state:'not_found'});
 for(const body of [{apiVersion:2,...result},{apiVersion:1,...result,business:{id:foreign,display_name:'wrong'}},{apiVersion:1,...result,listings:[result.listings[0],result.listings[0]]},{apiVersion:1,...result,availability:[{...rule,start_local_time:'09:00',end_local_time:'09:00:00'}]}])await assert.rejects(request({fetchImpl:async()=>Response.json(body)}));
 await assert.rejects(request({baseUrl:'https://test.example.invalid/path',fetchImpl:async()=>assert.fail('must not fetch')}));
 await assert.rejects(request({fetchImpl:async()=>({status:200,redirected:true})}));
 assert.throws(()=>normalizeProviderProfile({...result,listings:Array(51).fill(result.listings[0])},business));
});
test('actual API validates query and gives no-store public results without authentication',async()=>{
 const src=readFileSync(new URL('../src/pages/api/services/provider.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const profile=await import('../src/lib/services/provider-profile.js');let calls=0,unavailable=false;
 const exports={};new Function('require','exports',compiled)(name=>name.includes('marketplace')?{getPublicProviderProfile:async()=>{calls++;if(unavailable)throw Error('private backend detail');return{state:'not_found'};}}:profile,exports);
 const api=q=>exports.GET({url:new URL('https://test.example.invalid/api/services/provider'+q)});
 for(const query of ['', '?businessId=no','?businessId='+business+'&businessId='+business,'?businessId='+business+'&token=secret'])assert.equal((await api(query)).status,400);
 assert.equal(calls,0);const missing=await api('?businessId='+business);assert.equal(missing.status,404);assert.equal(missing.headers.get('cache-control'),'no-store');assert.deepEqual(await missing.json(),{apiVersion:1,state:'not_found'});
 unavailable=true;const failed=await api('?businessId='+business);assert.equal(failed.status,503);assert.doesNotMatch(await failed.text(),/private backend detail/);
});

test('Test gateway admits only the exact anonymous public profile GET',()=>{
 const origin='https://test.example.invalid';
 const gateway=(path,method='GET')=>nativeTestApiRejection(new Request(origin+path,{method}))?.status;
 assert.equal(gateway('/api/services/provider?businessId='+business),undefined);
 for(const q of ['', '?businessId=invalid','?businessId='+business+'&businessId='+business,'?businessId='+business+'&view=private'])assert.equal(gateway('/api/services/provider'+q),400);
 assert.equal(gateway('/api/services/provider?businessId='+business,'POST'),404);
 assert.equal(gateway('/api/services/provider/private?businessId='+business),404);
});
