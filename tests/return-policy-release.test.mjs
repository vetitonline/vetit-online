import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {returnPolicyReleaseEnabled,normalizeReturnPolicyPreview,reviewCheckoutReturnPolicies,validDisclosureText} from '../src/lib/commerce/return-policy-preview.js';
import {canReleasePolicy,normalizeReleaseWorkspace,submitReleaseForm} from '../src/lib/commerce/return-policy-release.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const variant=id(1),listing=id(2),actor=id(3),reviewer=id(4),revision=id(5),release=id(6),token='a'.repeat(64),hash='b'.repeat(64),text='Synthetic Test only: product issues can be reported.';
const auth={state:'authenticated',user:{id:actor,app_metadata:{vetit_admin:true}}};
const reviewerAuth={state:'authenticated',user:{id:reviewer,app_metadata:{vetit_admin:true,vetit_policy_release:true}}};
const empty={state:'available',variantId:variant,scope:{variantId:variant,title:'Synthetic item',sku:'SYNTHETIC'},scopeToken:token,revisionId:revision,candidateCurrent:true,canRelease:false,releaseCurrent:false,latest:null,decision:null,withdrawal:null};
const latest={release_id:release,variant_id:variant,release_no:1,revision_id:revision,locale:'en-IN',disclosure_text:text,disclosure_digest:hash,release_reference:'TEST-RELEASE',author_id:actor};
const staged={...empty,latest},approved={...staged,canRelease:true,releaseCurrent:true,decision:{release_id:release,reviewer_id:reviewer,decision:'released',approval_reference:'TEST-APPROVAL'}};
const fields={action:'stage',variantId:variant,releaseId:release,expectedActor:actor,confirmed:'yes',reference:'TEST-RELEASE',revisionId:revision,scopeToken:token,expectedReleaseId:'',locale:'en-IN',disclosureText:text};
const request=(data,origin='https://vetit.example')=>new Request('https://vetit.example/admin/return-policy-releases',{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(data)});
const reply=data=>({data,error:null});
test('exact Test gate and trusted separate release role; malformed disclosures fail closed',()=>{
 assert.equal(returnPolicyReleaseEnabled(TEST_SUPABASE_ORIGIN,'true'),true);assert.equal(returnPolicyReleaseEnabled(TEST_SUPABASE_ORIGIN,true),false);assert.equal(returnPolicyReleaseEnabled(TEST_SUPABASE_ORIGIN+'/','true'),false);
 assert.equal(canReleasePolicy(auth),false);assert.equal(canReleasePolicy(reviewerAuth),true);
 assert.equal(canReleasePolicy({...auth,user:{...auth.user,user_metadata:{vetit_policy_release:true}}}),false);
 for(const v of ['',null,' '.repeat(20),'a'.repeat(8193),'🐕'.repeat(2049),'x\u0000y','\ud800'])assert.equal(validDisclosureText(v),false);
 assert.equal(validDisclosureText('🐕\nSynthetic'),true);
});
test('only fully scoped current release data reaches the quote; missing or foreign data never creates consent',async()=>{
 const quote={state:'quote_only',checkoutEnabled:false,lines:[{listingId:listing,variantId:variant},{listingId:id(7)}]};
 const released={listingId:listing,variantId:variant,state:'released',releaseId:release,policyRevision:'RETURN-'+revision.toUpperCase(),locale:'en-IN',disclosureText:text,disclosureDigest:hash,staffId:actor,autoLimitMinor:999};
 const reviewed=await reviewCheckoutReturnPolicies(quote,async args=>{assert.deepEqual(args.p_lines,[{listing_id:listing,variant_id:variant}]);return reply({state:'available',rows:[released]});});
 assert.equal(reviewed.checkoutEnabled,false);assert.equal(reviewed.lines[0].returnPolicyPreview.disclosureText,text);assert.equal(reviewed.lines[0].returnPolicyPreview.staffId,undefined);assert.equal(reviewed.lines[0].returnPolicyPreview.autoLimitMinor,undefined);
 assert.equal(reviewed.lines[1].returnPolicyPreview.state,'review_required');
 for(const bad of [{...released,variantId:id(8)},{...released,disclosureDigest:'bad'},{...released,locale:'hi-IN'},{...released,disclosureText:' '}])assert.ok((await reviewCheckoutReturnPolicies(quote,async()=>reply({state:'available',rows:[bad]}))).lines.every(l=>l.returnPolicyPreview.state==='review_required'));
 assert.equal(normalizeReturnPolicyPreview(released,null).state,'review_required');
});
test('workspace rejects invented current status and same-actor approval',()=>{
 assert.equal(normalizeReleaseWorkspace(approved,variant),approved);
 assert.throws(()=>normalizeReleaseWorkspace({...staged,releaseCurrent:true},variant));
 assert.throws(()=>normalizeReleaseWorkspace({...approved,decision:{...approved.decision,reviewer_id:actor}},variant));
});
test('stage verifies exact actor, current revision, origin and durable wording',async()=>{
 let reads=0,writes=0;
 const read=async()=>reply(++reads===1?empty:staged);
 const write=async({p_command:c})=>{writes++;assert.equal(c.disclosureText,text);assert.equal(c.expectedReleaseId,null);assert.equal(c.confirmed,true);return reply({state:'staged',releaseId:release});};
 const result=await submitReleaseForm(request(fields),auth,true,r=>r.text(),read,write);assert.equal(result.status,303);
 for(const req of [request({...fields,expectedActor:reviewer}),request({...fields,disclosureText:''}),request(fields,'https://evil.example')])assert.ok((await submitReleaseForm(req,auth,true,r=>r.text(),read,write)).status>=400);
 assert.equal(writes,1);
});
test('only independent qualified reviewer can release; confirmation verifies exact durable decision',async()=>{
 const command={action:'release',variantId:variant,releaseId:release,expectedActor:reviewer,confirmed:'yes',reference:'TEST-APPROVAL',revisionId:revision,scopeToken:token,disclosureDigest:hash};
 let reads=0,writes=0;
 const read=async()=>reply(++reads===1?{...staged,canRelease:true}:approved);
 const write=async({p_command:c})=>{writes++;assert.equal(c.disclosureDigest,hash);return reply({state:'released',releaseId:release});};
 assert.equal((await submitReleaseForm(request(command),reviewerAuth,true,r=>r.text(),read,write)).status,303);
 assert.equal((await submitReleaseForm(request({...command,expectedActor:actor}),auth,true,r=>r.text(),read,write)).status,403);
 assert.equal(writes,1);
});
test('release SQL remains guarded, append-only and not an acceptance or financial API',()=>{
 const sql=readFileSync(new URL('../supabase/test-project/product-return-policy-releases.proposal.sql',import.meta.url),'utf8');
 assert.match(sql,/Disposable loopback marketplace database required/);assert.match(sql,/vetit_policy_release/);
 assert.match(sql,/nologin noinherit nobypassrls/);assert.doesNotMatch(sql,/\b(insert into|update|delete from) public\.(orders|payments|inventory_levels)/i);
 assert.doesNotMatch(sql,/grant (?:[^;]*,)?(?:update|delete) on vetit_return_policy/i);
});
