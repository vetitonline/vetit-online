import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handleDirectoryRelease,directoryReleaseEnabled} from '../src/lib/services/directory-release.server.js';
import {requestDirectoryRelease,bindDirectoryReleasePanel} from '../src/lib/services/directory-release-browser.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),actor=id(1),intake=id(2),issuer=id(3),requestId=id(4),publicId=id(5),evidence=id(6),withdrawal=id(7),other=id(8),fingerprint='a'.repeat(64),origin='https://test.invalid';
const candidate={name:'Synthetic clinic',category:'veterinary-clinic',city:'Chennai',state:'Tamil Nadu',countryCode:'IN',businessPhone:'+911111111111',website:'https://example.org/clinic',sourceUrl:'https://example.org/contact',sourceType:'business-website',checkedOn:'2026-12-28',reuseBasis:'business-authorised'};
const raw={scope:'private-intake-only',requestId:intake,savedBy:issuer,batchFingerprint:'b'.repeat(64),rowNumber:1,candidateFingerprint:fingerprint,candidate,savedAt:'2026-12-28T12:00:00Z',published:false,ownershipVerified:false,bookingEnabled:false};
const item=(status='released')=>({scope:'contact-only-release',publicId,intakeId:intake,releaseRequestId:requestId,status,checkedOn:'2026-12-28',expiresAt:'2027-03-28T12:00:00Z',withdrawnAt:status==='withdrawn'?'2026-12-28T13:00:00Z':null,withdrawalRequestId:status==='withdrawn'?withdrawal:null,providerVerified:false,bookingEnabled:false,feesActivated:false});
const release={action:'release',expectedActor:actor,intakeId:intake,expectedFingerprint:fingerprint,requestId,evidenceRef:evidence,checkedOn:'2026-12-28',sourceRights:true,contactCurrent:true,publicContact:true,removalReady:true,confirmed:true};
const withdraw={action:'withdraw',expectedActor:actor,publicId,expectedReleaseRequestId:requestId,requestId:withdrawal,evidenceRef:evidence,reason:'owner-request',confirmed:true};
const admin={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
function harness({enabled=true,auth=[admin,admin],rawItem=raw,firstItem=item(),writeItem,readItem,writeError}={}){
 let checks=0,written=false;const calls=[];
 const config={enabled,authenticate:async()=>auth[checks++],invoke:async(a,name,args)=>{
  calls.push({name,args,a});
  if(name==='vetit_admin_directory_intake')return{data:{state:'available',item:rawItem},error:null};
  if(name==='vetit_admin_directory_contact_release')return{data:{state:'available',item:written?(readItem??writeItem??item()):firstItem},error:null};
  written=true;return writeError?{data:null,error:writeError}:{data:{state:'available',item:writeItem??item()},error:null};
 }};
 const run=async(cmd,headers={},suffix='')=>{const request=new Request(origin+'/api/admin/service-directory-release'+suffix,{method:'POST',headers:{origin,'content-type':'application/json','x-vetit-expected-user':actor,...headers},body:JSON.stringify(cmd)});const response=await handleDirectoryRelease(request,config);return{response,body:await response.json()};};
 return {run,calls,config,checks:()=>checks};
}
test('staff release previews exact intake and verifies write with fresh independent readback; withdrawal uses exact release reference',async()=>{
 const inspect=harness();const {body}=await inspect.run({action:'inspect-intake',expectedActor:actor,intakeId:intake});
 assert.equal(body.item.candidate.name,candidate.name);assert.equal(body.item.candidateFingerprint,fingerprint);assert.equal(inspect.calls.length,1);
 const r=harness(),saved=await r.run(release);assert.equal(saved.response.status,200);assert.deepEqual(saved.body.item,item());assert.equal(saved.response.headers.get('cache-control'),'private, no-store');assert.equal(r.checks(),2);
 assert.deepEqual(r.calls.map(c=>c.name),['vetit_admin_directory_intake','vetit_admin_release_directory_contact','vetit_admin_directory_contact_release']);
 assert.deepEqual(r.calls[1].args,{p_expected_actor:actor,p_request:requestId,p_intake:intake,p_evidence:evidence,p_checked_on:'2026-12-28',p_source_rights:true,p_contact_current:true,p_public_contact:true,p_removal_ready:true,p_confirmed:true});
 const w=harness({writeItem:item('withdrawn')});assert.equal((await w.run(withdraw)).body.item.status,'withdrawn');assert.deepEqual(w.calls.map(c=>c.name),['vetit_admin_directory_contact_release','vetit_admin_withdraw_directory_contact','vetit_admin_directory_contact_release']);
 assert.deepEqual(w.calls[1].args,{p_expected_actor:actor,p_request:withdrawal,p_public:publicId,p_reason:'owner-request',p_evidence:evidence,p_confirmed:true});
});
test('disabled, non-admin, actor mismatch, bearer, cross-origin and invalid command deny before RPC',async()=>{
 assert.equal(directoryReleaseEnabled(TEST_SUPABASE_ORIGIN,'true'),true);assert.equal(directoryReleaseEnabled('https://live.invalid','true'),false);
 for(const [h,cmd,headers,suffix,status] of [
  [harness({enabled:false}),release,{},'',404],[harness({auth:[{state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:'true'}}}]}),release,{},'',403],
  [harness(),release,{authorization:'Bearer synthetic'},'',403],[harness(),release,{origin:'https://other.invalid'},'',403],
  [harness(),release,{'x-vetit-expected-user':other},'',403],[harness(),{...release,expectedActor:other},{},'',403],
  [harness(),release,{},'?publicId='+publicId,400],[harness(),{...release,sourceRights:false},{},'',400],[harness(),{...release,removalReady:false},{},'',400],
  [harness(),{...release,bookingEnabled:true},{},'',400],[harness(),{...withdraw,reason:'other'},{},'',400]
 ]){assert.equal((await h.run(cmd,headers,suffix)).response.status,status);assert.equal(h.calls.length,0);}
});
test('independent intake actor, changed fingerprint, unsafe contact and mismatched withdrawal are rejected before mutation',async()=>{
 for(const [h,cmd,status] of [
  [harness({rawItem:{...raw,savedBy:actor}}),release,403],
  [harness(),{...release,expectedFingerprint:'c'.repeat(64)},400],
  [harness({rawItem:{...raw,candidate:{...candidate,website:'https://127.0.0.1/'}}}),release,400],
  [harness(),{...withdraw,expectedReleaseRequestId:other},409]
 ]){assert.equal((await h.run(cmd)).response.status,status);assert.equal(h.calls.length,1);}
});
test('ambiguous write and changed readback never claim success; exact replay does not restore withdrawal',async()=>{
 for(const h of [
  harness({writeError:{message:'Private database failure'}}),
  harness({writeItem:{...item(),bookingEnabled:true}}),
  harness({auth:[admin,{...admin,user:{id:other,app_metadata:{vetit_admin:true}}}]}),
  harness({readItem:item('withdrawn')})
 ]){const {response,body}=await h.run(release);assert.equal(response.status,503);assert.equal(body.state,'confirmation_required');assert.equal(body.requestId,requestId);assert.equal(h.calls.filter(c=>c.name==='vetit_admin_release_directory_contact').length,1);assert.doesNotMatch(JSON.stringify(body),/Private database failure/);}
 const r=harness({writeItem:item('withdrawn')});assert.equal((await r.run(release)).body.item.status,'withdrawn');
});
test('actual staff browser flow locks exact references on lost response and requires deliberate read and confirmation',async()=>{
 const nodes=new Map(),q=k=>{if(!nodes.has(k))nodes.set(k,{value:'',checked:false,textContent:'',disabled:false,hidden:false,handlers:{},addEventListener(e,fn){this.handlers[e]=fn;},focus(){}});return nodes.get(k);};
 const panel={dataset:{action:'release',actor},querySelector:q};
 for(const [k,v] of Object.entries(release)){const n=q('[data-field="'+k+'"]');if(typeof v==='boolean')n.checked=v;else n.value=v;}
 const calls=[];let writes=0;const h=harness();
 bindDirectoryReleasePanel(panel,{send:async command=>{calls.push(command);if(command.action==='release'&&++writes===1)throw Error('lost');return requestDirectoryRelease(command,async(url,init)=>handleDirectoryRelease(new Request(origin+url,{...init,headers:{...init.headers,origin}}),{...h.config,authenticate:async()=>admin}));}});
 q('[data-release-prepare]').handlers.click();assert.equal(calls.length,0);
 await q('[data-release-inspect]').handlers.click();assert.match(q('[data-release-details]').textContent,/Synthetic clinic/);
 q('[data-release-prepare]').handlers.click();assert.equal(q('[data-release-fields]').disabled,true);assert.equal(calls.length,1);
 await q('[data-release-confirm]').handlers.click();assert.equal(q('[data-release-cancel]').hidden,true);assert.match(q('[data-release-status]').textContent,/not confirmed/);
 q('[data-field="requestId"]').value=other;await q('[data-release-confirm]').handlers.click();assert.deepEqual(calls[1],calls[2]);assert.match(q('[data-release-status]').textContent,/Confirmed and read back/);assert.equal(q('[data-release-next]').hidden,false);
});
test('staff page and route are Test gated and link from private intake, without public or native release route',()=>{
 const src=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8'),page=src('src/pages/admin/service-directory-release.astro'),route=src('src/pages/api/admin/service-directory-release.ts');
 assert.match(page,/app_metadata\?\.vetit_admin===true/);assert.match(page,/private, no-store/);assert.match(page,/bindDirectoryReleasePanel/);assert.doesNotMatch(page,/<form\b/);
 assert.match(route,/VETIT_TEST_DIRECTORY_RELEASE/);assert.doesNotMatch(route,/export const GET/);assert.match(src('src/pages/admin/service-directory-intake.astro'),/directoryReleaseEnabled[^\n]+href="\/admin\/service-directory-release"/);
});
