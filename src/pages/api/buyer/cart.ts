import type { APIRoute } from 'astro';
import { allowSavedCartWrites, mutateSavedCart, SavedCartError } from '../../../lib/buyer/saved-cart.js';
import { calculateSelectionQuote } from '../../../lib/commerce/selection-quote.js';
import { getMarketplaceProducts } from '../../../lib/marketplace/featured-products';
import type { CartItemInput } from '../../../lib/buyer/validation.js';
import { BuyerInputError, normalizeCartItemId, normalizeCartItemInput } from '../../../lib/buyer/validation.js';
import { readJsonBody } from '../../../lib/api/json-body.js';
import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import { callProposedCommerceRpc } from '../../../lib/supabase/proposed-commerce-rpc';
import { isSameOriginMutation } from '../../../lib/api/request-security.js';

export const prerender = false;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
});
const rpcError = (error: { code?: string }) => error.code === '42501' ? 403 : error.code === '22023' ? 422 : 503;

export const GET: APIRoute = async ({ request, cookies, url }) => {
  const auth = await authenticateApiRequest(request, cookies);
  if (auth.state === 'unavailable') return json({ state: 'unavailable' }, 503);
  if (auth.state !== 'authenticated') return json({ state: 'unauthorized' }, 401);
  const saved = url.searchParams.get('view') === 'saved';
  const expected = request.headers.get('x-vetit-expected-user');
  if (saved && expected !== auth.user.id) return json({state:'conflict'},409);
  const writeEnabled = allowSavedCartWrites(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_SAVED_CART_ACTIONS);
  const marketCode = (url.searchParams.get('market') ?? 'IN').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(marketCode) || (saved && marketCode!=='IN')) return json({ state: 'invalid_request' }, 400);
  const { data: cart, error: cartError } = await auth.supabase.from('carts').select('id,market_code,currency_code,status')
    .eq('profile_id', auth.user.id).eq('market_code', marketCode).eq('status', 'active').maybeSingle();
  if (cartError) return json({ state: 'unavailable', message: 'Cart is temporarily unavailable.' }, 503);
  if (!cart) return json({ state: 'available', cart: null, items: [], ...(saved?{apiVersion:1,writeEnabled}:{}) });
  let itemsQuery = auth.supabase.from('cart_items')
    .select('id,listing_id,product_variant_id,quantity,created_at,updated_at').eq('cart_id', cart.id).order('created_at').order('id');
  if(saved) itemsQuery=itemsQuery.limit(101);
  const {data:items,error:itemsError}=await itemsQuery;
  if (itemsError) return json({ state: 'unavailable', message: 'Cart is temporarily unavailable.' }, 503);
  if(saved){
    if(!items||items.length>100||cart.currency_code!=='INR')return json({state:'unavailable'},503);
    const ids=[...new Set(items.map(item=>item.listing_id))];
    const catalogue=ids.length?await getMarketplaceProducts(request,cookies,ids.length,{marketCode:'IN',listingIds:ids}):null;
    const products=new Map((catalogue?.state==='available'?catalogue.products:[]).map(product=>[product.id,product]));
    return json({state:'available',apiVersion:1,writeEnabled,cart,items:items.map(item=>({
      ...item,title:products.get(item.listing_id)?.title??null,
      variantLabel:products.get(item.listing_id)?.variants?.find(option=>option.id===item.product_variant_id)?.label??null,
    }))});
  }
  return json({ state: 'available', cart, items: items ?? [] });
};

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (!isSameOriginMutation(request)) return json({ state: 'forbidden' }, 403);
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return json({ state: 'invalid_request' }, 415);
  const auth = await authenticateApiRequest(request, cookies);
  if (auth.state === 'unavailable') return json({ state: 'unavailable' }, 503);
  if (auth.state !== 'authenticated') return json({ state: 'unauthorized' }, 401);
  const body = await readJsonBody(request);
  if (!body.ok) return json({ state: 'invalid_request', message: body.status === 413 ? 'Request is too large.' : 'Cart JSON is invalid.' }, body.status);
  if(url.searchParams.get('view')==='saved'){
    if(request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({state:'conflict'},409);
    try{
      const result=await mutateSavedCart({client:auth.supabase,actor:auth.user.id,input:body.value,
        enabled:allowSavedCartWrites(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_SAVED_CART_ACTIONS),
        verifySelection:async (line)=>{
          const catalogue=await getMarketplaceProducts(request,cookies,1,{marketCode:'IN',listingIds:[line.listingId]});
          if(catalogue.state!=='available')throw new SavedCartError(503);
          try{const quote=calculateSelectionQuote({lines:[line]},catalogue.products);if(quote.subtotalMinor<=0)throw Error();}
          catch{throw new SavedCartError(422);}
        },
      });
      return json({state:'saved',...result});
    }catch(error){return json({state:'not_confirmed'},error instanceof SavedCartError?error.status:503);}
  }
  try {
    const item: CartItemInput = normalizeCartItemInput(body.value);
    const { data, error } = await callProposedCommerceRpc(auth.supabase, 'set_my_cart_item', {
      p_listing_id: item.listingId,
      p_product_variant_id: item.productVariantId,
      p_quantity: item.quantity,
      p_market_code: item.marketCode,
    });
    if (error) {
      const status = rpcError(error);
      return json({ state: status === 503 ? 'unavailable' : 'invalid_request', message: 'Cart item could not be saved.' }, status);
    }
    return json({ state: 'saved', cartItemId: data });
  } catch (error) {
    if (error instanceof BuyerInputError) return json({ state: 'invalid_request', message: error.message }, 400);
    return json({ state: 'unavailable' }, 503);
  }
};

export const DELETE: APIRoute = async ({ request, cookies }) => {
  if (!isSameOriginMutation(request)) return json({ state: 'forbidden' }, 403);
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return json({ state: 'invalid_request' }, 415);
  const auth = await authenticateApiRequest(request, cookies);
  if (auth.state === 'unavailable') return json({ state: 'unavailable' }, 503);
  if (auth.state !== 'authenticated') return json({ state: 'unauthorized' }, 401);
  const body = await readJsonBody(request);
  if (!body.ok) return json({ state: 'invalid_request' }, body.status);
  try {
    const itemId = normalizeCartItemId(body.value);
    const { data, error } = await callProposedCommerceRpc(auth.supabase, 'remove_my_cart_item', { p_cart_item_id: itemId });
    if (error) {
      const status = rpcError(error);
      return json({ state: status === 503 ? 'unavailable' : 'invalid_request' }, status);
    }
    return data ? json({ state: 'deleted' }) : json({ state: 'not_found' }, 404);
  } catch (error) {
    if (error instanceof BuyerInputError) return json({ state: 'invalid_request', message: error.message }, 400);
    return json({ state: 'unavailable' }, 503);
  }
};
