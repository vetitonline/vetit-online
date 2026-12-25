import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {allowTestCancellationIntake} from '../../../lib/buyer/cancellation-intake.js';
import { createBuyerOrderHistoryHandler,readRecordedPaymentStatus } from '../../../lib/buyer/order-history.js';
export const prerender=false;
// Default off. getSupabasePublicConfig independently refuses non-Test projects.
// The RPC proposal must be approved and installed in Test before opt-in.
export const GET=createBuyerOrderHistoryHandler({
  authenticate:authenticateApiRequest,
  ...(allowTestCancellationIntake(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_CANCELLATION_INTAKE)?{
    readCancellationStatus:async({auth,orderId})=>{
     const {data,error}=await callProposedCommerceRpc(auth.supabase,'vetit_buyer_cancellation_status',{p_order_id:orderId});
     return error?{state:'unavailable'}:data;
    }
  }:{}),
  ...(import.meta.env.DEV && import.meta.env.VETIT_TEST_ORDER_PAYMENT_STATUS==='true'
    ? {readPaymentStatus:readRecordedPaymentStatus}:{}),
});
