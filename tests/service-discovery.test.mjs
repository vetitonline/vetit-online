import test from 'node:test';
import assert from 'node:assert/strict';
import {createServiceDiscovery} from '../mobile/src/service-discovery.js';
import {requestServices} from '../src/lib/services/service-client.js';
import {approximateServiceLocation} from '../src/lib/services/service-search.js';
const example={apiVersion:1,state:'available',services:[],categories:[],truncated:false};
const origin='https://test.example.invalid',point={coords:{latitude:19.123456,longitude:72.987654}};
const tick=()=>new Promise(r=>setImmediate(r));
const setup=(overrides={})=>{
 const states=[],requests=[];let permissions=0,positions=0;
 const controller=createServiceDiscovery({baseUrl:origin,requestPermission:async()=>{permissions++;return{granted:true};},getPosition:async()=>{positions++;return point;},render:s=>states.push(s),
 read:args=>requestServices({...args,fetchImpl:async(url,init)=>{requests.push({url,init});return new Response(JSON.stringify(example));}}),...overrides});
 return {controller,states,requests,permissions:()=>permissions,positions:()=>positions};
};
test('shared device approximation rejects invalid coordinates and keeps commercial market separate',()=>{
 assert.deepEqual(approximateServiceLocation(19.123456,72.987654,25),{latitude:19.123,longitude:72.988,radiusKm:25});
 for(const input of [[91,0,25],[0,181,25],[NaN,0,25],['19',0,25],[0,0,0]])assert.throws(()=>approximateServiceLocation(...input));
});
test('native manual search never requests permission; explicit nearby search uses one approximate anonymous POST',async()=>{
 const f=setup();assert.equal(f.permissions(),0);
 await f.controller.manual({city:'Pune',postalCode:'411001',category:'grooming'});
 assert.equal(f.requests[0].init.method,'GET');assert.equal(f.permissions(),0);
 await f.controller.nearby('grooming',10);
 assert.equal(f.permissions(),1);assert.equal(f.positions(),1);
 const {url,init}=f.requests[1];assert.equal(url,origin+'/api/services');assert.equal(init.method,'POST');
 assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
 const body=JSON.parse(init.body);assert.equal(body.countryCode,'IN');assert.equal(body.category,'grooming');assert.equal(body.city,'');assert.equal(body.postalCode,'');
 assert.deepEqual([body.latitude,body.longitude,body.radiusKm],[19.123,72.988,10]);
 assert.equal(f.states.at(-1).stage,'ready');assert.equal(f.states.at(-1).radiusKm,10);assert.doesNotMatch(JSON.stringify(f.states),/19\.123|72\.988/);
 await f.controller.manual({category:'grooming'});assert.equal(f.requests.at(-1).init.method,'GET');assert.equal(f.permissions(),1);
});
test('denied permission, insecure origin, invalid radius and bad position never send coordinate requests',async()=>{
 for(const options of [{requestPermission:async()=>({granted:false})},{baseUrl:'http://127.0.0.1:4321'},{getPosition:async()=>({coords:{latitude:99,longitude:0}})}]){
  const f=setup(options);await f.controller.nearby('',25);assert.equal(f.requests.length,0);assert.ok(['denied','error'].includes(f.states.at(-1).stage));f.controller.dispose();
 }
 const f=setup();await f.controller.nearby('',17);assert.equal(f.requests.length,0);assert.equal(f.permissions(),0);
});
test('manual replacement and background or unmount suppress late permission and location results',async()=>{
 for(const step of ['permission','position'])for(const cancel of ['manual','clear','dispose']){
  let finish;const deferred=()=>new Promise(r=>{finish=r;});
  const f=setup(step==='permission'?{requestPermission:deferred}:{getPosition:deferred});
  const p=f.controller.nearby('',25);await tick();
  if(cancel==='manual')await f.controller.manual({city:'Delhi'});else f.controller[cancel]();
  const length=f.states.length;finish(step==='permission'?{granted:true}:point);await p;await tick();
  assert.equal(f.states.length,length);assert.equal(f.requests.length,cancel==='manual'?1:0);
  if(cancel==='manual')assert.equal(f.requests[0].init.method,'GET');
 }
});
test('in-flight network search cannot overwrite a new query even if transport ignores cancellation',async()=>{
 let finish;const f=setup({read:args=>args.location?new Promise(r=>{finish=r;}):Promise.resolve(example)});
 const pending=f.controller.nearby('',25);await tick();await f.controller.manual({city:'Delhi'});
 finish(example);await pending;await tick();assert.equal(f.states.at(-1).nearby,false);assert.equal(f.states.at(-1).stage,'ready');
});
test('timeout during permission prevents a late dispatch',async()=>{
 let finish;const f=setup({timeoutMs:15,requestPermission:()=>new Promise(r=>{finish=r;})});
 await f.controller.nearby('',25);assert.equal(f.states.at(-1).stage,'error');finish({granted:true});await tick();assert.equal(f.requests.length,0);
});
test('native entry point uses explicit foreground location and disables background permission configuration',async()=>{
 const {readFile}=await import('node:fs/promises');
 const config=JSON.parse(await readFile(new URL('../mobile/app.json',import.meta.url),'utf8'));
 const plugin=config.expo.plugins.find(p=>Array.isArray(p)&&p[0]==='expo-location')[1];
 for(const flag of ['isIosBackgroundLocationEnabled','isAndroidBackgroundLocationEnabled','isAndroidForegroundServiceEnabled','isAndroidMotionActivityEnabled','locationAlwaysPermission','locationAlwaysAndWhenInUsePermission'])assert.equal(plugin[flag],false);
 const app=await readFile(new URL('../mobile/App.tsx',import.meta.url),'utf8');
 assert.match(app,/requestPermission:\(\)=>Location\.requestForegroundPermissionsAsync\(\)/);
 assert.match(app,/serviceDiscovery\.current\?\.nearby\(serviceCategory,serviceRadius\)/);
 assert.doesNotMatch(app,/Use device location online|requestBackgroundPermissionsAsync|watchPositionAsync/);
});
