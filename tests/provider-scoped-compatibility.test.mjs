import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const path='supabase/test-project/development/';
export const frozen=read('supabase/test-project/releases/vetit-test-20261021-r1/supabase/migrations/20261021133637_vetit_test_12_business_scoped_moderation.sql');
export const review=read(path+'provider-service-review-scoped-v2.proposal.sql');
export const activation=read(path+'provider-activation-scoped-v2.proposal.sql');
const legacyReview=read(path+'provider-service-review-v1.proposal.sql');
const legacyActivation=read(path+'provider-activation-v1.proposal.sql');
export function definition(source,qualified){
 const start=source.search(new RegExp('create (?:or replace )?function '+qualified.replaceAll('.','\\.')+'\\(','i'));
 assert.ok(start>=0,qualified);
 const end=source.indexOf('$$;',source.indexOf('as $$',start)+5);
 assert.ok(end>start,qualified);
 return source.slice(start,end+3);
}
const body=def=>def.slice(def.indexOf('as $$')+5,def.lastIndexOf('$$;'));
const sha=text=>createHash('sha256').update(text.replaceAll('\r\n','\n')).digest('hex');
const guard='public.guard_seller_catalog_mutations';
test('scoped service review preserves the exact installed guard except two audited owner correction branches',()=>{
 const source=definition(frozen,guard),proposed=definition(review,guard);
 const correction=/        elsif old\.kind='service' and old\.moderation_status='rejected' and new\.moderation_status='draft'\n           and new\.moderated_by is null and new\.moderated_at is null\n           and vetit_provider_services\.is_correction_resume\(old\.business_id,old\.id\) then\n          null;\n/g;
 assert.equal([...proposed.matchAll(correction)].length,2);assert.equal(proposed.replace(correction,''),source);
 for(const key of ['new.id','new.business_id','parent_business_id'])assert.ok(proposed.includes("vetit_moderation.has_scope("+key+",'review')"));
 assert.doesNotMatch(proposed,/app_metadata|vetit_admin'\)/);
 assert.match(review,/is_correction_resume/);assert.match(legacyReview,/app_metadata/);
});
test('both replacements require expected predecessor function bodies before making any changes',()=>{
 for(const name of ['vetit_moderation.reviewer_eligible','vetit_moderation.has_scope','vetit_moderation.has_any_scope','vetit_moderation.require_scope','vetit_moderation.is_admin']){
  const hash=sha(body(definition(frozen,name)));for(const proposal of [review,activation])assert.ok(proposal.includes(hash),name);
 }
 assert.ok(review.includes(sha(body(definition(frozen,guard)))));
 assert.ok(activation.includes(sha(body(definition(review,guard)))));
 for(const proposal of [review,activation]){assert.ok(proposal.indexOf('do $scope_preflight$')<proposal.indexOf('end;$scope_preflight$;'));assert.match(proposal,/left join pg_catalog.pg_proc/);assert.match(proposal,/p.oid is null/);}
});
test('provider activation queue, case, decisions and publication guard are separately scoped and exclude self-review',()=>{
 assert.match(legacyActivation,/vetit_moderation\.is_admin\(\)/);
 assert.match(definition(frozen,'vetit_moderation.is_admin'),/select false/);
 assert.match(definition(activation,'vetit_provider_activation.require_reviewer'),/has_any_scope\(\)/);
 assert.match(definition(activation,'vetit_provider_activation.read_queue'),/has_scope\(r.business_id,'review'\).*not exists/);
 assert.match(definition(activation,'vetit_provider_activation.read_case'),/has_scope\(r0.business_id,'review'\).*not exists/);
 assert.match(definition(activation,'vetit_provider_activation.reviewer_case_view'),/has_scope\(r.business_id,'publish'\)/);
 const decision=definition(activation,'vetit_provider_activation.decide');
 assert.match(decision,/require_scope\(r.business_id,case when p_action='approve' then 'publish' else 'review' end\)/);
 assert.ok(decision.indexOf('require_scope(')<decision.indexOf('update vetit_provider_activation.requests'));
 assert.match(decision,/Self approval denied/);
 assert.match(definition(activation,'vetit_provider_activation.approved_transition'),/has_scope\(b,'publish'\).*exists/);
 assert.doesNotMatch(activation,/vetit_moderation\.is_admin\(\)\s+(?:and|then)/);
});
test('owner consent, trusted evidence, atomic review guards, existing public contracts and explicit grants are preserved',()=>{
 for(const name of ['owner_ok','owner_view','request_activation','attest','publication_guard','is_live','service_publication_guard'])assert.equal(definition(activation,'vetit_provider_activation.'+name),definition(legacyActivation,'vetit_provider_activation.'+name));
 for(const name of ['read_provider_activation_v1','request_provider_activation_v1','read_provider_activation_queue_v1','read_provider_activation_case_v1','decide_provider_activation_v1','attest_provider_activation_v1'])assert.equal(definition(activation,'public.'+name),definition(legacyActivation,'public.'+name));
 assert.match(activation,/revoke all on all functions in schema vetit_provider_activation from public,anon,authenticated,service_role/);
 assert.match(activation,/grant execute on function public.attest_provider_activation_v1\(uuid,text,text,text,text,timestamptz\) to service_role/);
});
