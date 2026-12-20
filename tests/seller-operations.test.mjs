import test from 'node:test';
import assert from 'node:assert/strict';
import {readSellerOperations} from '../src/lib/seller/operations.js';

test('seller operations scope reads to authorized membership and isolate a denied stock read', async () => {
  const calls=[];
  const supabase={from(table){return {
    select(){return this;}, in(column,ids){calls.push({table,column,ids});return this;}, order(){return this;},
    async limit(count){
      assert.equal(count,26);
      return table==='inventory_levels' ? {error:{code:'42501'}} : {data:[{business_id:'seller',order_id:'own-order'}]};
    },
  };}};
  const result=await readSellerOperations(supabase,[{business_id:'seller',member_role:'fulfillment_manager'},{business_id:'catalog',member_role:'catalog_manager'}]);
  assert.deepEqual(calls.map(({column,ids})=>[column,ids]),[['business_id',['seller']],['business_id',['seller']]]);
  assert.equal(result.inventory.state,'unavailable');
  assert.equal(result.fulfilments.rows[0].order_id,'own-order');
  assert.equal((await readSellerOperations(supabase,[])).fulfilments.state,'restricted');
  assert.equal(calls.length,2);
});
