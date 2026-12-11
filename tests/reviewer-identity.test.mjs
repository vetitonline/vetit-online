import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';
import {createModerationRoutes,fixtureDecision} from './moderation-api-fixture.mjs';
import {loadReviewQueue} from '../src/lib/moderation/queue.js';
import {searchCategoryPaths} from '../src/lib/marketplace/category-navigation.js';
function sessionRoute(user){const source=fs.readFileSync(new URL('../src/pages/api/moderation-session.ts',import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;const exports={};new Function('require','exports',compiled)(()=>({authenticateApiRequest:async()=>({state:'authenticated',user})}),exports);return exports.GET;}
test('only dedicated trusted reviewer identity reaches review APIs; editable/global admin claims do not',async()=>{
 for(const user of [{app_metadata:{vetit_admin:true}},{user_metadata:{vetit_reviewer:true}},{app_metadata:{vetit_reviewer:false}}]){
  let calls=0;const client={rpc:async()=>{calls++;}};
  const route=createModerationRoutes(async()=>({state:'authenticated',user,supabase:client}));
  const response=await route.POST({request:new Request('http://localhost:4321/api/moderation',{method:'POST',headers:{origin:'http://localhost:4321','content-type':'application/json'},body:JSON.stringify(fixtureDecision)}),cookies:{}});
  assert.equal(response.status,403);await assert.rejects(loadReviewQueue(client,user,new URLSearchParams()),e=>e.status===403);assert.equal(calls,0);
 }
});
test('dedicated reviewer hint is presentation and database scope denials remain authoritative',async()=>{
 for(const [user,hint] of [[{id:fixtureDecision.caseId,app_metadata:{vetit_reviewer:true}},true],[{id:fixtureDecision.caseId,app_metadata:{vetit_admin:true}},false],[{id:fixtureDecision.caseId,user_metadata:{vetit_reviewer:true}},false]]){
  const response=await sessionRoute(user)({request:new Request('http://localhost:4321/api/moderation-session'),cookies:{}});assert.equal((await response.json()).reviewerHint,hint);
 }
 await assert.rejects(loadReviewQueue({rpc:async()=>({error:{code:'42501'}})},{app_metadata:{vetit_reviewer:true}},new URLSearchParams()),e=>e.status===403);
});
test('reviewer entry is separate from admin taxonomy and English remains the default',()=>{
 const login=fs.readFileSync(new URL('../src/pages/admin/login.astro',import.meta.url),'utf8');assert.match(login,/vetit_reviewer.*Astro.redirect\('\/admin\/cases'/);assert.match(login,/<html lang="en"/);
 const admin=fs.readFileSync(new URL('../src/pages/admin/index.astro',import.meta.url),'utf8');assert.match(admin,/vetit_admin/);assert.ok(!admin.includes('vetit_reviewer'));
});
test('staff sign-in separates outages, ordinary accounts and trusted staff routes', async () => {
 const file = fs.readFileSync(new URL('../src/pages/admin/login.astro', import.meta.url), 'utf8');
 const frontmatter = file.split('---')[1].replace(/^import .*$/gm, '');
 const run = new Function('Astro', 'authenticateApiRequest', `return (async () => {${frontmatter}})();`);
 for (const [auth, status, route] of [
  [{state:'unavailable'}, 503, undefined],
  [{state:'unauthenticated'}, 200, undefined],
  [{state:'authenticated',user:{user_metadata:{vetit_admin:true}}}, 200, undefined],
  [{state:'authenticated',user:{app_metadata:{vetit_admin:true}}}, 200, '/admin'],
  [{state:'authenticated',user:{app_metadata:{vetit_reviewer:true}}}, 200, '/admin/cases'],
 ]) {
  const response = {status:200, headers:new Headers()};
  const result = await run({response, redirect:(path, code)=>({path,code})}, async()=>auth);
  assert.equal(response.status,status);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(result,route ? {path:route,code:302} : undefined);
 }
});
test('admin taxonomy loads only for a verified administrator and finds a deep category', async () => {
 const file = fs.readFileSync(new URL('../src/pages/admin/index.astro', import.meta.url), 'utf8');
 const frontmatter = file.split('---')[1].replace(/^import .*$/gm, '');
 const run = new Function('Astro', 'authenticateApiRequest', 'getProductTaxonomy', 'searchCategoryPaths',
  `return (async () => {${frontmatter}\nreturn matches;})();`);
 const categories = [
  {id:'pets',parentId:null,label:'Pets'},
  {id:'dogs',parentId:'pets',label:'Dogs'},
  {id:'feeding',parentId:'dogs',label:'Feeding Accessories'},
 ];
 for (const [user, status, count] of [
  [{user_metadata:{vetit_admin:true}},403,0],
  [{app_metadata:{vetit_reviewer:true}},403,0],
  [{app_metadata:{vetit_admin:true}},200,1],
 ]) {
  let reads = 0;
  const response = {status:200,headers:new Headers()};
  const matches = await run({response,url:new URL('http://localhost/admin?q=feeding')},
   async()=>({state:'authenticated',user}), async()=>{reads++;return {categories};}, searchCategoryPaths);
  assert.equal(response.status,status);
  assert.equal(reads,count);
  assert.deepEqual(matches.map(({path})=>path.map(({id})=>id)),count ? [['pets','dogs','feeding']] : []);
 }
});
