const limit = 25;

export async function readAdminOrders(auth) {
  if (auth.state !== 'authenticated') return {state:auth.state, orders:[], more:false};
  if (![true, 'true'].includes(auth.user.app_metadata?.vetit_admin)) return {state:'forbidden', orders:[], more:false};
  try {
    const {data, error} = await auth.supabase.rpc('read_test_admin_order_overview');
    if (!error && Array.isArray(data) && data.length <= limit + 1) {
      const orders = data.slice(0, limit).map(row => {
        if (typeof row.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.id)
          || typeof row.order_status !== 'string' || !/^[a-z_]{1,32}$/.test(row.order_status)
          || typeof row.market_code !== 'string' || !/^[A-Z]{2}$/.test(row.market_code)
          || typeof row.currency_code !== 'string' || !/^[A-Z]{3}$/.test(row.currency_code)
          || !Number.isSafeInteger(row.total_minor) || row.total_minor < 0
          || typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at))) throw new Error();
        return {id:row.id, orderStatus:row.order_status, market:row.market_code, currency:row.currency_code, totalMinor:row.total_minor, createdAt:row.created_at};
      });
      return {state:'available', orders, more:data.length > limit};
    }
  } catch { /* Keep provider diagnostics off the page. */ }
  return {state:'unavailable', orders:[], more:false};
}
