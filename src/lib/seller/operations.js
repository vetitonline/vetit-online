import {readInitialStockCandidates} from './initial-stock.js';
import {attachPackingLists} from './packing-list.js';
const operationsRoles = new Set(['owner', 'admin', 'fulfillment_manager']);
const limit = 25;

async function recentRows(supabase, table, columns, businesses, timestamp) {
  if (!businesses.length) return {state:'restricted', rows:[], more:false};
  try {
    const {data, error} = await supabase.from(table).select(columns).in('business_id', businesses)
      .order(timestamp, {ascending:false}).order('id').limit(limit + 1);
    if (!error && Array.isArray(data) && data.every(row => businesses.includes(row.business_id))) {
      return {state:'available', rows:data.slice(0, limit), more:data.length > limit};
    }
  } catch { /* Keep each operational read independent. */ }
  return {state:'unavailable', rows:[], more:false};
}

/** Use only the request's RLS-bound seller client and verified active memberships. */
export async function readSellerOperations(supabase, memberships, initialStock=false) {
  const businesses = [...new Set(memberships.filter(row => operationsRoles.has(row.member_role)).map(row => row.business_id))];
  const [inventory, fulfilments] = await Promise.all([
    recentRows(supabase,'inventory_levels','id,business_id,product_variant_id,stock_location,quantity_on_hand,quantity_reserved,updated_at',businesses,'updated_at'),
    recentRows(supabase,'fulfilments','id,business_id,order_id,status,created_at,carrier,tracking_reference,shipped_at,delivered_at',businesses,'created_at'),
  ]);
  if(fulfilments.state==='available')fulfilments.rows=await attachPackingLists(supabase,fulfilments.rows);
  return {inventory,fulfilments,...(initialStock?{initialStock:await readInitialStockCandidates(supabase,businesses)}:{})};
}
