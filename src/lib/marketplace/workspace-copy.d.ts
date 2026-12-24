export function workspaceCopy(language?: string): Record<'orders'|'ordersIntro'|'loading'|'empty'|'signin'|'notfound'|'error'|'retry'|'more'|'back'|'view'|'date'|'total'|'subtotal'|'delivery'|'tax'|'items'|'tracking'|'parcelItems'|'parcelUnallocated'|'parcelUnavailable'|'refresh'|'noTracking'|'noItems'|'carrier'|'reference'|'shipped'|'delivered'|'partial'|'shop'|'qty'|'cart'|'preview'|'checkout'|'unavailable'|'unknownTotal'|'remove'|'increase'|'decrease'|'account'|'options'|'unpriced',string>;
export function orderStatusLabel(status: string, language?: string): string;
export function formatWorkspaceMoney(minor: number, currency?: string, language?: string): string;

export function recordedPaymentCopy(payment:import('../buyer/order-contract.js').RecordedPaymentStatus|undefined,language?:string):{title:string;status:string;note:string}|null;
