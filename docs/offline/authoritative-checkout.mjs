import { calculateSelectionQuote, selectionKey } from '../../src/lib/commerce/selection-quote.js';

/** Internal, read-only Test candidate. This does not hold stock or expose warehouse quantities. */
export async function prepareAuthoritativeCheckout(db, cart, products, sellerByListing) {
  const quote = calculateSelectionQuote(cart, products);
  const {rows} = await db.query(`
    select requested.listing, requested.variant, inventory.*
    from unnest($1::uuid[], $2::uuid[]) as requested(listing, variant)
    cross join lateral vetit_stock.resolve_inventory(requested.listing, requested.variant) inventory
  `, [quote.lines.map(line => line.listingId), quote.lines.map(line => line.variantId)]);
  const inventory = new Map(rows.map(row => [selectionKey(row.listing,row.variant),row]));
  if (inventory.size !== rows.length) throw new Error('Inventory mapping unavailable');
  for (const line of quote.lines) {
    const row = inventory.get(selectionKey(line.listingId,line.variantId));
    if (!row || row.seller !== sellerByListing.get(line.listingId) || row.title !== line.title
      || String(row.unit_paise) !== String(line.unitAmountMinor)) throw new Error('Refresh catalogue and inventory');
    if (!Number.isSafeInteger(row.available) || row.available < line.quantity) throw new Error('Stock unavailable');
  }
  return quote;
}
