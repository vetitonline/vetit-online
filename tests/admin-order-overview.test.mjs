import assert from 'node:assert/strict';
import test from 'node:test';
import { readAdminOrders } from '../src/lib/commerce/admin-orders.js';

test('administrator order overview limits access and strips private data', async () => {
  let reads = 0;
  const row = {id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', order_status:'confirmed', market_code:'IN',
    currency_code:'INR', total_minor:900, created_at:'2026-12-20T10:00:00Z', customer_profile_id:'private'};
  const supabase = {async rpc(name) { reads++; assert.equal(name,'read_test_admin_order_overview'); return {data:Array(26).fill(row)}; }};
  const read = (app_metadata, user_metadata) => readAdminOrders({state:'authenticated', user:{app_metadata,user_metadata}, supabase});
  assert.equal((await read({}, {vetit_admin:true})).state,'forbidden');
  assert.equal((await read({vetit_reviewer:true})).state,'forbidden');
  assert.equal(reads,0);
  const result=await read({vetit_admin:true});
  assert.equal(result.orders.length,25);
  assert.equal(result.more,true);
  assert.equal(result.orders[0].totalMinor,900);
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.equal((await readAdminOrders({state:'authenticated', user:{app_metadata:{vetit_admin:true}},
    supabase:{rpc:async()=>({error:{code:'PGRST202'}})}})).state,'unavailable');
});
