import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../lib/supabase/database.types';
import { getSupabasePublicConfig } from '../../lib/supabase/config';
import { authenticateApiRequest } from '../../lib/supabase/api-auth';
import { isSameOriginMutation } from '../../lib/api/request-security.js';
import { readJsonBody } from '../../lib/api/json-body.js';
import { AppointmentLifecycleError, appointmentActorMatches, appointmentId, normalizeAppointmentCommand, normalizeAvailabilityBatch, projectAvailabilityBatchReceipt } from '../../lib/services/appointment-lifecycle.js';
import {projectProviderAvailability,projectProviderBatchProbe,normalizeProviderCalendarQuery,projectProviderCalendar} from '../../lib/services/provider-availability.js';
import {projectAppointmentNotifications} from '../../lib/services/appointment-notifications.js';
import { appointmentRpcStatus, callAppointmentLifecycle } from '../../lib/services/appointment-lifecycle-api';
const json = (state: string, status: number, data?: unknown) => new Response(JSON.stringify({ apiVersion: 1, state, ...(data ? { data } : {}) }), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'Vary':'Authorization, Cookie', 'X-Content-Type-Options': 'nosniff' },
});
export const prerender = false;
export const GET: APIRoute = async ({ request, cookies, url }) => {
  const service = url.searchParams.get('serviceListingId');
  if (service !== null) {
    if(url.searchParams.size!==1)return json('invalid_request',400);
    try {
      const serviceId = appointmentId(service);
      const config = getSupabasePublicConfig();
      if (!config) return json('unavailable', 503);
      const client = createClient<Database>(config.url, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const result = await callAppointmentLifecycle(client, 'appointment_lifecycle_policy', { p_service_listing_id: serviceId });
      if (result.error) return json('unavailable', appointmentRpcStatus(result.error.code));
      if (!result.data) return json('unavailable', 503);
      return json('available', 200, result.data);
    } catch (error) { return json('invalid_request', error instanceof AppointmentLifecycleError ? error.status : 503); }
  }
  const auth = await authenticateApiRequest(request, cookies);
  if (auth.state !== 'authenticated') return json(auth.state === 'unavailable' ? 'unavailable' : 'unauthorized', auth.state === 'unavailable' ? 503 : 401);
  if (!appointmentActorMatches(request,auth.user.id)) return json('unauthorized',401);
  try {
    const business = url.searchParams.get('businessId');
    const view=url.searchParams.get('view');
    if(view==='availabilityCalendar'){
      const params=url.searchParams;
      const keys=['view','businessId','localDate','afterStart','afterId','slotId'];
      if(!business||!params.has('localDate')||[...params.keys()].some(k=>!keys.includes(k)||params.getAll(k).length!==1))return json('invalid_request',422);
      const businessId=appointmentId(business);
      const query=normalizeProviderCalendarQuery({localDate:params.get('localDate'),afterStart:params.get('afterStart'),afterId:params.get('afterId'),slotId:params.get('slotId')});
      const result=await callAppointmentLifecycle(auth.supabase,'appointment_provider_calendar',{p_business_id:businessId,p_local_date:query.localDate,p_after_start:query.afterStart,p_after_id:query.afterId,p_slot_id:query.slotId});
      if(result.error)return json('unavailable',appointmentRpcStatus(result.error.code));
      return json('available',200,projectProviderCalendar(result.data,businessId,auth.user.id,query));
    }
    if(view==='availability'){
      if(!business||url.searchParams.size!==2)return json('invalid_request',422);
      const businessId=appointmentId(business);
      const result=await callAppointmentLifecycle(auth.supabase,'appointment_provider_availability',{p_business_id:businessId});
      if(result.error)return json('unavailable',appointmentRpcStatus(result.error.code));
      return json('available',200,projectProviderAvailability(result.data,businessId,auth.user.id));
    }
    if(view!==null&&(view!=='notifications'||business!==null))return json('invalid_request',422);
    if(view==='notifications'&&request.headers.get('x-vetit-expected-user')===null)return json('unauthorized',401);
    const result = await callAppointmentLifecycle(auth.supabase, 'appointment_lifecycle_dashboard', { p_business_id: business ? appointmentId(business) : null });
    if (result.error) return json('unavailable', appointmentRpcStatus(result.error.code));
    if (!result.data) return json('unavailable', 503);
    return json('available', 200, view==='notifications'?projectAppointmentNotifications(result.data,auth.user.id):{...result.data,actorId:auth.user.id});
  } catch (error) { return json('unavailable', error instanceof AppointmentLifecycleError ? error.status : 503); }
};
export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isSameOriginMutation(request)) return json('forbidden', 403);
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return json('invalid_request', 415);
  const auth = await authenticateApiRequest(request, cookies);
  if (auth.state !== 'authenticated') return json(auth.state === 'unavailable' ? 'unavailable' : 'unauthorized', auth.state === 'unavailable' ? 503 : 401);
  if (!appointmentActorMatches(request,auth.user.id)) return json('unauthorized',401);
  const body = await readJsonBody(request, 8192);
  if (!body.ok) return json('invalid_request', body.status);
  try {
    const params=new URL(request.url).searchParams;
    if(params.size){
      if(params.size!==2||params.get('view')!=='availabilityBatch'||!params.get('businessId'))return json('invalid_request',422);
      if(request.headers.get('x-vetit-expected-user')!==auth.user.id)return json('unauthorized',401);
      const businessId=appointmentId(params.get('businessId')),command=normalizeAvailabilityBatch(body.value);
      const result=await callAppointmentLifecycle(auth.supabase,'appointment_provider_batch_probe',{p_business_id:businessId,p_command:command});
      if(result.error)return json('unavailable',appointmentRpcStatus(result.error.code));
      return json('available',200,projectProviderBatchProbe(result.data,businessId,auth.user.id,command));
    }
    const command = normalizeAppointmentCommand(body.value);
    if(command.action==='scheduleBatch'&&request.headers.get('x-vetit-expected-user')!==auth.user.id)return json('unauthorized',401);
    const result = await callAppointmentLifecycle(auth.supabase, 'appointment_lifecycle_command', { p_command: command });
    if (result.error) return json('unavailable', appointmentRpcStatus(result.error.code));
    if (!result.data) return json('unavailable', 503);
    return json('accepted', 200, command.action==='scheduleBatch'?projectAvailabilityBatchReceipt(result.data,command):result.data);
  } catch (error) { return json('invalid_request', error instanceof AppointmentLifecycleError ? error.status : 503); }
};
