import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import test from 'node:test';
import { createBuyerCheckout } from './buyer-checkout.mjs';
import { createAuthoritativeReservations, prepareAuthoritativeCheckout } from './authoritative-checkout.mjs';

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

test('authoritative checkout preflight compares the quote with seller stock without returning stock quantities', async () => {
  const listingId=uuid(), variantId=uuid(), seller=uuid();
  const products=[{id:listingId,title:'Feed',category:'Food',sellerName:'Seller',priceIsFrom:true,priceMinor:800,currencyCode:'INR',
    variants:[{id:variantId,label:'Small pack',priceMinor:800,currencyCode:'INR',active:true}]}];
  const line={listingId,variantId,quantity:2};
  const row={sku:uuid(),listing:listingId,variant:variantId,seller,title:'Feed',unit_paise:'800',available:2};
  const prepare=(overrides={})=>prepareAuthoritativeCheckout({query:async(_sql,params)=>{
    assert.deepEqual(params,[[listingId],[variantId]]);
    return {rows:[{...row,...overrides}]};
  }},{lines:[line]},products,new Map([[listingId,seller]]));
  const quote=await prepare();
  assert.equal(quote.subtotalMinor,1600);
  assert.equal(quote.checkoutEnabled,false);
  assert.equal(JSON.stringify(quote).includes('available'),false);
  await assert.rejects(prepare({available:1}),/Stock unavailable/);
  await assert.rejects(prepare({unit_paise:'1'}),/Refresh catalogue/);
  await assert.rejects(prepare({seller:uuid()}),/Refresh catalogue/);
  const buyer=uuid(), attemptId=uuid(), calls=[];
  const reservations=createAuthoritativeReservations({auth:{state:'authenticated',user:{id:buyer}},
    readCatalogue:async()=>({products,sellerByListing:new Map([[listingId,seller]])}), db:{async query(sql,params){
      calls.push({sql,params});
      if(sql.includes('unnest'))return {rows:[{...row,available:0}]};
      return {rows:[{expires_at:'same-deadline'}]};
    }}});
  await reservations.reserve({attemptId,buyer:uuid(),lines:[{...line,expectedUnitAmountMinor:800}]});
  assert.deepEqual(calls.at(-1).params,[attemptId,buyer,{[row.sku]:{listing:listingId,variant:variantId,seller,qty:2,unitPaise:800}}]);
  await reservations.cancel({attemptId,buyer:uuid()});
  assert.deepEqual(calls.at(-1).params,[attemptId,buyer]);
});

test('authoritative order confirmation uses only the server-bound buyer and reservation attempt', async () => {
  const buyer=uuid(),attemptId=uuid(),orderId=uuid(),calls=[];
  const db={async query(sql,params){calls.push({sql,params});return {rows:[{id:orderId}]};}};
  const readCatalogue=()=>{throw Error('Order confirmation must use the reserved quote');};
  assert.throws(()=>createAuthoritativeReservations({db,auth:{state:'unauthenticated'},readCatalogue}),/Verified buyer/);
  const checkout=createAuthoritativeReservations({db,auth:{state:'authenticated',user:{id:buyer}},readCatalogue});
  await assert.rejects(checkout.placeOrder({attemptId:'invalid'}),/Invalid checkout attempt/);
  assert.equal(calls.length,0);
  const forged={attemptId:attemptId.toUpperCase(),buyer:uuid(),quote:{unitPaise:1},lines:[],payment:{amount:1}};
  assert.deepEqual(await checkout.placeOrder(forged),{orderId});
  assert.deepEqual(await checkout.placeOrder(forged),{orderId});
  assert.deepEqual(calls,Array.from({length:2},()=>({
    sql:'select vetit_stock.confirm_authoritative($1,$2) as id',params:[attemptId,buyer]
  })));
  db.query=async()=>{throw Error('Hold unavailable');};
  await assert.rejects(checkout.placeOrder(forged),/Hold unavailable/);
});

test('authoritative quote fails closed on duplicate inventory IDs or nonpositive prices',async()=>{
  const id=uuid(),seller=uuid(),a=uuid(),b=uuid(),sku=uuid();
  const product={id,title:'Feed',category:'Food',sellerName:'Seller',priceIsFrom:true,
    priceMinor:800,currencyCode:'INR',variants:[a,b].map(variant=>({
      id:variant,label:'Pack',active:true,priceMinor:800,currencyCode:'INR'
    }))};
  const row=variant=>({listing:id,variant,seller,sku,title:'Feed',unit_paise:'800',available:10});
  const prepare=(rows,variants=[a,b],p=product)=>prepareAuthoritativeCheckout(
    {query:async()=>({rows})},{lines:variants.map(variantId=>({listingId:id,variantId,quantity:1}))},
    [p],new Map([[id,seller]]));
  await assert.rejects(prepare([row(a),row(b)]),/Refresh catalogue and inventory/);
  const zero={...product,variants:[{...product.variants[0],priceMinor:0}]};
  await assert.rejects(prepare([{...row(a),unit_paise:'0'}],[a],zero),/Refresh catalogue and inventory/);
});
