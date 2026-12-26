import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {paymentNotificationsEnabled,paymentNotificationsResponse} from '../../../lib/buyer/payment-notifications.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=paymentNotificationsEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_PAYMENT_NOTIFICATIONS);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return paymentNotificationsResponse(request,auth,enabled,async action=>{
  if(auth.state!=='authenticated')return{data:null,error:true};
  if(action.kind==='list')return callProposedCommerceRpc(auth.supabase,'vetit_my_payment_notifications',{p_before_at:action.beforeAt,p_before_source:action.beforeSource,p_before_order:action.beforeOrder,p_before_id:action.beforeId});
  const args={p_source:action.source,p_order_id:action.orderId,p_reference_id:action.referenceId};
  return action.kind==='event'?callProposedCommerceRpc(auth.supabase,'vetit_my_payment_notification',args):callProposedCommerceRpc(auth.supabase,'vetit_mark_payment_notification_read',args);
 });
};
export const GET=handle;
export const POST=handle;
