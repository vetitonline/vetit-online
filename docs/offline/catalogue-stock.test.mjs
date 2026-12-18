import {prepareStockQuote} from './catalogue-stock.mjs';
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';

export async function testCatalogueStock(db){
 const id=uuid(),seller=uuid(),sku=uuid(),buyer=uuid(),attempt=uuid();
 const products=[{id,title:'Sample feed',sellerName:'Sample',category:'Feed',
  priceMinor:1250,currencyCode:'INR',priceIsFrom:false}];
 const owners=new Map([[id,seller]]);
 const cart={lines:[{listingId:id,quantity:1,unitAmountMinor:1,sku:uuid()},
                    {listingId:id,quantity:2}]};
 await db.query('insert into vetit_stock.inventory values ($1,4)',[sku]);
 await db.query("insert into vetit_stock.offers values ($1,$2,null,$3,'Sample feed',1250,true)",[sku,id,seller]);
 const prepare=()=>prepareStockQuote(db,cart,products,owners);
 await assert.rejects(prepareStockQuote(db,cart,products,new Map([[id,uuid()]])),/Refresh catalogue/);
 await assert.rejects(prepareStockQuote(db,cart,[{...products[0],priceIsFrom:true}],owners),/directly quotable/);
 const {quote,basket,accepted}=await prepare();
 assert.equal(quote.subtotalMinor,3750);
 assert.equal(quote.checkoutEnabled,false);
 assert.deepEqual(basket,{[sku]:3});
 assert.equal((await db.query('select 1 from vetit_stock.lines where sku=$1',[sku])).rowCount,0);
 await db.query('select vetit_stock.reserve($1,$2,$3)',[attempt,buyer,basket]);
 const place=()=>db.query('select vetit_stock.place_order($1,$2,$3) as id',[attempt,buyer,accepted]);
 await db.query('update vetit_stock.offers set unit_paise=1300 where sku=$1',[sku]);
 await assert.rejects(prepare(),/Refresh catalogue/);
 await assert.rejects(place(),/Refresh quote/);
 await db.query('update vetit_stock.offers set unit_paise=1250 where sku=$1',[sku]);
 const order=(await place()).rows[0].id;
 const saved=await db.query('select subtotal_paise from vetit_stock.orders where id=$1',[order]);
 assert.equal(saved.rows[0].subtotal_paise,String(quote.subtotalMinor));
 assert.equal((await db.query('select on_hand from vetit_stock.inventory where sku=$1',[sku])).rows[0].on_hand,1);
 console.log('Shared price review to stock hold and order passed');
}
