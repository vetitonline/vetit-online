import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as policy from '../src/lib/legal/policy-preview.js';
import * as deletion from '../src/lib/legal/account-deletion.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';
import {mountNativeComponent} from './native-component-harness.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const ids=['privacy','terms','seller-terms','provider-terms','delivery','returns-refunds','appointments','animal-care','support','account-deletion'];
test('all legal documents are versioned draft material, allowlisted and never effective terms or a deletion service',()=>{
 assert.deepEqual(policy.legalPreviewDocuments.map(d=>d.id),ids);
 assert.match(policy.LEGAL_PREVIEW_NOTICE,/not an approved or effective policy/);
 assert.match(policy.LEGAL_PREVIEW_REVISION,/^draft-/);
 for(const doc of policy.legalPreviewDocuments){
  assert.equal(doc.status,'draft');assert.ok(Object.isFrozen(doc));assert.ok(doc.paragraphs.length>=2&&doc.review.length>=2);
  assert.equal(policy.legalPreviewPath(doc.id),'/legal/'+doc.id);
 }
 for(const id of [undefined,null,'__proto__','privacy/../terms','https://other.invalid','PRIVACY','privacy?x=1']){assert.equal(policy.getLegalPreviewDocument(id),null);assert.equal(policy.legalPreviewPath(id),null);}
 assert.match(policy.getLegalPreviewDocument('account-deletion').paragraphs.join(' '),/does not accept or execute deletion requests/);
 assert.match(policy.getLegalPreviewDocument('returns-refunds').paragraphs.join(' '),/does not cancel an order or confirm a refund/);
});
test('web and native are default off, exact Test project and explicit flag only, native requires verified Test revision',()=>{
 for(const [origin,flag] of [[undefined,'true'],['https://vetit.online','true'],[TEST_SUPABASE_ORIGIN,'false'],[TEST_SUPABASE_ORIGIN,true],[TEST_SUPABASE_ORIGIN+'/','true'],[TEST_SUPABASE_ORIGIN,undefined]]){
  assert.equal(policy.legalPreviewEnabled(origin,flag),false);assert.equal(policy.nativeLegalPreviewEnabled(origin,flag,'1'.repeat(40)),false);
 }
 assert.equal(policy.legalPreviewEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const rev of [undefined,null,'a'.repeat(39),'G'.repeat(40)])assert.equal(policy.nativeLegalPreviewEnabled(TEST_SUPABASE_ORIGIN,'true',rev),false);
 assert.equal(policy.nativeLegalPreviewEnabled(TEST_SUPABASE_ORIGIN,'true','a'.repeat(40)),true);
 assert.match(read('.env.example'),/^VETIT_TEST_LEGAL_PREVIEW=false$/m);assert.match(read('mobile/.env.example'),/^EXPO_PUBLIC_VETIT_TEST_LEGAL_PREVIEW=false$/m);
});
function frontmatter(path,environment,slug){
 const source=read(path),code=source.match(/^---\n([\s\S]*?)\n---/)[1].replaceAll('import.meta.env.','environment.');
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const headers=new Map(),Astro={response:{headers:{set:(k,v)=>headers.set(k,v)},status:200},params:{document:slug}};
 const exports={};const result=new Function('require','exports','Astro','environment',compiled+'; return '+(path.endsWith('index.astro')?'available':'document')+';')(name=>name.endsWith('policy-preview.js')?policy:name.endsWith('account-deletion.js')?deletion:{},exports,Astro,environment);
 assert.equal(exports.prerender,false);assert.equal(headers.get('Cache-Control'),'private, no-store');assert.equal(headers.get('X-Robots-Tag'),'noindex, nofollow');
 return {result,status:Astro.response.status,source};
}
test('actual web route frontmatter denies disabled and unknown documents; the templates guard all draft content',()=>{
 const off={PUBLIC_SUPABASE_URL:TEST_SUPABASE_ORIGIN,VETIT_TEST_LEGAL_PREVIEW:'false'},on={...off,VETIT_TEST_LEGAL_PREVIEW:'true'},prod={...on,PUBLIC_SUPABASE_URL:'https://vetit.online'};
 const index='src/pages/legal/index.astro',page='src/pages/legal/[document].astro';
 for(const env of [off,prod]){assert.deepEqual(frontmatter(index,env).result,false);assert.equal(frontmatter(index,env).status,404);assert.equal(frontmatter(page,env,'privacy').result,null);assert.equal(frontmatter(page,env,'privacy').status,404);}
 assert.equal(frontmatter(index,on).result,true);assert.equal(frontmatter(index,on).status,200);assert.match(frontmatter(index,on).source,/\{available\?<\>/);
 for(const id of ids)assert.equal(frontmatter(page,on,id).result.id,id);
 assert.equal(frontmatter(page,on,'../../private').status,404);assert.match(frontmatter(page,on,'privacy').source,/\{document\?<\>/);
 for(const path of ['src/pages/account.astro','src/pages/index.astro','src/pages/login.astro'])assert.match(read(path),/legalPreviewEnabled\(import\.meta\.env\.PUBLIC_SUPABASE_URL,import\.meta\.env\.VETIT_TEST_LEGAL_PREVIEW\)/);
 assert.match(read('src/pages/index.astro'),/legalPreview&&<a href="\/legal"/);
 assert.match(read('src/pages/login.astro'),/legalPreview&&<p><a href="\/legal\/privacy"/);
 assert.match(read('mobile/App.tsx'),/nativeLegalPreviewEnabled\(process\.env\.EXPO_PUBLIC_VETIT_TEST_SUPABASE_URL,process\.env\.EXPO_PUBLIC_VETIT_TEST_LEGAL_PREVIEW,TEST_BUILD_REVISION\)/);
});
for(const platform of ['ios','android'])test('actual native draft screen browses each legal document without consent, deletion or network on '+platform,()=>{
 const ui=mountNativeComponent('NativeLegalPreview.tsx','NativeLegalPreview',{language:'en'},{'../../src/lib/legal/policy-preview.js':policy},{Platform:{OS:platform}});
 assert.match(ui.text(),/not an approved or effective policy/);
 for(const id of ids){
  const doc=policy.getLegalPreviewDocument(id),button=ui.button(doc.title+' — draft');assert.ok(button);assert.equal(button.props.accessibilityRole,'button');assert.equal(button.props.style.minHeight,48);
  button.props.onPress();ui.render();assert.match(ui.text(),/Required before publication/);assert.ok(ui.text().includes(doc.paragraphs[0]));
  assert.ok(ui.button('‹ Back to legal review'));ui.button('‹ Back to legal review').props.onPress();ui.render();
 }
 assert.deepEqual(ui.openedLinks,[]);ui.unmount();
});
