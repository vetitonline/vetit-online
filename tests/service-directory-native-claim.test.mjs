import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNativeDirectoryClaim,nativeDirectoryClaimsEnabled} from '../mobile/src/directory-claim.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {handleDirectoryClaim} from '../src/lib/services/directory-claims.server.js';
import {requestDirectoryClaim} from '../src/lib/services/directory-claims-client.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),claim=id(2),business=id(3),other=id(4),origin='https://test.invalid',token='synthetic.header.signature';
const receipt=(status='offered')=>({scope:'private-claim-coordination',claimId:claim,businessId:business,status,expiresAt:'2027-01-10T12:00:00Z',acceptedAt:status==='offered'?null:'2026-12-27T12:00:00Z',decidedAt:null,published:false,providerVerified:false,bookingEnabled:false,feesActivated:false});
function session(){
 let current=actor;const listeners=new Set();
 return {snapshot:()=>current?{userId:current,reviewerHint:false}:null,getSession:async()=>({userId:current,accessToken:token}),subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},change:id=>{current=id;for(const fn of listeners)fn(current?{userId:current}:null);},count:()=>listeners.size};
}
const options=(s,extra={})=>({session:s,actorId:actor,businessId:business,apiBaseUrl:origin,testApiOrigin:origin,render:()=>{},...extra});
test('native claim workspace is opt-in for a committed Test bundle only',()=>{
 assert.equal(nativeDirectoryClaimsEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 for(const input of [[TEST_SUPABASE_ORIGIN,'false','a'.repeat(40)],[TEST_SUPABASE_ORIGIN,'true',null],['https://vetit.online','true','a'.repeat(40)],[TEST_SUPABASE_ORIGIN,'true','short']])assert.equal(nativeDirectoryClaimsEnabled(...input),false);
 assert.throws(()=>createNativeDirectoryClaim(options(session(),{apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online'})));
});
test('native owner review connects to actual shared request and API handler, requires one explicit write and independent readback',async()=>{
 const s=session(),calls=[];let item=receipt();
 const h={enabled:true,mode:'owner',authenticate:async()=>({state:'authenticated',user:{id:actor,app_metadata:{}}}),invoke:async(_a,name,args)=>{
  calls.push({name,args});if(name==='vetit_accept_directory_claim')item=receipt('awaiting-review');return {data:{state:'available',item},error:null};
 }};
 const sends=[];
 const controller=createNativeDirectoryClaim(options(s,{request:opts=>requestDirectoryClaim({...opts,fetchImpl:async(url,init)=>{
  sends.push({url,init});assert.equal(url,origin+'/api/seller/directory-claim');assert.equal(init.credentials,'omit');assert.equal(init.headers.authorization,'Bearer '+token);
  return handleDirectoryClaim(new Request(url,init),h);
 }})}));
 try{
  assert.equal(controller.prepare(claim),false);assert.equal(sends.length,0);
  await controller.read(claim);assert.equal(controller.snapshot().receipt.status,'offered');assert.equal(controller.prepare(other),false);
  assert.equal(controller.prepare(claim),true);assert.equal(sends.length,1);
  await Promise.all([controller.confirm(),controller.confirm()]);
  assert.equal(controller.snapshot().phase,'confirmed');assert.equal(controller.snapshot().receipt.status,'awaiting-review');assert.equal(sends.length,2);
  assert.deepEqual(calls.map(c=>c.name),['vetit_directory_claim','vetit_accept_directory_claim','vetit_directory_claim']);
  assert.deepEqual(calls[1].args,{p_expected_actor:actor,p_claim:claim,p_business:business,p_confirmed:true});
 }finally{controller.dispose();}assert.equal(s.count(),0);
});
test('uncertainty retains the same command, account changes and background suppress all late responses',async()=>{
 const s=session();let writes=0,release,signal;const calls=[];
 const c=createNativeDirectoryClaim(options(s,{request:async opts=>{calls.push(opts.command);if(opts.command.action==='read')return receipt();if(++writes===1)throw Error('lost');signal=opts.signal;return new Promise(r=>release=r);}}));
 await c.read(claim);assert.equal(c.prepare(claim),true);await c.confirm();assert.equal(c.snapshot().phase,'uncertain');assert.equal(c.reset(),false);assert.equal(c.prepare(other),false);
 const pending=c.confirm();await new Promise(r=>setImmediate(r));assert.equal(writes,2);assert.deepEqual(calls[1],calls[2]);s.change(other);assert.equal(signal.aborted,true);release(receipt('awaiting-review'));await pending;
 assert.equal(c.snapshot().phase,'signin');assert.equal(c.snapshot().receipt,null);s.change(actor);assert.equal(c.snapshot().phase,'idle');assert.equal(writes,2);
 await c.read(claim);c.pause();assert.equal(c.snapshot().phase,'paused');assert.equal(c.snapshot().receipt,null);c.resume();assert.equal(c.snapshot().phase,'idle');assert.equal(writes,2);c.dispose();
});
test('fresh native session mismatch prevents any request despite matching initial snapshot',async()=>{
 const s=session();s.getSession=async()=>({userId:other,accessToken:token});let sends=0;
 const c=createNativeDirectoryClaim(options(s,{request:async()=>{sends++;return receipt();}}));await c.read(claim);assert.equal(sends,0);assert.equal(c.snapshot().phase,'error');c.dispose();
});
test('real provider and account components use feature gate, actual seller business and same native panel',()=>{
 const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const account=source('mobile/src/NativeAccount.tsx'),provider=source('mobile/src/NativeProviderSetup.tsx'),screen=source('mobile/src/NativeDirectoryClaim.tsx');
 assert.match(account,/nativeDirectoryClaimsEnabled\(process.env.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process.env.EXPO_PUBLIC_VETIT_TEST_DIRECTORY_CLAIMS,testBuildRevision\)/);
 assert.match(provider,/directoryClaims&&actor&&ready\?\.business&&<NativeDirectoryClaim[^\n]+businessId=\{ready.business.id\}/);
 assert.match(screen,/controller.pause\(\)/);assert.match(screen,/controller.resume\(\)/);assert.match(screen,/host.current\?\.confirm\(\)/);assert.doesNotMatch(screen,/Linking|openWeb|AsyncStorage/);
});
