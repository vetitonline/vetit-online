import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {supportEnabled} from '../../../lib/support/intake.js';
import {supportNotificationsResponse} from '../../../lib/support/notifications.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=supportEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_SUPPORT_INTAKE);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return supportNotificationsResponse(request,auth,enabled,async action=>{
  if(auth.state!=='authenticated')return{data:null,error:true};
  if(action.kind==='list')return callProposedCommerceRpc(auth.supabase,'vetit_my_support_notifications',{p_before_at:action.beforeAt,p_before_case_id:action.beforeCaseId,p_before_version:action.beforeVersion});
  const args={p_case_id:action.caseId,p_version:action.version};
  return action.kind==='event'?callProposedCommerceRpc(auth.supabase,'vetit_my_support_notification',args):callProposedCommerceRpc(auth.supabase,'vetit_mark_support_notification_read',args);
 });
};
export const GET=handle;
export const POST=handle;
