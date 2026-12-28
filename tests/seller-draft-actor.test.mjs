import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as validation from '../src/lib/seller/validation.js';
import * as permissions from '../src/lib/seller/permissions.js';
import * as security from '../src/lib/api/request-security.js';
import * as revision from '../src/lib/seller/catalogue-revision.js';
const id='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const source=fs.readFileSync(new URL('../src/pages/api/seller/product.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(){
 const reads=[],writes=[];const supabase={from:table=>{reads.push(table);const data=table==='business_memberships'?{profile_id:id,business_id:id,member_role:'owner',membership_status:'active'}:table==='businesses'?{id,is_active:true,archived_at:null}:{business_id:id,kind:'product',archived_at:null,moderation_status:'draft'};const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data})};return q;},rpc:async(name,args)=>{writes.push({name,args});return{data:{apiVersion:2,listingId:id,revision:'2'}};}};
 const modules={'../../../lib/seller/catalogue-revision.js':revision,'../../../lib/seller/validation.js':validation,'../../../lib/seller/permissions.js':permissions,'../../../lib/api/request-security.js':security,'../../../lib/supabase/api-auth':{authenticateApiRequest:async()=>({state:'authenticated',supabase,user:{id}})},'../../../lib/supabase/config':{getSupabasePublicConfig:()=>true},'../../../lib/seller/data':{getSellerTaxonomy:async()=>{reads.push('taxonomy');return{state:'available',categories:[{id,species:[id]}]};}}};
 const exports={};new Function('require','exports',compiled)(name=>{assert.ok(name in modules,name);return modules[name];},exports);
 return{reads,writes,post:fields=>exports.POST({request:new Request('http://localhost:4321/api/seller/product',{method:'POST',headers:{origin:'http://localhost:4321','content-type':'application/x-www-form-urlencoded',accept:'application/json'},body:fields}),cookies:{}})};
}
const form=(actor,existing)=>{const p=new URLSearchParams({business_id:id,title:'Synthetic bowl',category_id:id,species_ids:id,base_amount_minor:'100'});if(actor!==null)p.append('expected_user',actor);if(existing){p.set('listing_id',id);p.set('expected_revision','1');}return p;};
test('new and existing product drafts require exact current account before any membership or taxonomy read',async()=>{
 for(const existing of [false,true]){
  for(const actor of [null,'',other]){const f=fixture(),r=await f.post(form(actor,existing));assert.equal(r.status,409);assert.equal((await r.json()).error,'seller_session_changed');assert.equal(f.reads.length,0);assert.equal(f.writes.length,0);}
  const duplicate=fixture(),ambiguous=form(id,existing);ambiguous.append('expected_user',id);assert.equal((await duplicate.post(ambiguous)).status,400);assert.equal(duplicate.reads.length,0);
  const current=fixture(),r=await current.post(form(id,existing));assert.equal(r.status,201);assert.equal(current.writes.length,1);assert.equal(current.writes[0].name,'save_seller_product_v2');
 }
 for(const [path,actor] of [['../src/pages/seller/products/new.astro','actorId!'],['../src/pages/seller/products/[id].astro','dashboard!.user!.id']]){
  const page=fs.readFileSync(new URL(path,import.meta.url),'utf8');assert.ok(page.includes('actorId={'+actor+'}'));
 }
});
