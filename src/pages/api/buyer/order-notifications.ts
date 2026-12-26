import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {orderNotificationsEnabled,orderNotificationsResponse} from '../../../lib/buyer/order-notifications.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=orderNotificationsEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_ORDER_NOTIFICATIONS);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return orderNotificationsResponse(request,auth,enabled,async action=>{
  if(auth.state!=='authenticated')return{data:null,error:true};
  if(action.kind==='list')return callProposedCommerceRpc(auth.supabase,'vetit_my_order_notifications',{p_before_at:action.beforeAt,p_before_source:action.beforeSource,p_before_id:action.beforeId});
  const args={p_source:action.source,p_reference_id:action.referenceId};
  return action.kind==='event'?callProposedCommerceRpc(auth.supabase,'vetit_my_order_notification',args):callProposedCommerceRpc(auth.supabase,'vetit_mark_order_notification_read',args);
 });
};
export const GET=handle;
export const POST=handle;
