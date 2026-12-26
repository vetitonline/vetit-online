import {normalizeReturnPolicyPreview} from './return-policy-preview.js';
import {normalizeStockReviewState} from './stock-review.js';
import { normalizeSelectionLines, selectionKey } from './selection-quote.js';
export class QuoteClientError extends Error {
  constructor(status) { super(status === 401 ? 'Sign in to review current prices.' : status === 409 || status === 422 ? 'Some items need review. Return to your cart and check their availability or options.' : 'Price review is temporarily unavailable.'); this.status = status; }
}
export async function requestCheckoutQuote(lines, { baseUrl = globalThis.location?.origin, fetchImpl = fetch, signal, accessToken, expectedUserId } = {}) {
  if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw new QuoteClientError(401);
  const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  if(expectedUserId!==undefined&&!uuid(expectedUserId))throw new QuoteClientError(401);
  const normalized = normalizeSelectionLines({ lines });
  let origin;
  try { origin = new URL(baseUrl); if (!['http:','https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw Error(); }
  catch { throw new QuoteClientError(400); }
  let response;
  try { response = await fetchImpl(new URL('/api/checkout/quote', origin).href, { method: 'POST', credentials: accessToken?'omit':'same-origin', redirect:'error', cache: 'no-store', headers: {'content-type':'application/json', accept:'application/json',...(expectedUserId?{'x-vetit-expected-user':expectedUserId}:{}),...(accessToken?{authorization:`Bearer ${accessToken}`}:{})}, body: JSON.stringify({lines:normalized}), signal }); }
  catch { throw new QuoteClientError(0); }
  if (!response.ok) throw new QuoteClientError(response.status);
  try {
    const body = await response.json();
    if (body?.apiVersion !== 1 || body.state !== 'quote_only' || body.checkoutEnabled !== false || body.marketCode !== 'IN' || body.currencyCode !== 'INR' || body.deliveryMinor !== null || body.feesMinor !== null || body.totalMinor !== null || !Array.isArray(body.lines) || body.lines.length !== normalized.length) throw Error();
    if(body.holdReviewOwnerId!==undefined&&(!uuid(body.holdReviewOwnerId)||(expectedUserId!==undefined&&body.holdReviewOwnerId!==expectedUserId)))throw Error();
    const byId = new Map(body.lines.map(line => [selectionKey(line.listingId,line.variantId),line]));
    if (byId.size !== normalized.length) throw Error();
    const verified = [];
    let subtotalMinor = 0;
    for (const line of normalized) {
      const returned = byId.get(selectionKey(line.listingId,line.variantId));
      if (!returned || returned.listingId !== line.listingId || (returned.variantId ?? null) !== (line.variantId ?? null)
        || returned.quantity !== line.quantity || returned.currencyCode !== 'INR'
        || !['title','category','sellerName'].every(key => typeof returned[key] === 'string' && returned[key].length <= 1000)
        || (line.variantId ? typeof returned.variantLabel !== 'string' || !returned.variantLabel.trim() || returned.variantLabel.length > 1000 : returned.variantLabel != null)
        || !Number.isSafeInteger(returned.unitAmountMinor) || returned.unitAmountMinor < 0
        || !Number.isSafeInteger(returned.lineAmountMinor) || returned.lineAmountMinor !== returned.unitAmountMinor * line.quantity) throw Error();
      subtotalMinor += returned.lineAmountMinor;
      verified.push({...line, title:returned.title, category:returned.category, sellerName:returned.sellerName,
        unitAmountMinor:returned.unitAmountMinor, lineAmountMinor:returned.lineAmountMinor, currencyCode:'INR',
        ...(line.variantId ? {variantLabel:returned.variantLabel} : {}),
        ...(returned.returnPolicyPreview!==undefined?{returnPolicyPreview:normalizeReturnPolicyPreview(returned.returnPolicyPreview,line.variantId)}:{}),
        ...(returned.stockAvailability!==undefined?{stockAvailability:normalizeStockReviewState(returned.stockAvailability,line.variantId)}:{})});
    }
    if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor !== body.subtotalMinor) throw Error();
    return {apiVersion:1, state:'quote_only', marketCode:'IN', currencyCode:'INR', lines:verified,
      subtotalMinor, deliveryMinor:null, feesMinor:null, totalMinor:null, checkoutEnabled:false,...(body.holdReviewOwnerId?{holdReviewOwnerId:body.holdReviewOwnerId}:{})};
  } catch { throw new QuoteClientError(503); }
}
