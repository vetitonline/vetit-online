import type { CheckoutQuote, QuoteRequestLine } from './checkout-quote.js';
export function selectionKey(listingId: string, variantId?: string | null): string;
export function normalizeSelectionLines(cart: unknown): QuoteRequestLine[];
export function calculateSelectionQuote(cart: unknown, products: Array<{
  id: string; title: string; category: string; sellerName: string; priceMinor: number | null;
  priceIsFrom: boolean; currencyCode: string; requiresVariant?: boolean;
  variants?: Array<{id:string; label:string; priceMinor:number; currencyCode:string; active:boolean}>;
}>): CheckoutQuote;
