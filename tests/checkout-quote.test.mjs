import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as checkoutHold from '../src/lib/commerce/checkout-hold.js';
import * as stockReview from '../src/lib/commerce/stock-review.js';
import * as returnPolicyPreview from '../src/lib/commerce/return-policy-preview.js';
import * as quoteContract from '../src/lib/commerce/checkout-quote.js';
import * as selections from '../src/lib/commerce/selection-quote.js';
import { requestCheckoutQuote } from '../src/lib/commerce/quote-client.js';
import { calculateCheckoutQuote, CheckoutQuoteError, MAX_QUOTE_LINES, normalizeQuoteLines } from '../src/lib/commerce/checkout-quote.js';

const id1 = 'a1111111-1111-4111-8111-111111111111';
const id2 = '22222222-2222-4222-8222-222222222222';
const products = [
  { id: id1, title: 'Vetit Test Dog Food', category: 'Dog Food', sellerName: 'Vetit Test Seller', priceMinor: 49900, priceIsFrom: false, currencyCode: 'INR' },
  { id: id2, title: 'Vetit Test Cat Food', category: 'Cat Food', sellerName: 'Vetit Test Seller', priceMinor: 39900, priceIsFrom: false, currencyCode: 'INR' },
];

test('quote input ignores client price and authority fields and combines duplicate listing quantities', () => {
  assert.deepEqual(normalizeQuoteLines({ lines: [
    { listingId: id1, quantity: 2, priceMinor: 1, sellerId: 'attacker', paymentStatus: 'paid' },
    { listingId: id1.toUpperCase(), quantity: 3, unitAmountMinor: 0 },
  ], totalMinor: 0 }), [{ listingId: id1, quantity: 5 }]);
});

test('quote input enforces UUIDs, line count and bounded positive integer quantities', () => {
  for (const input of [
    null,
    { lines: [] },
    { lines: Array.from({ length: MAX_QUOTE_LINES + 1 }, () => ({ listingId: id1, quantity: 1 })) },
    { lines: [{ listingId: 'not-a-uuid', quantity: 1 }] },
    { lines: [{ listingId: id1, quantity: 0 }] },
    { lines: [{ listingId: id1, quantity: 1.5 }] },
    { lines: [{ listingId: id1, quantity: 99 }, { listingId: id1.toUpperCase(), quantity: 1 }] },
  ]) assert.throws(() => normalizeQuoteLines(input), CheckoutQuoteError);
});

test('quote calculation uses only current catalogue INR minor-unit prices', () => {
  const lines = normalizeQuoteLines({ lines: [{ listingId: id1, quantity: 2 }, { listingId: id2, quantity: 1 }] });
  const quote = calculateCheckoutQuote(lines, products);
  assert.equal(quote.subtotalMinor, 139700);
  assert.equal(quote.lines[0].unitAmountMinor, 49900);
  assert.equal(quote.currencyCode, 'INR');
  assert.equal(quote.deliveryMinor, null);
  assert.equal(quote.totalMinor, null);
  assert.equal(quote.checkoutEnabled, false);
});

test('quote rejects unavailable products, variant-only prices and non-INR catalogue rows', () => {
  const line = [{ listingId: id1, quantity: 1 }];
  assert.throws(() => calculateCheckoutQuote(line, []), (error) => error.code === 'listing_unavailable');
  assert.throws(() => calculateCheckoutQuote(line, [{ ...products[0], priceIsFrom: true }]), (error) => error.code === 'price_unavailable');
  assert.throws(() => calculateCheckoutQuote(line, [{ ...products[0], currencyCode: 'USD' }]), (error) => error.code === 'market_unavailable');
});

test('quote rejects unsafe integer arithmetic', () => {
  assert.throws(() => calculateCheckoutQuote([{ listingId: id1, quantity: 2 }], [
    { ...products[0], priceMinor: Number.MAX_SAFE_INTEGER },
  ]), (error) => error.code === 'amount_out_of_range');
});

test('web and native submit separate options through the authenticated quote route at server prices', async () => {
  const small = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', large = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const variants = [{id:small,label:'Small',priceMinor:500,currencyCode:'INR',active:true},
    {id:large,label:'Large',priceMinor:900,currencyCode:'INR',active:true}];
  const source = fs.readFileSync(new URL('../src/pages/api/checkout/quote.ts',import.meta.url),'utf8');
  const compiled = ts.transpileModule(source.replaceAll('import.meta.env','env'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  const exports = {};
  const adapters = {
    '../../../lib/api/read-bounded-body': {readBoundedBody: async request => request.text()},
    '../../../lib/commerce/checkout-quote.js': quoteContract,
    '../../../lib/commerce/stock-review.js':stockReview,'../../../lib/commerce/return-policy-preview.js':returnPolicyPreview,'../../../lib/commerce/checkout-hold.js':checkoutHold,
    '../../../lib/supabase/proposed-commerce-rpc':{callProposedCommerceRpc:()=>{throw Error('disabled');}},
    '../../../lib/commerce/selection-quote.js': selections,
    '../../../lib/supabase/api-auth': {authenticateApiRequest: async (request,cookies) => ({state: request.headers.get('authorization') === 'Bearer synthetic-token' || cookies.signedIn ? 'authenticated' : 'unauthenticated'})},
    '../../../lib/marketplace/featured-products': {getMarketplaceProducts: async (_request,_cookies,limit,{listingIds}) => {
      assert.equal(limit,listingIds.length);
      return {state:'available',products:[{...products[0],priceIsFrom:true,variants},products[1]].filter(product=>listingIds.includes(product.id))};
    }},
  };
  new Function('require','exports','env',compiled)(name=>adapters[name],exports,{});
  const lines = [{listingId:id1,variantId:small,quantity:2,priceMinor:1},
    {listingId:id1.toUpperCase(),variantId:small.toUpperCase(),quantity:1},
    {listingId:id1,variantId:large,quantity:1},{listingId:id2,quantity:1}];
  for (const accessToken of [undefined,'synthetic-token']) {
    const fetchImpl = async (url,init) => exports.POST({request:new Request(url,init),cookies:{signedIn:!accessToken}});
    const options = {baseUrl:'https://test.example',fetchImpl,accessToken};
    const result = await requestCheckoutQuote(lines,options);
    assert.deepEqual(result.lines.map(line=>[line.variantLabel,line.quantity,line.unitAmountMinor]),[['Small',3,500],['Large',1,900],[undefined,1,39900]]);
    assert.equal(result.subtotalMinor,42300);
    assert.equal(result.checkoutEnabled,false);
    await assert.rejects(requestCheckoutQuote([{listingId:id2,variantId:small,quantity:1}],options),{status:422});
    await assert.rejects(requestCheckoutQuote([{listingId:id1,quantity:1}],options),{status:422});
  }
  await assert.rejects(requestCheckoutQuote(lines,{baseUrl:'https://test.example',fetchImpl:async(url,init)=>exports.POST({request:new Request(url,init),cookies:{}})}),{status:401});
  await assert.rejects(requestCheckoutQuote(lines,{baseUrl:'https://test.example',fetchImpl:async(url,init)=>{
    const response=await exports.POST({request:new Request(url,init),cookies:{signedIn:true}});
    const quote=await response.json();quote.lines[1].variantId=small;return Response.json(quote);
  }}),{status:503});
});
