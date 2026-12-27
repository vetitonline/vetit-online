import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handleDirectoryClaim,directoryClaimsEnabled} from '../src/lib/services/directory-claims.server.js';
import {requestDirectoryClaim} from '../src/lib/services/directory-claims-client.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),claim=id(2),business=id(3),other=id(4),intake=id(5),decision=id(6),evidence=id(7);
const origin='https://test.invalid',token='synthetic.header.signature';
const acceptedAt='2026-12-27T12:00:00Z',expiresAt='2027-01-10T12:00:00Z',decidedAt='2026-12-27T13:00:00Z';
const owner={state:'authenticated',user:{id:actor,app_metadata:{}}},admin={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
const accept={action:'accept',expectedActor:actor,claimId:claim,businessId:business,confirmed:true};
const read={action:'read',expectedActor:actor,claimId:claim,businessId:business};
const offer={action:'offer',expectedActor:actor,claimId:claim,businessId:business,intakeId:intake,claimantId:other,confirmed:true};
const decide={action:'decide',expectedActor:actor,claimId:claim,decisionId:decision,outcome:'associated',reason:'ownership-confirmed',evidenceRef:evidence,ownershipChecked:true,identityChecked:true,conflictsChecked:true,confirmed:true};
const item=(status='awaiting-review')=>({scope:'private-claim-coordination',claimId:claim,businessId:business,status,expiresAt,
 acceptedAt:['offered','expired'].includes(status)?null:acceptedAt,decidedAt:['associated','rejected'].includes(status)?decidedAt:null,published:false,providerVerified:false,bookingEnabled:false,feesActivated:false});
function harness({mode='owner',enabled=true,auth=[mode==='owner'?owner:admin,mode==='owner'?owner:admin],status='awaiting-review',first,second}={}){
 let checks=0;const calls=[];
 const config={mode,enabled,authenticate:async()=>auth[checks++],invoke:async(a,name,args)=>{
  calls.push({name,args,a});return calls.length===1&&first?first():calls.length===2&&second?second():{data:{state:'available',item:item(status)},error:null};
 }};
 const run=async(command,headers={},suffix='')=>{
  const request=new Request(origin+(mode==='admin'?'/api/admin/service-directory-claim':'/api/seller/directory-claim')+suffix,{method:'POST',headers:{origin,'x-vetit-expected-user':actor,'content-type':'application/json',...headers},body:JSON.stringify(command)});
  const response=await handleDirectoryClaim(request,config);return {response,body:await response.json()};
 };
 return {run,calls,config,checks:()=>checks};
}
test('owner, offer and independent decision use exact RPC arguments and a fresh matching readback',async()=>{
 for(const [mode,command,status,name,args] of [
  ['owner',accept,'awaiting-review','vetit_accept_directory_claim',{p_expected_actor:actor,p_claim:claim,p_business:business,p_confirmed:true}],
  ['admin',offer,'offered','vetit_admin_offer_directory_claim',{p_expected_actor:actor,p_claim:claim,p_business:business,p_intake:intake,p_claimant:other,p_confirmed:true}],
  ['admin',decide,'associated','vetit_admin_decide_directory_claim',{p_expected_actor:actor,p_claim:claim,p_decision:decision,p_outcome:'associated',p_reason:'ownership-confirmed',p_evidence:evidence,p_ownership:true,p_identity:true,p_conflicts:true,p_confirmed:true}]
 ]){
  const h=harness({mode,status}),{response,body}=await h.run(command);
  assert.equal(response.status,200);assert.deepEqual(body.item,item(status));assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(h.checks(),2);
  assert.deepEqual(h.calls.map(c=>[c.name,c.args]),[[name,args],['vetit_directory_claim',{p_claim:claim}]]);
 }
 const h=harness();assert.equal((await h.run(read)).response.status,200);assert.equal(h.calls.length,1);
});
test('disabled, wrong actor, role, cross-site, native admin, query and forged commands never invoke RPC',async()=>{
 assert.equal(directoryClaimsEnabled(TEST_SUPABASE_ORIGIN,'true'),true);assert.equal(directoryClaimsEnabled('https://live.invalid','true'),false);
 for(const [h,command,headers,suffix,expected] of [
  [harness({enabled:false}),accept,{},'',404],
  [harness(),accept,{origin:'https://else.invalid'},'',403],
  [harness(),accept,{'sec-fetch-site':'cross-site',authorization:'Bearer '+token},'',403],
  [harness(),accept,{'x-vetit-expected-user':other},'',403],
  [harness(),{...accept,expectedActor:other},{},'',403],
  [harness(),accept,{},'?claimId='+claim,400],
  [harness(),{...accept,published:true},{},'',400],
  [harness(),{...accept,confirmed:false},{},'',400],
  [harness(),offer,{},'',400],
  [harness({auth:[admin]}),read,{authorization:'Bearer '+token},'',403],
  [harness({mode:'admin',auth:[owner]}),offer,{},'',403],
  [harness({mode:'admin'}),offer,{authorization:'Bearer '+token},'',403],
  [harness({mode:'admin'}),{...decide,conflictsChecked:false},{},'',400],
  [harness({mode:'admin'}),{...offer,claimantId:actor},{},'',400]
 ]){assert.equal((await h.run(command,headers,suffix)).response.status,expected);assert.equal(h.calls.length,0);}
});
test('no false success after backend error, changed account, unsafe receipt or mismatching readback',async()=>{
 for(const h of [
  harness({first:()=>({error:{message:'Private database error'}})}),
  harness({first:()=>({data:{state:'available',item:{...item(),bookingEnabled:true}}})}),
  harness({first:()=>({data:{state:'available',item:{...item(),businessId:other}}})}),
  harness({first:()=>({data:{state:'available',item:{...item(),privateEvidence:'hidden'}}})}),
  harness({auth:[owner,{...owner,user:{id:other,app_metadata:{}}}]}),
  harness({second:()=>({data:{state:'available',item:item('associated')}})})
 ]){const {response,body}=await h.run(accept);assert.equal(response.status,503);assert.equal(body.state,'confirmation_required');assert.equal(body.claimId,claim);assert.equal(h.calls.filter(c=>c.name==='vetit_accept_directory_claim').length,1);assert.doesNotMatch(JSON.stringify(body),/Private database|hidden/);}
 const h=harness({first:()=>({data:{state:'conflict'}})});assert.equal((await h.run(accept)).response.status,409);assert.equal(h.calls.length,1);
});
test('native owner and browser admin clients reach the same handler contract with no elevated bearer or automatic retries',async()=>{
 const h=harness(),native=await requestDirectoryClaim({command:accept,apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,fetchImpl:async(url,init)=>{
  assert.equal(url,origin+'/api/seller/directory-claim');assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.headers.authorization,'Bearer '+token);
  return handleDirectoryClaim(new Request(url,init),h.config);
 }});
 assert.deepEqual(native,item());
 const a=harness({mode:'admin',status:'offered'});assert.deepEqual(await requestDirectoryClaim({mode:'admin',command:offer,fetchImpl:async(url,init)=>{
  assert.equal(url,'/api/admin/service-directory-claim');assert.equal(init.credentials,'same-origin');assert.equal(init.headers.authorization,undefined);
  return handleDirectoryClaim(new Request(origin+url,{...init,headers:{...init.headers,origin}}),a.config);
 }}),item('offered'));
 let calls=0;const send=async()=>{calls++;throw Error('lost');};
 await assert.rejects(requestDirectoryClaim({mode:'admin',command:offer,apiBaseUrl:origin,testApiOrigin:origin,accessToken:token,fetchImpl:send}));assert.equal(calls,0);
 await assert.rejects(requestDirectoryClaim({command:accept,apiBaseUrl:'https://vetit.online',testApiOrigin:'https://vetit.online',accessToken:token,fetchImpl:send}));assert.equal(calls,0);
 await assert.rejects(requestDirectoryClaim({command:accept,fetchImpl:send}),e=>e.state==='confirmation_required');assert.equal(calls,1);
});
test('real routes and isolated native gateway expose only the owner POST path',()=>{
 const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const adminRoute=source('src/pages/api/admin/service-directory-claim.ts'),sellerRoute=source('src/pages/api/seller/directory-claim.ts'),gateway=source('src/lib/api/native-test-boundary.ts');
 assert.match(adminRoute,/mode:'admin'/);assert.match(sellerRoute,/mode:'owner'/);
 for(const route of [adminRoute,sellerRoute]){assert.match(route,/VETIT_TEST_DIRECTORY_CLAIMS/);assert.match(route,/authenticateApiRequest/);assert.doesNotMatch(route,/export const GET/);}
 assert.match(gateway,/\['\/api\/seller\/directory-claim',\['POST'\]\]/);assert.doesNotMatch(gateway,/\['\/api\/admin\/service-directory-claim'/);assert.match(gateway,/path==='\/api\/seller\/directory-claim'&&url.search/);
});
