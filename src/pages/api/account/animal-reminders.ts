import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import {remindersEnabled,reminderResponse} from '../../../lib/buyer/animal-reminders.js';
export const prerender=false;
const handle:APIRoute=async({request,cookies})=>{
 const enabled=remindersEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_ANIMAL_REMINDERS,import.meta.env.VETIT_TEST_ANIMAL_PROFILES);
 const auth=enabled?await authenticateApiRequest(request,cookies):{state:'unavailable' as const};
 return reminderResponse(request,auth,enabled,async c=>{
  if(auth.state!=='authenticated')return {data:null,error:true};
  return c?callProposedCommerceRpc(auth.supabase,'vetit_animal_reminder_command',{p_command:c}):callProposedCommerceRpc(auth.supabase,'vetit_my_animal_reminders',{});
 });
};
export const GET=handle;
export const POST=handle;
