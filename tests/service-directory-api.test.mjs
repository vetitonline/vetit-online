import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareDirectoryCandidates} from '../src/lib/services/directory-candidates.js';
import {createDirectoryReviewTemplate} from '../src/lib/services/directory-review.server.js';
import {directoryIntakeEnabled,handleDirectoryIntake} from '../src/lib/services/directory-intake.server.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const actor='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333';
const asOf='2026-12-27',origin='https://test.invalid',url=origin+'/api/admin/service-directory-intake';
const admin={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
const batch=prepareDirectoryCandidates([{name:'Synthetic clinic',category:'veterinary-clinic',city:'Chennai',state:'Tamil Nadu',businessPhone:'+91 11111 11111',sourceUrl:'https://clinic.invalid/contact',sourceType:'business-website',checkedOn:asOf,publicContactConfirmed:true,reuseBasis:'business-authorised'}],{asOf});
function input(){
 const review=createDirectoryReviewTemplate(batch);review.reviewerRef='TEST_STAFF';review.reviewedOn=asOf;
 const row=review.rows[0];row.decision='ready-for-staff-intake';row.checks=Object.fromEntries(Object.keys(row.checks).map(k=>[k,true]));row.duplicateDisposition='none';row.note='Synthetic review.';
 return {expectedActor:actor,requestId:id,row:1,batch:structuredClone(batch),review,confirmed:true};
}
function harness({enabled=true,auth=[admin,admin],saveEdit,readEdit}={}){
 const calls=[];let authCount=0,item;
 const options={enabled,authenticate:async()=>auth[authCount++],now:()=>new Date(asOf+'T12:00:00Z'),invoke:async(a,name,args)=>{
  calls.push({a,name,args});
  if(name==='vetit_admin_record_directory_intake'){
   item={scope:'private-intake-only',requestId:args.p_request_id,savedBy:args.p_expected_actor,batchFingerprint:args.p_batch,rowNumber:args.p_row,candidateFingerprint:args.p_fingerprint,candidate:args.p_candidate,savedAt:asOf+'T12:00:00Z',published:false,ownershipVerified:false,bookingEnabled:false};
   return saveEdit?saveEdit(structuredClone(item)):{data:{state:'recorded',item:structuredClone(item)},error:null};
  }
  return readEdit?readEdit(structuredClone(item)):{data:{state:'available',item:structuredClone(item)},error:null};
 }};
 return {calls,authCount:()=>authCount,run:async(payload=input(),headers={},method='POST')=>{const request=new Request(url,{method,headers:{origin,'content-type':'application/json',...headers},...(method==='POST'?{body:typeof payload==='string'?payload:JSON.stringify(payload)}:{})});const response=await handleDirectoryIntake(request,options);return {response,body:await response.json()};}};
}
test('private staff intake verifies exact write and readback, returns only a minimal receipt',async()=>{
 const h=harness(),{response,body}=await h.run();
 assert.equal(response.status,200);assert.equal(body.state,'recorded');assert.equal(body.requestId,id);assert.equal(body.published,false);assert.equal(body.ownershipVerified,false);assert.equal(body.bookingEnabled,false);
 assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(h.authCount(),2);
 assert.deepEqual(h.calls.map(c=>c.name),['vetit_admin_record_directory_intake','vetit_admin_directory_intake']);
 assert.equal(h.calls[0].args.p_expected_actor,actor);assert.equal(h.calls[0].args.p_candidate.businessPhone,'+911111111111');assert.equal(Object.keys(h.calls[0].args.p_candidate).length,11);
 assert.doesNotMatch(JSON.stringify(body),/Synthetic clinic|1111111111|clinic.invalid|TEST_STAFF/);
});
test('staff intake fails closed when disabled, wrong origin, bearer, missing role or actor mismatch',async()=>{
 assert.equal(directoryIntakeEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const [u,f] of [[TEST_SUPABASE_ORIGIN,'false'],['https://production.invalid','true'],[TEST_SUPABASE_ORIGIN+'/', 'true']])assert.equal(directoryIntakeEnabled(u,f),false);
 const variants=[
  [harness({enabled:false}),input(),{},404],
  [harness(),input(),{origin:'https://other.invalid'},403],
  [harness(),input(),{'sec-fetch-site':'cross-site'},403],
  [harness(),input(),{authorization:'Bearer synthetic'},403],
  [harness({auth:[{state:'unauthenticated'}]}),input(),{},401],
  [harness({auth:[{state:'unavailable'}]}),input(),{},503],
  [harness({auth:[{state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:'true'},user_metadata:{vetit_admin:true}}}]}),input(),{},403],
  [harness(),{...input(),expectedActor:other},{},403],
 ];
 for(const [h,p,headers,status] of variants){assert.equal((await h.run(p,headers)).response.status,status);assert.equal(h.calls.length,0);}
});
test('rejects forged review, non-ready row, unconfirmed or oversized inputs before write',async()=>{
 for(const change of [p=>p.review.rows[0].candidate.name='Tampered',p=>p.review.rows[0].decision='hold',p=>p.review.rows[0].checks.sourceRights=false,p=>p.confirmed=false,p=>p.row=2,p=>p.review={scope:'private-reviewed-handoff'},p=>p.extra=true]){
  const p=input();change(p);const h=harness();assert.equal((await h.run(p)).response.status,400);assert.equal(h.calls.length,0);
 }
 const h=harness();assert.equal((await h.run(' '.repeat(512*1024+1))).response.status,413);assert.equal(h.calls.length,0);
});
test('uncertain or mismatched writes/readbacks never claim success or automatically retry',async()=>{
 for(const h of [
  harness({saveEdit:()=>({error:{message:'private failure'},data:null})}),
  harness({saveEdit:item=>({data:{state:'recorded',item:{...item,bookingEnabled:true}}})}),
  harness({auth:[admin,{...admin,user:{...admin.user,id:other}}]}),
  harness({readEdit:item=>({data:{state:'available',item:{...item,candidate:{...item.candidate,name:'Changed'}}}})}),
  harness({readEdit:item=>({data:{state:'available',item:{...item,savedAt:asOf+'T13:00:00Z'}}})})
 ]){
  const {response,body}=await h.run();assert.equal(response.status,503);assert.equal(body.state,'confirmation_required');assert.equal(body.requestId,id);assert.equal(h.calls.filter(c=>c.name==='vetit_admin_record_directory_intake').length,1);assert.doesNotMatch(JSON.stringify(body),/private failure|Synthetic/);
 }
 const conflict=harness({saveEdit:()=>({data:{state:'conflict'}})});assert.equal((await conflict.run()).response.status,409);assert.equal(conflict.calls.length,1);
});
