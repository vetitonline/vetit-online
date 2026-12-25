import {normalizeInitialStockSection} from './initial-stock.js';
import {inventoryRevision} from './inventory-actions.js';
import {normalizePackingList} from './packing-list.js';
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const str = value => typeof value === 'string';
const nullable = value => value === null || str(value);
const quantity = value => Number.isSafeInteger(value) && value >= 0;
const date = value => str(value) && Number.isFinite(Date.parse(value));
const optionalDate = value => value === null || date(value);
const statuses = new Set(['pending','packed','shipped','delivered','cancelled']);
const pick = (row, keys) => Object.fromEntries(keys.map(key => [key,row[key]]));
const common = row => row && uuid(row.id) && uuid(row.business_id) && nullable(row.business_name);

function stock(row) {
 if (!common(row) || !uuid(row.product_variant_id) || !nullable(row.seller_sku) || !nullable(row.stock_location)
    || !quantity(row.quantity_on_hand) || !quantity(row.quantity_reserved) || row.quantity_reserved > row.quantity_on_hand) throw Error('Invalid stock row');
 return {...pick(row,['id','business_id','business_name','product_variant_id','seller_sku','stock_location','quantity_on_hand','quantity_reserved']),updated_at:inventoryRevision(row.updated_at)};
}
function fulfilment(row) {
 if (!common(row) || !uuid(row.order_id) || !statuses.has(row.status) || !date(row.created_at)
    || !nullable(row.carrier) || !nullable(row.tracking_reference) || !optionalDate(row.shipped_at) || !optionalDate(row.delivered_at)) throw Error('Invalid fulfilment row');
 return {...pick(row,['id','business_id','business_name','order_id','status','created_at','carrier','tracking_reference','shipped_at','delivered_at']),packing_list:normalizePackingList(row.packing_list)};
}
export function normalizeSellerOperations(body) {
 if (body?.apiVersion !== 1) throw Error('Invalid operations version');
 function section(value, normalize) {
  if (!value || !['available','restricted','unavailable'].includes(value.state) || !Array.isArray(value.rows)
      || value.rows.length > 25 || typeof value.more !== 'boolean'
      || (value.state !== 'available' && (value.rows.length || value.more))) throw Error('Invalid operations section');
  const rows=value.rows.map(normalize);
  if(new Set(rows.map(row=>row.id)).size!==rows.length)throw Error('Duplicate operations rows');
  return {state:value.state,rows,more:value.more};
 }
 return {apiVersion:1,...(body.dispatchAddress===true?{dispatchAddress:true}:{}),forwardActions:body.forwardActions===true,inventoryActions:body.inventoryActions===true,...(body.initialStock!==undefined?{initialStock:normalizeInitialStockSection(body.initialStock)}:{}),inventory:section(body.inventory,stock),fulfilments:section(body.fulfilments,fulfilment)};
}
