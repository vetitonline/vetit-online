import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {directoryStates,directoryCategories,normalizeDirectoryContactQuery,directoryContactQueryString,projectDirectoryContactPage} from '../src/lib/services/directory-public.js';
import {searchDirectoryContacts,handleDirectoryContactSearch,directoryPublicEnabled} from '../src/lib/services/directory-public.server.js';
import {requestDirectoryContacts} from '../src/lib/services/directory-public-client.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),origin='https://test.invalid';
const filters={state:'Tamil Nadu',city:'Chennai',category:'veterinary-clinic',limit:2};
const row=(n=1)=>({directoryId:id(n),name:'Synthetic clinic '+n,category:'veterinary-clinic',city:'Chennai',state:'Tamil Nadu',countryCode:'IN',businessPhone:'+911111111111',website:'https://example.org/clinic',checkedOn:'2026-12-27',kind:'contact-only',providerVerified:false,bookingEnabled:false});
const page=(items=[row()],hasMore=false)=>({state:'available',items,hasMore});
const request=(query=directoryContactQueryString(filters),method='GET')=>new Request(origin+'/api/services/directory'+query,{method});
test('contact query uses canonical Indian states and exact filters, rejects duplicate, unexpected, coordinates and unbounded parameters',()=>{
 assert.equal(directoryStates.length,36);assert.equal(directoryCategories.length,8);
 assert.deepEqual(normalizeDirectoryContactQuery({state:' tamil nadu ',city:' Chennai ',category:'',limit:'20'}),{state:'Tamil Nadu',city:'Chennai',category:null,after:null,limit:20});
 assert.deepEqual(normalizeDirectoryContactQuery(new URLSearchParams(directoryContactQueryString({...filters,after:id(1)}))),{...filters,after:id(1)});
 for(const q of [
  'state=Tamil+Nadu','city=Chennai','state=Tamil+Nadu&city=Chennai&city=Mumbai','state=Tamil+Nadu&city=Chennai&latitude=1','state=Tamil+Nadu&city=Chennai&businessId='+id(1),
  'state=Tamil+Nadu&city=Chennai&limit=21','state=Tamil+Nadu&city=Chennai&limit=00','state=Tamil+Nadu&city=Chennai&after=bad','state=Tamil+Nadu&city=Chennai&category=other','state=Fake&city=Chennai','state=Tamil+Nadu&city=%0A'
 ])assert.throws(()=>normalizeDirectoryContactQuery(new URLSearchParams(q)),undefined,q);
});
test('strict public result projection never accepts booking capability, provider ids, private data, unsafe links or wrong cursor/location',()=>{
 assert.deepEqual(projectDirectoryContactPage(page([row(1),row(2)],true),filters),page([row(1),row(2)],true));
 for(const patch of [{bookingEnabled:true},{providerVerified:true},{businessId:id(2)},{sourceUrl:'https://private.invalid/'},{kind:'service'},{businessPhone:'javascript:alert(1)'},{website:'javascript:alert(1)'},{website:'https://user:pass@example.org/'},{website:'https://127.0.0.1/'},{website:'https://device.local/'},{website:'https://example.org/?secret=value'},{city:'Mumbai'},{state:'Kerala'},{category:'grooming'},{checkedOn:'2026-02-30'},{businessPhone:null,website:null}]){
  assert.throws(()=>projectDirectoryContactPage(page([{...row(),...patch}]),filters),undefined,JSON.stringify(patch));
 }
 assert.throws(()=>projectDirectoryContactPage(page([row(2),row(1)]),filters));
 assert.throws(()=>projectDirectoryContactPage(page([row(1),row(1)]),filters));
 assert.throws(()=>projectDirectoryContactPage(page([row(1)]),{...filters,after:id(1)}));
 assert.throws(()=>projectDirectoryContactPage(page([row(1)],true),filters));
});
test('public API is Test-only and queries only exact approved contact RPC arguments; no caching or database error leakage',async()=>{
 assert.equal(directoryPublicEnabled(TEST_SUPABASE_ORIGIN,'true'),true);assert.equal(directoryPublicEnabled(TEST_SUPABASE_ORIGIN,'false'),false);assert.equal(directoryPublicEnabled('https://live.invalid','true'),false);
 let calls=0;const invoke=async args=>{calls++;assert.deepEqual(args,{p_state:'Tamil Nadu',p_city:'Chennai',p_category:'veterinary-clinic',p_after:null,p_limit:2});return {data:page(),error:null};};
 const disabled=await handleDirectoryContactSearch(request(),{enabled:false,invoke});assert.equal(disabled.status,404);
 for(const [r,status] of [[request('?state=Tamil+Nadu&city=Chennai&limit=999'),400],[request(undefined,'POST'),405]])assert.equal((await handleDirectoryContactSearch(r,{enabled:true,invoke})).status,status);
 assert.equal(calls,0);
 const response=await handleDirectoryContactSearch(request(),{enabled:true,invoke});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual(await response.json(),{apiVersion:1,...page()});assert.equal(calls,1);
 const bad=await handleDirectoryContactSearch(request(),{enabled:true,invoke:async()=>({error:{message:'Private database error'}})});assert.equal(bad.status,503);assert.doesNotMatch(await bad.text(),/Private database/);
 await assert.rejects(searchDirectoryContacts(filters,async()=>({data:page([{...row(),bookingEnabled:true}]),error:null})));
});
test('shared native/browser client reads no user credentials, rejects production native URLs and fails closed on unsafe return',async()=>{
 let calls=0;const send=async (url,init)=>{calls++;assert.ok(url.endsWith('/api/services/directory'+directoryContactQueryString(filters)));assert.equal(init.credentials,'omit');assert.equal(init.headers.authorization,undefined);assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');return handleDirectoryContactSearch(new Request(new URL(url,origin),init),{enabled:true,invoke:async()=>({data:page(),error:null})});};
 assert.deepEqual(await requestDirectoryContacts({filters,fetchImpl:send}),page());
 assert.deepEqual(await requestDirectoryContacts({filters,apiBaseUrl:origin,testApiOrigin:origin,fetchImpl:send}),page());
 await assert.rejects(requestDirectoryContacts({filters,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',fetchImpl:send}));assert.equal(calls,2);
 await assert.rejects(requestDirectoryContacts({filters,fetchImpl:async()=>Response.json({apiVersion:1,...page([{...row(),privateNote:'hidden'}])})}));
});
test('actual customer and API routes keep contacts separate from bookable results and public reader uses no authenticated client',()=>{
 const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const data=source('src/lib/services/directory-public-data.ts'),route=source('src/pages/api/services/directory.ts'),web=source('src/pages/service-directory.astro'),services=source('src/pages/services.astro'),gateway=source('src/lib/api/native-test-boundary.ts');
 assert.match(data,/VETIT_TEST_DIRECTORY_PUBLIC/);assert.match(data,/persistSession:false,autoRefreshToken:false/);assert.match(data,/vetit_directory_contact_search/);assert.doesNotMatch(data,/authenticateApiRequest|service_role/);
 assert.match(route,/handleDirectoryContactSearch/);assert.doesNotMatch(route,/export const POST/);
 assert.match(web,/Cache-Control','no-store'/);assert.match(web,/Contact only — not Vetit verified/);assert.match(web,/href=\{'tel:'\+entry.businessPhone\}/);assert.match(web,/noopener noreferrer/);assert.doesNotMatch(web,/serviceListingId|canRequestServiceAppointments/);
 assert.match(services,/directoryPublicConfigured\(\)&&<p><a href="\/service-directory"/);
 assert.match(gateway,/method==='GET'&&path==='\/api\/services\/directory'[^\n]+normalizeDirectoryContactQuery/);
});
