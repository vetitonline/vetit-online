export function canAddPreviewProduct(product, variantId) {
  if (!product || typeof product.id !== 'string' || !product.id) return false;
  const price = variantId ? product.variants?.find(option => option.id === variantId && option.active === true) : !product.priceIsFrom && product;
  return Boolean(price && price.currencyCode === 'INR' && Number.isSafeInteger(price.priceMinor) && price.priceMinor > 0);
}
export function changePreviewCart(lines, { action, product, id, quantity, variantId }) {
  const matches = line => line.product.id === (action === 'add' ? product.id : id) && (line.variant?.id ?? null) === (variantId ?? null);
  if (action === 'remove') return lines.filter(line => !matches(line));
  if (action === 'quantity') {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new Error('Choose a quantity from 1 to 99.');
    return lines.map(line => matches(line) ? { ...line, quantity } : line);
  }
  if (action !== 'add' || !canAddPreviewProduct(product, variantId)) throw new Error('Choose an available option with an INR price.');
  const variant = variantId ? product.variants.find(option => option.id === variantId) : undefined;
  const existing = lines.find(matches);
  if (!existing && lines.length >= 50) throw new Error('The preview cart supports up to 50 products.');
  const selected = {product, ...(variant ? {variant} : {})};
  return existing ? lines.map(line => matches(line) ? { ...selected, quantity: Math.min(99, line.quantity + 1) } : line) : [...lines, { ...selected, quantity: 1 }];
}
export function previewCartSubtotal(lines) {
  let total = 0;
  for (const line of lines) {
    if (!canAddPreviewProduct(line.product, line.variant?.id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) return null;
    total += (line.variant?.priceMinor ?? line.product.priceMinor) * line.quantity;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}
