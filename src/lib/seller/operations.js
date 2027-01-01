import {readInitialStockCandidates} from './initial-stock.js';
import {attachPackingLists} from './packing-list.js';
import {assertFulfilmentPage,fulfilmentStatuses,parseFulfilmentQuery,fulfilmentQueryParams} from './fulfilment-queue.js';
const operationsRoles = new Set(['owner', 'admin', 'fulfillment_manager']);
const limit = 25;

async function recentRows(supabase, table, columns, businesses, timestamp, scope=null) {
  if (!businesses.length) return {state:'restricted', rows:[], more:false};
  try {
    let query=supabase.from(table).select(columns).in('business_id', businesses);
    if(scope?.kind==='exact')query=query.eq('id',scope.fulfilmentId);
    else if(scope?.kind==='page'){
      const statuses=fulfilmentStatuses(scope.view);
      if(statuses)query=query.in('status',statuses);
      if(scope.beforeAt)query=query.or(`created_at.lt."${scope.beforeAt}",and(created_at.eq."${scope.beforeAt}",id.lt.${scope.beforeId})`);
    }
    const max=scope?.kind==='exact'?1:limit;
    const {data, error} = await query.order(timestamp, {ascending:false}).order('id',{ascending:table!=='fulfilments'}).limit(max + 1);
    if (!error && Array.isArray(data) && data.length<=max+1 && data.every(row => businesses.includes(row.business_id))) {
      if(scope?.kind==='exact'&&data.length>1)throw Error('Ambiguous shipment');
      const section={state:'available', rows:data.slice(0,max), more:data.length>max};
      return assertFulfilmentPage(section,scope);
    }
  } catch { /* Keep each operational read independent. */ }
  return {state:'unavailable', rows:[], more:false};
}

/** Use only the request's RLS-bound seller client and verified active memberships. */
export async function readSellerOperations(supabase, memberships, initialStock=false, fulfilmentQuery=null) {
  const scope=parseFulfilmentQuery(fulfilmentQueryParams(fulfilmentQuery));
  const businesses = [...new Set(memberships.filter(row => operationsRoles.has(row.member_role)).map(row => row.business_id))];
  const [inventory, fulfilments] = await Promise.all([
    recentRows(supabase,'inventory_levels','id,business_id,product_variant_id,stock_location,quantity_on_hand,quantity_reserved,updated_at',businesses,'updated_at'),
    recentRows(supabase,'fulfilments','id,business_id,order_id,status,created_at,carrier,tracking_reference,shipped_at,delivered_at',businesses,'created_at',scope),
  ]);
  if(fulfilments.state==='available')fulfilments.rows=await attachPackingLists(supabase,fulfilments.rows);
  return {inventory,fulfilments,...(initialStock?{initialStock:await readInitialStockCandidates(supabase,businesses)}:{})};
}
