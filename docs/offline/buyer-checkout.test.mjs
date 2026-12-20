import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import test from 'node:test';
import { createBuyerCheckout } from './buyer-checkout.mjs';

test('offline checkout binds verified buyer and server-owned variant prices across retries', async () => {
  const buyer = uuid(), other = uuid(), attemptId = uuid(), listingId = uuid(), variantId = uuid(), seller = uuid(), sku = uuid();
  const calls = [];
  const db = { async query(sql, params) {
    calls.push({sql, params});
    if (sql.includes('join unnest')) return {rows:[{sku,listing:listingId,variant:variantId,seller,title:'Food',unit_paise:'800'}]};
    return {rows:[{id:'synthetic-order', expires_at:'synthetic-deadline', state:'released'}]};
  }};
  const readCatalogue = async ids => {
    assert.deepEqual(ids,[listingId]);
    return {products:[{id:listingId,title:'Food',category:'Feed',sellerName:'Test seller',currencyCode:'INR',priceIsFrom:true,priceMinor:800,
      variants:[{id:variantId,label:'Small pack',active:true,currencyCode:'INR',priceMinor:800}]}],sellerByListing:new Map([[listingId,seller]])};
  };
  assert.throws(() => createBuyerCheckout({db,auth:{state:'unauthenticated'},readCatalogue}),/Verified buyer/);
  const checkout = createBuyerCheckout({db,auth:{state:'authenticated',user:{id:buyer}},readCatalogue});
  const line = {listingId,variantId,quantity:1,expectedUnitAmountMinor:800};
  await assert.rejects(checkout.reserve({attemptId,lines:[{...line,expectedUnitAmountMinor:1}]}),/Review current prices/);
  assert.ok(calls.every(({sql})=>!sql.includes('reserve_order')));
  const result = await checkout.reserve({attemptId,buyer:other,lines:[{...line,sku:other,unitAmountMinor:1},line]});
  assert.equal(result.quote.subtotalMinor,1600);
  assert.equal(result.quote.checkoutEnabled,false);
  assert.deepEqual(calls.at(-1).params,[attemptId,buyer,{[sku]:2},{[sku]:{listing:listingId,variant:variantId,seller,qty:2,unitPaise:800}}]);
  assert.deepEqual(await checkout.placeOrder({attemptId,buyer:other,quote:{}}),{orderId:'synthetic-order'});
  assert.deepEqual(calls.at(-1).params,[attemptId,buyer]);
  assert.deepEqual(await checkout.cancel({attemptId,buyer:other}),{state:'released'});
  assert.deepEqual(calls.at(-1).params,[attemptId,buyer]);
});
