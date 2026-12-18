// Offline server adapter. Products and seller IDs must come from trusted
// catalogue reads. Never accept these arguments from a browser or phone.
import {normalizeQuoteLines,calculateCheckoutQuote} from '../../src/lib/commerce/checkout-quote.js';

export async function prepareStockQuote(db,cart,products,sellerByListing){
 const lines=normalizeQuoteLines(cart);
 const quote=calculateCheckoutQuote(lines,products);
 const ids=lines.map(line=>line.listingId);
 const result=await db.query(`
   select sku,listing,seller,title,unit_paise from vetit_stock.offers
   where eligible and variant is null and listing=any($1::uuid[])
 `,[ids]);
 const offers=new Map(result.rows.map(row=>[row.listing,row]));
 const basket={}, accepted={};
 for(const line of quote.lines){
  const row=offers.get(line.listingId);
  if(!row || sellerByListing.get(line.listingId)!==row.seller ||
     row.title!==line.title || String(line.unitAmountMinor)!==row.unit_paise ||
     line.unitAmountMinor<=0) throw Error('Refresh catalogue');
  basket[row.sku]=line.quantity;
  accepted[row.sku]={listing:row.listing,variant:null,seller:row.seller,
    qty:line.quantity,unitPaise:line.unitAmountMinor};
 }
 // Only quote is for display. Retain the other fields server-side.
 return {quote,basket,accepted};
}
