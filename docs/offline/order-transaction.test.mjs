// Run only inside the disposable database created for stock-race.mjs.
import {randomUUID as uuid} from 'node:crypto';
import assert from 'node:assert/strict';

export async function testOrders(a,b){
 const buyer=uuid(), attempt=uuid(), first=uuid(), second=uuid();
 const quote={}, basket={[first]:2,[second]:1};
 for(const sku of [first,second]){
  const listing=uuid(),variant=sku===first?null:uuid(),seller=uuid();
  const unitPaise=sku===first?1200:599;
  quote[sku]={listing,variant,seller,qty:basket[sku],unitPaise};
  await a.query('insert into vetit_stock.inventory values ($1,3)',[sku]);
  await a.query("insert into vetit_stock.offers values ($1,$2,$3,$4,'Test item',$5,true)",
    [sku,listing,variant,seller,unitPaise]);
 }
 await a.query('select vetit_stock.reserve($1,$2,$3)',[attempt,buyer,basket]);
 const order=(client,user=buyer,prices=quote)=>client.query(
  'select vetit_stock.place_order($1,$2,$3) as id',[attempt,user,prices]);
 const changed={...quote,[first]:{...quote[first],unitPaise:1}};
 await assert.rejects(order(a,uuid()),/Attempt unavailable/);
 await assert.rejects(order(a,buyer,changed),/Refresh quote/);
 await a.query('update vetit_stock.offers set eligible=false where sku=$1',[first]);
 await assert.rejects(order(a),/Refresh quote/);
 await a.query('update vetit_stock.offers set eligible=true where sku=$1',[first]);

 // Force an error after the stock deduction and header insert.
 await a.query("alter table vetit_stock.order_items add constraint simulate_item_failure check (unit_paise <> 599)");
 await assert.rejects(order(a),/simulate_item_failure/);
 const state=async()=> (await b.query(`
  select h.state, i.on_hand as first, j.on_hand as second,
    (select count(*)::int from vetit_stock.orders where attempt=$1) as orders,
    (select count(*)::int from vetit_stock.order_items where sku in ($2,$3)) as items
  from vetit_stock.holds h, vetit_stock.inventory i, vetit_stock.inventory j
  where h.attempt=$1 and i.sku=$2 and j.sku=$3`,[attempt,first,second])).rows[0];
 assert.deepEqual(await state(),{state:'held',first:3,second:3,orders:0,items:0});
 await a.query('alter table vetit_stock.order_items drop constraint simulate_item_failure');
 console.log('Buyer, price, eligibility and full order rollback passed');

 const [one,two]=await Promise.all([order(a),order(b)]);
 const id=one.rows[0].id;
 assert.equal(id,two.rows[0].id);
 assert.deepEqual(await state(),{state:'consumed',first:1,second:2,orders:1,items:2});
 await assert.rejects(order(b,buyer,changed),/Attempt already used/);
 await assert.rejects(order(b,uuid()),/Attempt unavailable/);
 await a.query("update vetit_stock.offers set title='Changed',unit_paise=99 where sku=$1",[second]);
 assert.equal((await order(b)).rows[0].id,id);
 const saved=(await a.query(`select subtotal_paise, title, seller, variant, unit_paise
  from vetit_stock.orders o join vetit_stock.order_items i on o.id=i.order_id
  where o.id=$1 and i.sku=$2`,[id,second])).rows[0];
 assert.deepEqual(saved,{subtotal_paise:'2999',title:'Test item',seller:quote[second].seller,
  variant:quote[second].variant,unit_paise:'599'});
 console.log('Duplicate order, exact subtotal and saved seller/variant snapshot passed');
}
