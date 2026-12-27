import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareDirectoryCandidates} from '../src/lib/services/directory-candidates.js';
import {createDirectoryReviewTemplate} from '../src/lib/services/directory-review.server.js';
import {prepareDirectoryIntakePreview,submitDirectoryIntakePreview,bindDirectoryIntakePanel} from '../src/lib/services/directory-intake-browser.js';
const actor='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const asOf='2026-12-27';
const file=v=>new File([JSON.stringify(v)],'synthetic.json',{type:'application/json'});
function docs(){
 const batch=prepareDirectoryCandidates([{name:'Synthetic clinic',category:'veterinary-clinic',city:'Chennai',state:'Tamil Nadu',businessPhone:'+91 11111 11111',sourceUrl:'https://clinic.invalid/contact',sourceType:'business-website',checkedOn:asOf,publicContactConfirmed:true,reuseBasis:'business-authorised'}],{asOf});
 const review=createDirectoryReviewTemplate(batch);review.reviewerRef='TEST_STAFF';review.reviewedOn=asOf;
 const row=review.rows[0];row.decision='ready-for-staff-intake';row.checks=Object.fromEntries(Object.keys(row.checks).map(k=>[k,true]));row.duplicateDisposition='none';row.note='Synthetic review.';
 return {batch,review};
}
const input=(d=docs())=>({actorId:actor,requestId:id,row:1,batchFile:file(d.batch),reviewFile:file(d.review)});
const receipt=p=>({apiVersion:1,state:'recorded',requestId:p.requestId,row:p.row,batchFingerprint:p.batchFingerprint,candidateFingerprint:p.candidateFingerprint,savedAt:asOf+'T12:00:00Z',published:false,ownershipVerified:false,bookingEnabled:false});
const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
test('preview is local, locked to the selected original documents, with strict size and ready-row gates',async()=>{
 const d=docs(),p=await prepareDirectoryIntakePreview(input(d)),body=JSON.parse(p.body);
 assert.equal(body.expectedActor,actor);assert.equal(body.requestId,id);assert.equal(body.confirmed,true);assert.deepEqual(body.batch,d.batch);assert.deepEqual(body.review,d.review);assert.equal(p.summary[0],'Synthetic clinic');assert.ok(Object.isFrozen(p));
 for(const edit of [
 d=>d.review.rows[0].candidate.name='Changed',d=>d.review.rows[0].decision='hold',d=>d.review.rows[0].checks.sourceRights=false,d=>d.review.rows[0].duplicateDisposition='unresolved',d=>d.review.scope='private-reviewed-handoff'
 ]){const changed=docs();edit(changed);await assert.rejects(prepareDirectoryIntakePreview(input(changed)));}
 await assert.rejects(prepareDirectoryIntakePreview({...input(),row:2}));
 await assert.rejects(prepareDirectoryIntakePreview({...input(),requestId:'invalid'}));
 let reads=0;await assert.rejects(prepareDirectoryIntakePreview({...input(),batchFile:{size:512*1024+1,text:()=>{reads++;}}}),/limit/);assert.equal(reads,0);
});
test('submit uses only same-origin API and strict receipt; ambiguous responses never claim success or retry',async()=>{
 const p=await prepareDirectoryIntakePreview(input());let sends=0;
 const ok=await submitDirectoryIntakePreview(p,async(url,opts)=>{sends++;assert.equal(url,'/api/admin/service-directory-intake');assert.equal(opts.body,p.body);assert.equal(opts.credentials,'same-origin');assert.equal(opts.redirect,'error');return json(receipt(p));});
 assert.equal(ok.state,'recorded');assert.equal(sends,1);
 for(const response of [
 ()=>json({...receipt(p),bookingEnabled:true}),()=>json({...receipt(p),requestId:actor}),()=>json({...receipt(p),row:2}),()=>json({...receipt(p),candidateFingerprint:'0'.repeat(64)}),()=>json({apiVersion:1,state:'confirmation_required'},503),()=>{throw Error('Network response lost');}
 ]){let n=0;assert.equal((await submitDirectoryIntakePreview(p,async()=>{n++;return response();})).state,'uncertain');assert.equal(n,1);}
 assert.equal((await submitDirectoryIntakePreview(p,async()=>json({apiVersion:1,state:'conflict'},409))).state,'conflict');
 assert.equal((await submitDirectoryIntakePreview(p,async()=>json({apiVersion:1,state:'restricted'},403))).state,'rejected');
});
function panel(){
 const nodes=new Map(),q=selector=>{if(!nodes.has(selector))nodes.set(selector,{textContent:'',hidden:false,disabled:false,checked:false,value:'',handlers:{},addEventListener(k,fn){this.handlers[k]=fn;},focus(){}});return nodes.get(selector);};
 const node={dataset:{actor},querySelector:q};const i=input();q('[data-directory-id]').value=id;q('[data-directory-row]').value='1';q('[data-directory-batch]').files=[i.batchFile];q('[data-directory-review]').files=[i.reviewFile];
 return {node,q,click:k=>q(k).handlers.click(),check:()=>{q('[data-directory-check]').checked=true;q('[data-directory-check]').handlers.change();}};
}
test('staff panel requires explicit confirmation and retains exact request after uncertainty; success clears private preview',async()=>{
 const h=panel(),bodies=[];let resolve;
 bindDirectoryIntakePanel(h.node,{send:async(_,opts)=>{bodies.push(opts.body);return new Promise(r=>{resolve=r;});}});
 await h.click('[data-directory-preview]');assert.equal(bodies.length,0);assert.match(h.q('[data-directory-details]').textContent,/Synthetic clinic/);assert.equal(h.q('[data-directory-confirm]').disabled,true);
 await h.click('[data-directory-confirm]');assert.equal(bodies.length,0);
 await h.click('[data-directory-cancel]');assert.equal(h.q('[data-directory-details]').textContent,'');assert.equal(bodies.length,0);
 await h.click('[data-directory-preview]');h.check();const first=h.click('[data-directory-confirm]');
 await h.click('[data-directory-confirm]');assert.equal(bodies.length,1);resolve(json({apiVersion:1,state:'confirmation_required'},503));await first;
 assert.equal(h.q('[data-directory-fields]').disabled,true);assert.equal(h.q('[data-directory-cancel]').hidden,true);assert.equal(h.q('[data-directory-new]').hidden,true);
 assert.match(h.q('[data-directory-status]').textContent,/not confirmed/);assert.equal(h.q('[data-directory-confirm]').disabled,true);
 h.q('[data-directory-id]').value=actor;h.check();const replay=h.click('[data-directory-confirm]');assert.equal(bodies[0],bodies[1]);
 const p=await prepareDirectoryIntakePreview(input());resolve(json(receipt(p)));await replay;
 assert.match(h.q('[data-directory-status]').textContent,/confirmed and read back/);assert.equal(h.q('[data-directory-details]').textContent,'');assert.equal(h.q('[data-directory-note]').textContent,'');assert.equal(h.q('[data-directory-new]').hidden,false);
});
test('actual admin page gates access, avoids unconfirmed form submission, and dashboard link is Test-only',()=>{
 const page=readFileSync(new URL('../src/pages/admin/service-directory-intake.astro',import.meta.url),'utf8'),dashboard=readFileSync(new URL('../src/pages/admin/index.astro',import.meta.url),'utf8');
 assert.match(page,/directoryIntakeEnabled\(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DIRECTORY_INTAKE\)/);
 assert.match(page,/app_metadata\?\.vetit_admin===true/);assert.match(page,/private, no-store/);
 assert.match(page,/type="button"[^>]*data-directory-confirm disabled/);assert.doesNotMatch(page,/<form\b/);assert.match(page,/bindDirectoryIntakePanel\(panel\)/);
 assert.match(dashboard,/vetit_admin===true&&directoryIntakeEnabled[^\n]+href="\/admin\/service-directory-intake"/);
});
