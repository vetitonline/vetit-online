import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { isSameOriginFormMutation } from '../src/lib/api/request-security.js';
import { isSellerUuid } from '../src/lib/seller/validation.js';

const id = '10000000-0000-4000-8000-000000000001';
const revision = '2026-12-10T10:00:00.123456+00:00';
const url = new URL(`http://localhost/admin/categories/${id}`);
const source = fs.readFileSync(new URL('../src/pages/admin/categories/[id].astro', import.meta.url), 'utf8');
const body = source.split('---')[1].replace(/^import .*$/gm, '');
const javascript = ts.transpileModule(`async function render() {${body}}`, { compilerOptions: {target: ts.ScriptTarget.ES2022} }).outputText;
const render = new Function('Astro', 'authenticateApiRequest', 'isSameOriginFormMutation', 'isSellerUuid',
  `${javascript}; return render();`);

async function post({admin = true, origin = url.origin, name = 'New name', conflict = false} = {}) {
  const updates = [];
  const filters = [];
  const response = {status: 200, headers: new Headers()};
  const request = new Request(url, {method:'POST', headers:{origin}, body:new URLSearchParams({name,updated_at:revision})});
  const supabase = {
    from(table) {
      assert.equal(table, 'categories');
      let writing = false;
      const query = {
        update(fields) { writing = true; updates.push(fields); return query; },
        eq(key, value) { if (writing) filters.push([key, value]); return query; },
        in(key, values) { if (writing) filters.push([key, values]); return query; },
        select() { return query; },
        async maybeSingle() {
          return {data: writing ? (conflict ? null : {id}) : {name:'Current name',slug:'original',updated_at:revision}};
        },
      };
      return query;
    },
  };
  const result = await render({request, params:{id}, response, redirect:(location,status)=>({location,status})},
    async()=>({state:'authenticated',user:{app_metadata:{vetit_admin:admin}},supabase}), isSameOriginFormMutation, isSellerUuid);
  return {status:result?.status ?? response.status, result, updates, filters};
}

test('category form checks trusted administrator access and same-origin before writing', async () => {
  for (const options of [{admin:false},{origin:'https://foreign.invalid'}]) {
    const result = await post(options);
    assert.equal(result.status,403);
    assert.deepEqual(result.updates,[]);
  }
  const invalid = await post({name:' '});
  assert.equal(invalid.status,400);
  assert.deepEqual(invalid.updates,[]);
});

test('category name edit preserves link and hierarchy and rejects a stale revision', async () => {
  const edited = await post({name:'  कुत्तों की देखभाल  '});
  assert.equal(edited.status,303);
  assert.equal(edited.updates[0].name,'कुत्तों की देखभाल');
  assert.deepEqual(Object.keys(edited.updates[0]).sort(),['name','updated_at']);
  assert.deepEqual(edited.filters,[['id',id],['kind',['product','both']],['updated_at',revision]]);
  assert.equal((await post({conflict:true})).status,409);
});
