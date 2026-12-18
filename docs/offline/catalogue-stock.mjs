// Offline server adapter. Products and seller IDs must come from trusted
// catalogue reads. Never accept these arguments from a browser or phone.
import {calculateSelectionQuote,selectionKey} from '../../src/lib/commerce/selection-quote.js';

export async function prepareStockQuote(db,cart,products,sellerByListing){
 const quote=calculateSelectionQuote(cart,products);
 const ids=quote.lines.map(line=>line.listingId);
 const result=await db.query(`
   select o.sku,o.listing,o.variant,o.seller,o.title,o.unit_paise
   from vetit_stock.offers o
   join unnest($1::uuid[],$2::uuid[]) as requested(listing,variant)
     on o.listing=requested.listing and o.variant is not distinct from requested.variant
   where o.eligible
 `,[ids,quote.lines.map(line=>line.variantId)]);
 const offers=new Map(result.rows.map(row=>[selectionKey(row.listing,row.variant),row]));
 const basket={}, accepted={};
 for(const line of quote.lines){
  const row=offers.get(selectionKey(line.listingId,line.variantId));
  if(!row || sellerByListing.get(line.listingId)!==row.seller ||
     row.title!==line.title || String(line.unitAmountMinor)!==row.unit_paise ||
     line.unitAmountMinor<=0) throw Error('Refresh catalogue');
  basket[row.sku]=line.quantity;
  accepted[row.sku]={listing:row.listing,variant:row.variant,seller:row.seller,
    qty:line.quantity,unitPaise:line.unitAmountMinor};
 }
 // Only quote is for display. Retain the other fields server-side.
 return {quote,basket,accepted};
}
