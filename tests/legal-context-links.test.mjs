import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {legalPreviewEnabled,getLegalPreviewDocument} from '../src/lib/legal/policy-preview.js';
import {TEST_SUPABASE_ORIGIN} from '../src/lib/supabase/test-endpoints.js';

const contexts={
 'checkout':['terms','delivery','returns-refunds'],
 'appointments':['appointments','animal-care'],
 'orders':['returns-refunds','support'],
 'seller/onboarding':['seller-terms'],
 'seller/provider':['provider-terms','animal-care'],
 'products/[id]':['delivery','returns-refunds'],
 'providers/[slug]':['appointments','animal-care'],
};
test('contextual review links use the same strict default-off Test boundary and valid draft routes',()=>{
 assert.equal(legalPreviewEnabled(TEST_SUPABASE_ORIGIN,'true'),true);
 for(const [origin,flag] of [[TEST_SUPABASE_ORIGIN,undefined],[TEST_SUPABASE_ORIGIN,'false'],['https://vetit.online','true']])assert.equal(legalPreviewEnabled(origin,flag),false);
 for(const [page,ids] of Object.entries(contexts)){
  const source=readFileSync(new URL('../src/pages/'+page+'.astro',import.meta.url),'utf8');
  assert.ok(source.includes("const legalPreview=legalPreviewEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_LEGAL_PREVIEW);"),page);
  const guarded=source.match(/\{legalPreview&&<p class="legal-draft-links">([\s\S]*?)<\/p>\}/);
  assert.ok(guarded,page);
  const links=[...guarded[1].matchAll(/href="\/legal\/([^"]+)"/g)].map(match=>match[1]);
  assert.deepEqual(links,ids,page);
  for(const id of ids)assert.equal(getLegalPreviewDocument(id)?.status,'draft');
  assert.match(guarded[1],/draft/);assert.doesNotMatch(guarded[1],/<(?:button|input|form)\b/);
 }
});
