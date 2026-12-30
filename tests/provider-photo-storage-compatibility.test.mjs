import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const base='supabase/test-project/development/';
const photo=read(base+'provider-service-photos-scoped-v2.proposal.sql');
const old=read(base+'provider-service-photos-v1.proposal.sql');
const frozen=read('supabase/test-project/releases/vetit-test-20261021-r1/supabase/migrations/20261021133635_vetit_test_11_vetit_service_storage_boundaries.sql');
function statement(source,name){
 const start=source.indexOf('alter policy '+name+' on storage.objects');assert.ok(start>=0,name);
 return source.slice(start,source.indexOf(';',start)+1);
}
function definition(source,name){
 const index=source.search(new RegExp('create (?:or replace )?function '+name.replaceAll('.','\\.')+'\\(','i'));assert.ok(index>=0,name);
 return source.slice(index,source.indexOf('$$;',source.indexOf('as $$',index)+5)+3);
}
test('both service insert layers require the same sole-owner private reservation, preserving the exact product and other-bucket branch',()=>{
 const name='"vetit listing image insert boundary"';
 const expected=statement(frozen,name).replace("or (bucket_id='listing-images' and public.can_write_service_image(name) and exists(select 1 from public.listing_images i where i.storage_object_path=storage.objects.name and i.visibility_status='visible'))","or (bucket_id='listing-images' and public.can_upload_provider_service_photo_v1(name))");
 assert.equal(statement(photo,name),expected);
 assert.match(statement(photo,'vetit_service_image_insert'),/bucket_id='listing-images' and public.can_upload_provider_service_photo_v1\(name\)/);
});
test('client service deletion is disabled at permissive and restrictive layers, without altering product delete or read/overwrite protections',()=>{
 const name='"vetit listing image delete boundary"';
 assert.equal(statement(photo,name),statement(frozen,name).replace("or (bucket_id='listing-images' and public.can_write_service_image(name))",''));
 assert.equal(statement(photo,'vetit_service_image_delete'),'alter policy vetit_service_image_delete on storage.objects using (false);');
 assert.doesNotMatch(photo,/alter policy "vetit listing image (?:select|update) boundary"|alter policy vetit_service_image_select|alter policy "seller (?:removes|uploads)/);
});
test('exact seven write policy identities and expression digests are checked before photo DDL',()=>{
 const p=photo.match(/do \$storage_preflight\$([\s\S]+?)end;\$storage_preflight\$;/)[1];
 assert.match(p,/relrowsecurity/);assert.match(p,/p.oid is null/);assert.match(p,/polpermissive is distinct/);assert.match(p,/polcmd::text is distinct/);assert.match(p,/role[s]?\)|p.polroles/);
 assert.equal([...p.matchAll(/ARRAY\['authenticated'\]::text\[\],'[a-f0-9]{64}','[a-f0-9]{64}'/g)].length,7);
 assert.ok(photo.indexOf('end;$storage_preflight$;')<photo.indexOf('create or replace function vetit_provider_services.photo_snapshot'));
});
test('the shared photo read and revision-aware reservation API and owner predicate are unchanged',()=>{
 for(const name of ['vetit_provider_services.photo_snapshot','vetit_provider_services.read_photos','vetit_provider_services.reserve_photo','public.read_provider_service_photos_v1','public.reserve_provider_service_photo_v1','public.can_upload_provider_service_photo_v1'])assert.equal(definition(photo,name),definition(old,name),name);
 const helper=definition(photo,'public.can_upload_provider_service_photo_v1');
 assert.match(helper,/auth.uid\(\) is not null/);assert.match(helper,/member_role='owner'/);assert.match(helper,/l.moderation_status='draft'/);assert.match(helper,/i.visibility_status='visible'/);assert.match(helper,/not exists\(select 1 from vetit_moderation.cases/);
 assert.match(photo,/revoke execute on function public.reserve_seller_service_image\(uuid,uuid,text\) from public,anon,authenticated,service_role/);
 assert.match(photo,/grant execute on function public.can_upload_provider_service_photo_v1\(text\) to authenticated/);
});
