import type {CheckoutQuote} from './checkout-quote.js';
export type StockReviewState='available'|'insufficient'|'unverified';
export function allowTestCheckoutAvailability(url:string|undefined,flag:string|undefined):boolean;
export function normalizeStockReviewState(state:unknown,variantId?:string|null):StockReviewState;
export function reviewCheckoutStock(quote:CheckoutQuote,invoke:(args:{p_lines:{listing_id:string;variant_id:string;quantity:number}[]})=>Promise<{data:unknown;error:unknown}>):Promise<CheckoutQuote>;
export function stockReviewLabel(state?:StockReviewState,language?:string):string;
