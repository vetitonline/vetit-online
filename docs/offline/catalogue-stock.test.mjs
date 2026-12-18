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

 await testVariantOrder(db);
}

async function testVariantOrder(db){
 const id=uuid(), seller=uuid(), buyer=uuid(), attempt=uuid();
 const small=uuid(),large=uuid(),skuA=uuid(),skuB=uuid();
 const options=[
  {id:small,active:true,label:'1 kg',priceMinor:10000,currencyCode:'INR'},
  {id:large,active:true,label:'5 kg',priceMinor:42500,currencyCode:'INR'},
  {id:uuid(),active:false,label:'Old pack',priceMinor:500,currencyCode:'INR'}
 ];
 const products=[{id,title:'Feed',category:'Food',sellerName:'Test seller',priceIsFrom:true,
  variants:options,currencyCode:'INR',priceMinor:10000}];
 const owners=new Map([[id,seller]]);
 const line=(variantId,quantity=1)=>({listingId:id,variantId,quantity,priceMinor:1,sku:skuA});
 const prepare=(...lines)=>prepareStockQuote(db,{lines},products,owners);
 for(const [sku,variant,qty,price] of [[skuA,small,5,10000],[skuB,large,1,42500]]){
  await db.query('insert into vetit_stock.inventory values ($1,$2)',[sku,qty]);
  await db.query("insert into vetit_stock.offers values ($1,$2,$3,$4,'Feed',$5,true)",
   [sku,id,variant,seller,price]);
 }
 await assert.rejects(prepare(line(null)),{code:'variant_required'});
 for(const wrong of [uuid(),options[2].id]){
  await assert.rejects(prepare(line(wrong)),{code:'variant_unavailable'});
 }
 await assert.rejects(prepare(line(small,99),line(small)),{code:'invalid_line'});
 const excessive=await prepare(line(small),line(large,2));
 const reserve=(key,items)=>db.query('select vetit_stock.reserve($1,$2,$3)',[key,buyer,items]);
 await assert.rejects(reserve(uuid(),excessive.basket),/Stock unavailable/);
 const {basket,accepted,quote}=await prepare(line(small),line(large),line(small.toUpperCase()));
 assert.deepEqual(basket,{[skuA]:2,[skuB]:1});
 assert.deepEqual(quote.lines.map(row=>row.variantLabel),['1 kg','5 kg']);
 assert.equal(quote.subtotalMinor,62500);
 assert.equal(quote.checkoutEnabled,false);
 await reserve(attempt,basket);
 const order=await db.query('select vetit_stock.place_order($1,$2,$3) as id',[attempt,buyer,accepted]);
 const saved=await db.query(`select variant,qty,unit_paise,on_hand from vetit_stock.order_items
  join vetit_stock.inventory using(sku) where order_id=$1 order by unit_paise`,[order.rows[0].id]);
 assert.deepEqual(saved.rows,[
  {variant:small,qty:2,unit_paise:'10000',on_hand:3},
  {variant:large,qty:1,unit_paise:'42500',on_hand:0}
 ]);
 console.log('Variant selection, limits, separate stock, subtotal and order snapshots passed');
}
