import type { APIRoute } from 'astro';
import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import { getSupabasePublicConfig } from '../../../lib/supabase/config';
import { sellerBusinessInput, assertSingleSellerFields, isSellerUuid } from '../../../lib/seller/validation.js';
import { createSellerOnboarding } from '../../../lib/seller/onboarding.server.js';
import { canManageSellerBusiness } from '../../../lib/seller/permissions.js';
import { isSameOriginFormMutation } from '../../../lib/api/request-security.js';

const redirect = (request: Request, path: string) => Response.redirect(new URL(path, request.url), 303);

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isSameOriginFormMutation(request)) return new Response('Cross-origin seller changes are not allowed.', { status: 403 });
  if (!getSupabasePublicConfig()) return new Response('Seller workspace is unavailable.', { status: 503 });
  if (!['application/x-www-form-urlencoded', 'multipart/form-data'].includes(request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '')) {
    return new Response('Seller business form is invalid.', { status: 415 });
  }
  let failurePath = '/seller/onboarding?error=save';
  try {
    const auth = await authenticateApiRequest(request, cookies);
    if (auth.state === 'unavailable') return new Response('Seller authentication is temporarily unavailable.', { status: 503, headers: { 'cache-control': 'no-store' } });
    if (auth.state !== 'authenticated') return redirect(request, '/login?mode=join&next=%2Fseller');
    const { supabase, user } = auth;
    let form:FormData;
    try { form = await request.formData(); assertSingleSellerFields(form, ['business_id']); }
    catch { return new Response('Invalid seller business form.', { status: 400 }); }
    const existingBusinessId = String(form.get('business_id') ?? '').trim();
    if (existingBusinessId && !isSellerUuid(existingBusinessId)) return new Response('Invalid seller profile.', { status: 400 });
    if (existingBusinessId) {
      failurePath = '/seller?error=save';
      // A browser tab may predate a sign-out/account switch. Even if the
      // new account can manage the same business, do not apply the old form.
      try { assertSingleSellerFields(form, ['expected_user']); }
      catch { return new Response('Invalid seller business form.', { status: 400, headers: { 'cache-control': 'no-store' } }); }
      if (form.get('expected_user') !== user.id) return new Response('Seller session changed. Reload your seller workspace.', { status: 409, headers: { 'cache-control': 'no-store' } });

      const { data: membership, error: membershipError } = await supabase.from('business_memberships')
        .select('profile_id, business_id, member_role, membership_status').eq('business_id', existingBusinessId).eq('profile_id', user.id)
        .eq('membership_status', 'active').maybeSingle();
      if (membershipError || !canManageSellerBusiness(membership, user.id, existingBusinessId, new Set(['owner', 'admin']))) return new Response('Business profile access denied.', { status: 403 });
      const { data: business, error: businessError } = await supabase.from('businesses').select('business_type, is_active, archived_at').eq('id', existingBusinessId).maybeSingle();
      if (businessError || !business) return new Response('Business profile not found.', { status: 404 });
      if (!business.is_active || business.archived_at) return new Response('Inactive seller profiles cannot be changed.', { status: 403 });
      const input = sellerBusinessInput(form, business.business_type);
      const { data: updated, error } = await supabase.from('businesses').update({
        display_name: input.displayName,
        legal_name: input.legalName,
        public_email: input.publicEmail,
        public_phone: input.publicPhone,
        website_url: input.websiteUrl,
      }).eq('id', existingBusinessId).select('id').single();
      // RLS can legitimately reduce a stale authorized update to zero rows.
      // Require confirmation instead of reporting a successful no-op.
      if (error || updated?.id !== existingBusinessId) throw new Error('Seller update was not confirmed.');
      return redirect(request, '/seller?saved=business');
    }

    // Web and native use the same idempotent owner-bound onboarding transaction.
    // Refuse an old form after sign-out/account switch; never fall back to legacy creation.
    assertSingleSellerFields(form, ['expected_user', 'display_name', 'legal_name', 'business_type', 'public_email', 'public_phone', 'website_url']);
    if (form.get('expected_user') !== user.id) return new Response('Seller session changed. Reload onboarding.', { status: 409, headers: { 'cache-control': 'no-store' } });
    const details = Object.fromEntries(['display_name', 'legal_name', 'business_type', 'public_email', 'public_phone', 'website_url'].map(key => [key, form.get(key) ?? '']));
    const receipt = await createSellerOnboarding(supabase, user.id, details);
    return redirect(request, receipt.outcome === 'created' ? '/seller?saved=business' : '/seller/onboarding?recovered=business');
  } catch (error) {
    console.error('[seller] Business profile operation failed.');
    return redirect(request, failurePath);
  }
};
