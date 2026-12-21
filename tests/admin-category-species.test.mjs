import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readCategorySpecies,addCategorySpecies} from '../src/lib/admin/category-species.js';
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,category=id(1),dog=id(2),cattle=id(3),inactive=id(4);
const revision='2026-12-21T09:00:00.123456+00:00';
const origin='https://test.vetit.example';
const post=(patch={},headers={})=>new Request(origin+'/admin/categories/species?id='+category,{method:'POST',headers:{origin,...headers},body:new URLSearchParams({species_id:cattle,updated_at:revision,...patch})});
function fixture({admin=true,state='draft',rpcError,receipt,links=[{species_id:dog},{species_id:inactive}],countOffset=0}={}){
 const calls=[];
 const tables={categories:[{id:category,name:'Animal care',kind:'product',moderation_status:state,updated_at:revision}],animal_species:[{id:dog,display_name:'Dog',is_active:true},{id:cattle,display_name:'Cattle',is_active:true},{id:inactive,display_name:'Old species',is_active:false}],category_species:links};
 const supabase={from(table){const data=tables[table];const q={select:()=>q,eq:()=>q,in:()=>q,order:()=>q,maybeSingle:async()=>({data:data[0]}),limit:async()=>({data,count:data.length+countOffset})};return q;},rpc:async(name,args)=>{calls.push({name,args});return rpcError?{error:{code:rpcError}}:{data:receipt??{categoryId:category,speciesId:cattle,state:'linked'}};}};
 return{auth:{state:'authenticated',user:{app_metadata:{vetit_admin:admin}},supabase},calls};
}
test('staff can see existing mappings and choose only currently active unmapped species',async()=>{
 const r=await readCategorySpecies(fixture().auth,category);assert.equal(r.status,200);
 assert.deepEqual(r.mapped.map(s=>s.id),[dog,inactive]);assert.deepEqual(r.available.map(s=>s.id),[cattle]);assert.equal(r.category.revision,revision);
});
test('scope checks deny non-admin and cross-origin requests before any RPC',async()=>{
 const f=fixture({admin:false});f.auth.user.user_metadata={vetit_admin:true};
 assert.equal((await readCategorySpecies(f.auth,category)).status,403);
 assert.equal((await addCategorySpecies(f.auth,category,post())).status,403);
 const a=fixture();assert.equal((await addCategorySpecies(a.auth,category,post({},{origin:'https://foreign.example'}))).status,403);assert.equal(a.calls.length,0);assert.equal(f.calls.length,0);
});
test('add passes only exact category, species and opaque timestamp to the guarded RPC',async()=>{
 const f=fixture();assert.deepEqual(await addCategorySpecies(f.auth,category,post()),{status:200,linked:true});
 assert.deepEqual(f.calls,[{name:'admin_add_draft_category_species',args:{p_category_id:category,p_species_id:cattle,p_expected_updated_at:revision}}]);
});
test('forged status, malformed species or revision and duplicate fields fail before dispatch',async()=>{
 for(const patch of [{moderation_status:'active'},{species_id:'fake'},{updated_at:'now'}]){
  const f=fixture();assert.equal((await addCategorySpecies(f.auth,category,post(patch))).status,400);assert.equal(f.calls.length,0);
 }
});
test('conflicts, unavailable RPCs and unconfirmed receipts never fall back to direct writes',async()=>{
 for(const [rpcError,status] of [['PT409',409],['PT422',422],['42501',403],['PGRST202',503]]){
  const f=fixture({rpcError});assert.equal((await addCategorySpecies(f.auth,category,post())).status,status);assert.equal(f.calls.length,1);
 }
 const f=fixture({receipt:{categoryId:category,speciesId:dog,state:'linked'}});assert.equal((await addCategorySpecies(f.auth,category,post())).status,503);assert.equal(f.calls.length,1);
});
test('truncated, unknown, or duplicate links yield unavailable instead of a partial inventory',async()=>{
 for(const options of [{countOffset:1},{links:[{species_id:id(99)}]},{links:[{species_id:dog},{species_id:dog}]}])assert.equal((await readCategorySpecies(fixture(options).auth,category)).status,503);
});
test('proposal preserves draft status and existing links, scopes permission and locks against stale edits',()=>{
 const sql=readFileSync(new URL('../supabase/test-project/development/admin-category-species.proposal.sql',import.meta.url),'utf8');
 assert.match(sql,/security invoker set search_path = ''/);
 assert.match(sql,/auth\.uid\(\) is null/);assert.match(sql,/app_metadata/);assert.match(sql,/for update/);assert.match(sql,/moderation_status <> 'draft'/);
 assert.match(sql,/updated_at is distinct from p_expected_updated_at/);assert.match(sql,/for share/);assert.match(sql,/on conflict\(category_id,species_id\) do nothing/);
 assert.match(sql,/revoke all .* from public,anon,authenticated/);assert.doesNotMatch(sql,/delete from|set moderation_status/i);
 const page=readFileSync(new URL('../src/pages/admin/categories/species.astro',import.meta.url),'utf8');
 assert.match(page,/category.state==='draft'/);assert.match(page,/addCategorySpecies\(auth,id,Astro.request\)/);
});
