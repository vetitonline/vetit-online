import type { APIRoute } from 'astro';
import { readBoundedBody, RequestTooLargeError } from '../../../lib/api/read-bounded-body';
import type { QuoteRequestLine } from '../../../lib/commerce/checkout-quote.js';
import { CheckoutQuoteError } from '../../../lib/commerce/checkout-quote.js';
import {returnPolicyReleaseEnabled,reviewCheckoutReturnPolicies} from '../../../lib/commerce/return-policy-preview.js';
import {allowTestCheckoutHold} from '../../../lib/commerce/checkout-hold.js';
import {allowTestCheckoutAvailability,reviewCheckoutStock} from '../../../lib/commerce/stock-review.js';
import {callProposedCommerceRpc} from '../../../lib/supabase/proposed-commerce-rpc';
import { calculateSelectionQuote, normalizeSelectionLines } from '../../../lib/commerce/selection-quote.js';
import { getMarketplaceProducts } from '../../../lib/marketplace/featured-products';
import { authenticateApiRequest } from '../../../lib/supabase/api-auth';

export const prerender = false;

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  },
});

/** Authenticated, read-only INR product subtotal. This endpoint does not reserve stock or create an order. */
export const POST: APIRoute = async ({ request, cookies }) => {
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
    return json({ state: 'invalid_request', message: 'Send a JSON request.' }, 415);
  }

  let body: unknown;
  try {
    const raw = await readBoundedBody(request, 16 * 1024);
    body = JSON.parse(raw);
  } catch (error) {
    if (error instanceof RequestTooLargeError) return json({ state: 'invalid_request', message: 'Request is too large.' }, 413);
    return json({ state: 'invalid_request', message: 'Request JSON is invalid.' }, 400);
  }

  let lines: QuoteRequestLine[];
  try {
    lines = normalizeSelectionLines(body);
  } catch (error) {
    if (error instanceof CheckoutQuoteError) return json({ state: 'invalid_request', code: error.code, message: error.message }, 400);
    return json({ state: 'invalid_request', message: 'Cart lines are invalid.' }, 400);
  }

  try {
    const auth = await authenticateApiRequest(request, cookies);
    if (auth.state === 'unavailable') return json({ state: 'unavailable', message: 'Marketplace quoting is temporarily unavailable.' }, 503);
    if (auth.state !== 'authenticated') return json({ state: 'unauthorized', message: 'Sign in to request a cart quote.' }, 401);

    const expected=request.headers.get('x-vetit-expected-user');
    if(expected!==null&&expected!==auth.user?.id)return json({state:'unauthorized'},401);
    const listingIds = [...new Set(lines.map((line) => line.listingId))];
    const catalogue = await getMarketplaceProducts(request, cookies, listingIds.length, {
      marketCode: 'IN',
      listingIds,
    });
    if (catalogue.state !== 'available') {
      return json({ state: 'unavailable', message: 'Marketplace quoting is temporarily unavailable.' }, 503);
    }
    const quote = calculateSelectionQuote({lines}, catalogue.products);
    const reviewed=allowTestCheckoutAvailability(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_CHECKOUT_STOCK_REVIEW)
      ?await reviewCheckoutStock(quote,args=>callProposedCommerceRpc(auth.supabase,'review_buyer_variant_availability',args)):quote;
    const withPolicy=returnPolicyReleaseEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_RETURN_POLICY_RELEASES)
      ?await reviewCheckoutReturnPolicies(reviewed,args=>callProposedCommerceRpc(auth.supabase,'vetit_return_policy_previews',args)):reviewed;
    const holdReviewOwnerId=allowTestCheckoutHold(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_CHECKOUT_HOLD)?auth.user.id:undefined;
    return json({ ...withPolicy, apiVersion: 1,...(holdReviewOwnerId?{holdReviewOwnerId}:{}) }, 200);
  } catch (error) {
    if (error instanceof CheckoutQuoteError) {
      const status = error.code === 'listing_unavailable' ? 409 : 422;
      return json({ state: 'quote_unavailable', code: error.code, message: error.message }, status);
    }
    console.error('[checkout] Quote request failed.', error instanceof Error ? error.message : 'Unknown error');
    return json({ state: 'unavailable', message: 'Marketplace quoting is temporarily unavailable.' }, 503);
  }
};
