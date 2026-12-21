import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeCategoryDraft,loadAdminCategoryInventory,filterAdminCategoryInventory,createAdminCategoryDraft,CATEGORY_INVENTORY_LIMIT} from '../src/lib/admin/category-management.js';
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const origin='https://test.vetit.example',url=origin+'/admin/categories/manage';
const rows=[{id:id(1),name:'Cattle',slug:'cattle',parent_id:null,kind:'product',moderation_status:'active'},{id:id(2),name:'पशु आहार',slug:'livestock-feed',parent_id:id(1),kind:'product',moderation_status:'draft'},{id:id(3),name:'Old feed',slug:'old-feed',parent_id:id(1),kind:'both',moderation_status:'archived'},{id:id(4),name:'Grooming',slug:'grooming',parent_id:null,kind:'service',moderation_status:'active'}];
const form=(patch={})=>new URLSearchParams({name:'  New cattle feed  ',slug:'new-cattle-feed',parent_id:id(1),...patch});
const post=(body=form(),headers={})=>new Request(url,{method:'POST',headers:{origin,...headers},body});
function fixture({data=rows,count,insertError,admin=true}={}){
 const events=[];
 const client={from(table){assert.equal(table,'categories');let result=data.slice(),insert=null;
 const q={select:()=>q,in:(key,values)=>{result=result.filter(row=>values.includes(row[key]));return q;},eq:(key,value)=>{result=result.filter(row=>row[key]===value);return q;},order:()=>q,limit:async max=>({data:result.slice(0,max),count:count??result.length}),maybeSingle:async()=>({data:result[0]??null}),insert:d=>{insert=d;events.push(d);return q;},single:async()=>insertError?{error:{code:insertError}}:{data:{id:id(9),moderation_status:insert.moderation_status}}};return q;}};
 return{auth:{state:'authenticated',user:{app_metadata:{vetit_admin:admin}},supabase:client},events};
}
test('catalogue inventory includes inactive product categories and filters by status, names and slugs',async()=>{
 const f=fixture();const r=await loadAdminCategoryInventory(f.auth);assert.equal(r.status,200);
 assert.deepEqual(r.categories.map(c=>c.status),['active','draft','archived']);
 assert.equal(filterAdminCategoryInventory(r.categories,{state:'draft',query:'पशु'})[0].id,id(2));
 assert.equal(filterAdminCategoryInventory(r.categories,{query:'OLD-FEED'})[0].id,id(3));
 assert.equal(filterAdminCategoryInventory(r.categories,{query:'Grooming'}).length,0);
});
test('untrusted accounts, editable user metadata and cross-origin requests cannot read or create drafts',async()=>{
 const f=fixture({admin:false});f.auth.user.user_metadata={vetit_admin:true};
 assert.equal((await loadAdminCategoryInventory(f.auth)).status,403);
 assert.equal((await createAdminCategoryDraft(f.auth,post())).status,403);assert.equal(f.events.length,0);
 const admin=fixture();
 for(const headers of [{origin:'https://foreign.example'},{'sec-fetch-site':'cross-site'}]){
  assert.equal((await createAdminCategoryDraft(admin.auth,post(form(),headers))).status,403);
 }
 assert.equal(admin.events.length,0);
});
test('valid private root and child drafts use only allowed database fields and never publish',async()=>{
 for(const parent_id of ['',id(1)]){
  const f=fixture();const r=await createAdminCategoryDraft(f.auth,post(form({parent_id,name:' पशु आहार '})));
  assert.equal(r.status,201);assert.equal(r.id,id(9));
  assert.deepEqual(f.events,[{name:'पशु आहार',slug:'new-cattle-feed',parent_id:parent_id||null,kind:'product',moderation_status:'draft'}]);
 }
});
test('draft creation rejects unavailable, inactive, service-only and malformed parents before insertion',async()=>{
 for(const parent_id of [id(2),id(3),id(4),id(99),'bad']){
  const f=fixture();assert.equal((await createAdminCategoryDraft(f.auth,post(form({parent_id})))).status,parent_id==='bad'?400:422);assert.equal(f.events.length,0);
 }
});
test('unexpected fields, duplicate fields, invalid slug and excessive form size are rejected without a write',async()=>{
 const cases=[form({moderation_status:'active'}),form({slug:'Invalid URL'}),form({name:'  '}),form({name:'x'.repeat(5000)}),form()];
 cases.at(-1).append('slug','different');
 for(const body of cases){const f=fixture();const r=await createAdminCategoryDraft(f.auth,post(body));assert.ok([400,413].includes(r.status));assert.equal(f.events.length,0);}
 assert.equal(normalizeCategoryDraft(form({name:'Cattle\u0000 feed'})).status,400);
});
test('unique link and permission database failures return clear safe statuses',async()=>{
 for(const [code,status] of [['23505',409],['42501',403],['other',503]]){
  const f=fixture({insertError:code});const r=await createAdminCategoryDraft(f.auth,post());assert.equal(r.status,status);assert.equal(f.events.length,1);
 }
});
test('inventory fails closed on truncated count, duplicate IDs, or malformed state',async()=>{
 for(const options of [{count:999},{data:[...rows,rows[0]]},{data:[{...rows[0],moderation_status:'invalid'}]},{data:Array.from({length:CATEGORY_INVENTORY_LIMIT+1},(_,i)=>({...rows[0],id:id(i+1)}))}]){
  assert.equal((await loadAdminCategoryInventory(fixture(options).auth)).status,503);
 }
});
test('staff page links the actual new route and submits private drafts through the verified helper',()=>{
 const dashboard=readFileSync(new URL('../src/pages/admin/index.astro',import.meta.url),'utf8');
 const page=readFileSync(new URL('../src/pages/admin/categories/manage.astro',import.meta.url),'utf8');
 assert.match(dashboard,/href="\/admin\/categories\/manage"/);
 assert.match(page,/createAdminCategoryDraft\(auth,Astro.request\)/);
 assert.match(page,/method="post" action="\/admin\/categories\/manage"/);
 assert.match(page,/private, no-store/);
 assert.doesNotMatch(page,/name="moderation_status"/);
});
