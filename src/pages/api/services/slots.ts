import { createClient } from '@supabase/supabase-js';
import type { APIRoute } from 'astro';
import type { Database } from '../../../lib/supabase/database.types';
import {
  APPOINTMENT_SLOT_PAGE_LIMIT,
  APPOINTMENT_DAY_PAGE_LIMIT,
  APPOINTMENT_SLOTS_API_VERSION,
  AppointmentSlotQueryError,
  parseAppointmentSlotQuery,
} from '../../../lib/services/appointment-slots.js';
import { getSupabasePublicConfig } from '../../../lib/supabase/config';

export const prerender = false;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  },
});

/** Public, bounded availability read. RLS exposes only eligible future slots. */
export const GET: APIRoute = async ({ url }) => {
  let query;
  try {
    query = parseAppointmentSlotQuery(url.searchParams);
  } catch (error) {
    if (error instanceof AppointmentSlotQueryError) {
      return json({ apiVersion: APPOINTMENT_SLOTS_API_VERSION, state: 'invalid_request', message: error.message }, 400);
    }
    return json({ apiVersion: APPOINTMENT_SLOTS_API_VERSION, state: 'unavailable' }, 503);
  }

  const config = getSupabasePublicConfig();
  if (!config) return json({ apiVersion: APPOINTMENT_SLOTS_API_VERSION, state: 'unavailable' }, 503);
  try {
    const supabase = createClient<Database>(config.url, config.publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const limit=query.mode==='day'?APPOINTMENT_DAY_PAGE_LIMIT:query.mode==='slot'?1:APPOINTMENT_SLOT_PAGE_LIMIT;
    let read=supabase.from('appointment_slots')
      .select('id,service_listing_id,starts_at,ends_at')
      .eq('service_listing_id', query.serviceListingId)
      .eq('status', 'available')
      .gt('starts_at', new Date().toISOString())
      .gte('starts_at', query.from)
      .lt('starts_at', query.to)
      .order('starts_at', { ascending: true }).order('id',{ascending:true});
    if(query.mode==='slot')read=read.eq('id',query.slotId!);
    if(query.mode==='day'&&query.afterStart&&query.afterId){
      // Both cursor values passed strict ISO/UUID validation. Preserve the raw
      // timestamp, including database microseconds, for equal-time resources.
      read=read.or(`starts_at.gt.${query.afterStart},and(starts_at.eq.${query.afterStart},id.gt.${query.afterId})`);
    }
    const {data,error}=await read.limit(limit+1);
    if (error) return json({ apiVersion: APPOINTMENT_SLOTS_API_VERSION, state: 'unavailable' }, 503);
    const rows=data??[],slots=rows.slice(0,limit),truncated=rows.length>limit;
    const last=slots.at(-1);
    return json({
      apiVersion: APPOINTMENT_SLOTS_API_VERSION,
      state: slots.length ? 'available' : 'empty',
      serviceListingId: query.serviceListingId,
      slots,
      truncated,
      ...(query.mode==='day'?{localDate:query.localDate,nextCursor:truncated&&last?{afterStart:last.starts_at,afterId:last.id}:null}:{}),
      ...(query.mode==='slot'?{slotId:query.slotId}:{}),
    });
  } catch {
    return json({ apiVersion: APPOINTMENT_SLOTS_API_VERSION, state: 'unavailable' }, 503);
  }
};
