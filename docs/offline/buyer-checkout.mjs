import { normalizeSelectionLines, selectionKey } from '../../src/lib/commerce/selection-quote.js';
import { prepareStockQuote } from './catalogue-stock.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Offline only. The server must supply an already verified Auth result and a
// request-scoped catalogue reader. The caller cannot supply a buyer or a SKU.
export function buyerCheckoutContext(auth) {
  if (auth?.state !== 'authenticated' || typeof auth.user?.id !== 'string' || !uuid.test(auth.user.id)) {
    throw new Error('Verified buyer session required');
  }
  const buyer = auth.user.id.toLowerCase();
  function attemptId(input) {
    if (typeof input?.attemptId !== 'string' || !uuid.test(input.attemptId)) throw new Error('Invalid checkout attempt');
    return input.attemptId.toLowerCase();
  }
  return {buyer, attemptId};
}

export function acceptedCheckoutLines(input) {
  const lines = normalizeSelectionLines(input);
  const amounts = new Map();
  for (const line of input.lines) {
    const key = selectionKey(line.listingId.toLowerCase(), line.variantId?.toLowerCase());
    const amount = line.expectedUnitAmountMinor;
    if (!Number.isSafeInteger(amount) || amount <= 0 || (amounts.has(key) && amounts.get(key) !== amount)) {
      throw new Error('Review current prices');
    }
    amounts.set(key, amount);
  }
  return {lines, amounts};
}

export function requireAcceptedPrices(quote, amounts) {
  if (quote.lines.some(line => line.unitAmountMinor !== amounts.get(selectionKey(line.listingId, line.variantId)))) {
    throw new Error('Review current prices');
  }
}

export function createBuyerCheckout({db, auth, readCatalogue}) {
  const {buyer, attemptId} = buyerCheckoutContext(auth);
  return {
    async reserve(input) {
      const attempt = attemptId(input);
      const {lines, amounts} = acceptedCheckoutLines(input);
      const {products, sellerByListing} = await readCatalogue([...new Set(lines.map(line => line.listingId))]);
      const {quote, basket, accepted} = await prepareStockQuote(db, {lines}, products, sellerByListing);
      requireAcceptedPrices(quote, amounts);
      const {rows:[row]} = await db.query('select vetit_stock.reserve_order($1,$2,$3,$4) as expires_at', [attempt,buyer,basket,accepted]);
      return {attemptId:attempt, expiresAt:row.expires_at, quote};
    },
    async cancel(input) {
      const {rows:[row]} = await db.query('select vetit_stock.finish($1,$2,false) as state', [attemptId(input),buyer]);
      return {state:row.state};
    },
    async placeOrder(input) {
      const {rows:[row]} = await db.query('select vetit_stock.place_reserved_order($1,$2) as id', [attemptId(input),buyer]);
      return {orderId:row.id};
    },
  };
}
