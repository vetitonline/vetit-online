import {
  normalizeQuoteLines, calculateCheckoutQuote, CheckoutQuoteError, MAX_QUOTE_LINES
} from './checkout-quote.js';

export function selectionKey(listingId, variantId) {
  return listingId + ':' + (variantId ?? '');
}

export function normalizeSelectionLines(cart) {
  if (!Array.isArray(cart?.lines) || !cart.lines.length || cart.lines.length > MAX_QUOTE_LINES) {
    throw new CheckoutQuoteError('invalid_lines', 'Check the number of cart items.');
  }
  const grouped = new Map();
  for (const line of cart.lines) {
    const [{listingId, quantity}] = normalizeQuoteLines({lines:[line]});
    const variantId = line.variantId == null ? null : normalizeQuoteLines({
      lines:[{listingId:line.variantId,quantity:1}]
    })[0].listingId;
    const key = selectionKey(listingId, variantId);
    const previous = grouped.get(key);
    const total = quantity + (previous?.quantity ?? 0);
    normalizeQuoteLines({lines:[{listingId, quantity:total}]});
    grouped.set(key, {listingId,quantity:total,...(variantId ? {variantId} : {})});
  }
  return [...grouped.values()];
}

// Only the server supplies products and their active, INR-priced variants.
export function calculateSelectionQuote(cart, products) {
  let result;
  for (const selection of normalizeSelectionLines(cart)) {
    const {listingId,variantId = null} = selection;
    const matches = products.filter(product => product.id === listingId);
    if (matches.length !== 1) throw new CheckoutQuoteError('listing_unavailable','Refresh the product.');
    const product = matches[0];
    let priced = product;
    let variantLabel = null;
    if (variantId !== null) {
      const options = product.variants?.filter(option => option.id === variantId && option.active === true);
      if (options?.length !== 1 || !options[0].label?.trim()) {
        throw new CheckoutQuoteError('variant_unavailable','Choose an available option.');
      }
      const option = options[0];
      variantLabel = option.label;
      priced = {...product,priceIsFrom:false,priceMinor:option.priceMinor,currencyCode:option.currencyCode};
    } else if (product.requiresVariant || (product.priceIsFrom && product.variants?.length)) {
      throw new CheckoutQuoteError('variant_required','Choose a product option.');
    }
    const single = calculateCheckoutQuote(normalizeQuoteLines({lines:[selection]}), [priced]);
    result ??= {...single,lines:[],subtotalMinor:0};
    result.subtotalMinor += single.subtotalMinor;
    if (!Number.isSafeInteger(result.subtotalMinor)) {
      throw new CheckoutQuoteError('amount_out_of_range','Cart subtotal is too large.');
    }
    result.lines.push({...single.lines[0],variantId,variantLabel});
  }
  return result;
}
