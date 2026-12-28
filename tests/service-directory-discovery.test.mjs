import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNativeDirectoryDiscovery,nativeDirectoryPublicEnabled} from '../mobile/src/directory-discovery.js';
import {requestDirectoryContacts} from '../src/lib/services/directory-public-client.js';
import {handleDirectoryContactSearch} from '../src/lib/services/directory-public.server.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),origin='https://test.invalid';
const filters={state:'Tamil Nadu',city:'Chennai',category:'grooming',limit:1};
const row=(n=1)=>({directoryId:id(n),name:'Synthetic groomer '+n,category:'grooming',city:'Chennai',state:'Tamil Nadu',countryCode:'IN',businessPhone:'+911111111111',website:'https://example.org/grooming',checkedOn:'2026-12-28',kind:'contact-only',providerVerified:false,bookingEnabled:false});
const page=(items=[row()],hasMore=false)=>({state:'available',items,hasMore});
const setup=opts=>createNativeDirectoryDiscovery({apiBaseUrl:origin,testApiOrigin:origin,render:()=>{},open:async()=>{},...opts});
test('directory public native flag requires exact Test project and committed revision',()=>{
 assert.equal(nativeDirectoryPublicEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 for(const args of [[TEST_SUPABASE_ORIGIN,'false','a'.repeat(40)],[TEST_SUPABASE_ORIGIN,'true',null],['https://vetit.online','true','a'.repeat(40)]])assert.equal(nativeDirectoryPublicEnabled(...args),false);
 assert.throws(()=>setup({apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'}));
});
test('native customer search uses the same anonymous API, explicit location and bounded pagination',async()=>{
 const calls=[],opens=[];
 const c=setup({open:async url=>opens.push(url),request:opts=>requestDirectoryContacts({...opts,fetchImpl:async(url,init)=>{
  assert.equal(init.credentials,'omit');assert.equal(init.headers.authorization,undefined);assert.equal(init.cache,'no-store');
  return handleDirectoryContactSearch(new Request(url,init),{enabled:true,invoke:async args=>{
   calls.push(args);return {data:args.p_after?page([row(2)]):page([row(1)],true),error:null};
  }});
 }})});
 assert.equal(calls.length,0);
 await c.search(filters);assert.equal(c.snapshot().page.items[0].directoryId,id(1));await c.next();assert.equal(c.snapshot().page.items[0].directoryId,id(2));assert.equal(c.snapshot().page.hasMore,false);
 assert.deepEqual(calls,[{p_state:'Tamil Nadu',p_city:'Chennai',p_category:'grooming',p_after:null,p_limit:1},{p_state:'Tamil Nadu',p_city:'Chennai',p_category:'grooming',p_after:id(1),p_limit:1}]);
 await c.openContact(id(1),'businessPhone');assert.equal(opens.length,0);assert.equal(calls.length,2);
 await c.openContact(id(2),'businessPhone');assert.deepEqual(opens,['tel:+911111111111']);assert.equal(calls.length,3);c.dispose();
});
test('contact tap revalidates the exact page and never opens withdrawn, changed or unsafe contact',async()=>{
 for(const next of [page([]),page([{...row(),businessPhone:'+912222222222'}]),page([{...row(),website:'https://127.0.0.1/'}]),page([{...row(),bookingEnabled:true}])]){
  let reads=0;const opened=[];const c=setup({open:async url=>opened.push(url),request:async()=>++reads===1?page():next});
  await c.search(filters);await c.openContact(id(1),'businessPhone');assert.equal(opened.length,0);assert.equal(reads,2);c.dispose();
 }
 let reads=0;const opened=[];const c=setup({open:async url=>opened.push(url),request:async()=>{reads++;return page();}});
 await c.search(filters);await c.openContact(id(1),'unknown');assert.equal(reads,1);await c.openContact(id(1),'website');assert.deepEqual(opened,['https://example.org/grooming']);c.dispose();
});
test('background, changed search or abandonment prevents late results and external contact actions',async()=>{
 const opened=[];let release,signal,reads=0;const c=setup({open:async url=>opened.push(url),request:async opts=>{if(++reads===1)return page();signal=opts.signal;return new Promise(r=>release=r);}});
 await c.search(filters);const before=c.openContact(id(1),'website');c.pause();assert.equal(signal.aborted,true);release(page());await before;assert.equal(opened.length,0);assert.equal(c.snapshot().phase,'paused');assert.equal(c.snapshot().page,null);c.resume();assert.equal(c.snapshot().phase,'idle');assert.equal(reads,2);
 const pending=c.search(filters);c.clear();release(page());await pending;assert.equal(c.snapshot().page,null);assert.equal(c.snapshot().phase,'idle');c.dispose();
});
test('actual services navigation pauses verified discovery while separate directory is open',()=>{
 const app=readFileSync(new URL('../mobile/App.tsx',import.meta.url),'utf8'),screen=readFileSync(new URL('../mobile/src/NativeServiceDirectory.tsx',import.meta.url),'utf8');
 assert.match(app,/DIRECTORY_PUBLIC=nativeDirectoryPublicEnabled/);assert.match(app,/if\(tab!=='services'\|\|showDirectory\)return/);assert.match(app,/DIRECTORY_PUBLIC&&showDirectory\?<NativeServiceDirectory/);assert.match(app,/onVerified=\{city=>\{setServiceCity\(city\)/);
 assert.match(screen,/Contact only — not Vetit verified/);assert.match(screen,/host.current\?\.openContact/);assert.doesNotMatch(screen,/serviceListingId|NativeServiceBooking|requestForegroundPermissionsAsync|AsyncStorage/);
});
