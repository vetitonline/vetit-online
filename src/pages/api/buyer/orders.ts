import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {allowTestReturnIntake} from '../../../lib/buyer/return-intake.js';
import {allowTestCancellationIntake} from '../../../lib/buyer/cancellation-intake.js';
import { createBuyerOrderHistoryHandler,readRecordedPaymentStatus } from '../../../lib/buyer/order-history.js';
export const prerender=false;
// Default off. getSupabasePublicConfig independently refuses non-Test projects.
// The RPC proposal must be approved and installed in Test before opt-in.
export const GET=createBuyerOrderHistoryHandler({
  authenticate:authenticateApiRequest,
  ...(allowTestReturnIntake(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_RETURN_INTAKE)?{
    readReturnIntakes:async({auth,orderId})=>{
     const {data,error}=await callProposedCommerceRpc(auth.supabase,'vetit_buyer_return_intakes',{p_order_id:orderId});
     return error?{state:'unavailable'}:data;
    }
  }:{}),
  ...(allowTestCancellationIntake(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_CANCELLATION_INTAKE)?{
    readCancellationStatus:async({auth,orderId})=>{
     const {data,error}=await callProposedCommerceRpc(auth.supabase,'vetit_buyer_cancellation_status',{p_order_id:orderId});
     return error?{state:'unavailable'}:data;
    }
  }:{}),
  ...(import.meta.env.DEV && import.meta.env.VETIT_TEST_ORDER_PAYMENT_STATUS==='true'
    ? {readPaymentStatus:readRecordedPaymentStatus}:{}),
});
