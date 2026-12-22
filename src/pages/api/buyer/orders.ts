import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import { createBuyerOrderHistoryHandler,readRecordedPaymentStatus } from '../../../lib/buyer/order-history.js';
export const prerender=false;
// Default off. getSupabasePublicConfig independently refuses non-Test projects.
// The RPC proposal must be approved and installed in Test before opt-in.
export const GET=createBuyerOrderHistoryHandler({
  authenticate:authenticateApiRequest,
  ...(import.meta.env.DEV && import.meta.env.VETIT_TEST_ORDER_PAYMENT_STATUS==='true'
    ? {readPaymentStatus:readRecordedPaymentStatus}:{}),
});
