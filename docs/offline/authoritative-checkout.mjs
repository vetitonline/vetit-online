import { calculateSelectionQuote, selectionKey } from '../../src/lib/commerce/selection-quote.js';
import { acceptedCheckoutLines, buyerCheckoutContext, requireAcceptedPrices } from './buyer-checkout.mjs';

/** Internal Test quote resolver. Does not hold stock or expose warehouse quantities. */
async function resolveCheckout(db, cart, products, sellerByListing, checkAvailability = true) {
  const quote = calculateSelectionQuote(cart, products);
  const {rows} = await db.query(`
    select requested.listing, requested.variant, inventory.*
    from unnest($1::uuid[], $2::uuid[]) as requested(listing, variant)
    cross join lateral vetit_stock.resolve_inventory(requested.listing, requested.variant) inventory
  `, [quote.lines.map(line => line.listingId), quote.lines.map(line => line.variantId)]);
  const inventory = new Map(rows.map(row => [selectionKey(row.listing,row.variant),row]));
  if (inventory.size !== rows.length) throw new Error('Inventory mapping unavailable');
  const accepted = {};
  for (const line of quote.lines) {
    const row = inventory.get(selectionKey(line.listingId,line.variantId));
    if (!row || row.seller !== sellerByListing.get(line.listingId) || row.title !== line.title
      || String(row.unit_paise) !== String(line.unitAmountMinor) || line.unitAmountMinor <= 0
      || Object.hasOwn(accepted,row.sku)) throw new Error('Refresh catalogue and inventory');
    if (checkAvailability && (!Number.isSafeInteger(row.available) || row.available < line.quantity)) throw new Error('Stock unavailable');
    accepted[row.sku] = {listing:line.listingId,variant:line.variantId,seller:row.seller,qty:line.quantity,unitPaise:line.unitAmountMinor};
  }
  return {quote, accepted};
}

export async function prepareAuthoritativeCheckout(db, cart, products, sellerByListing) {
  return (await resolveCheckout(db,cart,products,sellerByListing)).quote;
}

// Internal Test candidate only. The authenticated server supplies the client,
// verified Auth result and catalogue reader. The order writer requires the
// guarded disposable SQL candidate. No browser access, payments or shipping.
export function createAuthoritativeReservations({db, auth, readCatalogue}) {
  const {buyer, attemptId} = buyerCheckoutContext(auth);
  return {
    async reserve(input) {
      const attempt = attemptId(input);
      const {lines, amounts} = acceptedCheckoutLines(input);
      const {products, sellerByListing} = await readCatalogue([...new Set(lines.map(line => line.listingId))]);
      // The SQL write checks availability atomically after handling a same-attempt retry.
      const {quote, accepted} = await resolveCheckout(db, {lines}, products, sellerByListing, false);
      requireAcceptedPrices(quote, amounts);
      const {rows:[row]} = await db.query('select vetit_stock.reserve_authoritative($1,$2,$3) as expires_at', [attempt,buyer,accepted]);
      return {attemptId:attempt, expiresAt:row.expires_at, quote};
    },
    async cancel(input) {
      await db.query('select vetit_stock.release_authoritative($1,$2)', [attemptId(input),buyer]);
      return {state:'released'};
    },
    async placeOrder(input) {
      const {rows:[row]} = await db.query('select vetit_stock.confirm_authoritative($1,$2) as id', [attemptId(input),buyer]);
      return {orderId:row.id};
    },
  };
}
