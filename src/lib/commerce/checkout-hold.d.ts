import type {CheckoutQuote} from './checkout-quote.js';
type HoldLine={listingId:string;variantId:string;quantity:number;expectedUnitAmountMinor:number};
type Base={expectedActorId:string};
export type HoldCommand=(Base&{action:'status';attemptId:string|null;lines:[]})|(Base&{action:'release';attemptId:string;confirmed:true;lines:[]})|(Base&{action:'reserve';attemptId:string;confirmed:true;lines:HoldLine[]});
export type HoldReceipt={state:'none'}|{state:'held'|'released'|'expired'|'closed';attemptId:string;expiresAt:string;subtotalMinor:number;lines:{listingId:string;variantId:string;quantity:number;unitAmountMinor:number}[]};
export type HoldRpcArgs={p_action:HoldCommand['action'];p_attempt:string|null;p_lines:{listing_id:string;variant_id:string;quantity:number;expected_unit_minor:number}[]};
export class HoldClientError extends Error{status:number;disabled:boolean;constructor(status:number,disabled?:boolean);}
export function allowTestCheckoutHold(url:string|undefined,flag:string|undefined):boolean;
export function normalizeHoldCommand(value:unknown):HoldCommand;
export function prepareHoldReview(quote:CheckoutQuote,actor:string,attemptId:string):HoldCommand;
export function normalizeHoldReceipt(value:unknown,command:HoldCommand):HoldReceipt;
export function executeHoldCommand(options:{input:unknown;actorId:string;enabled:boolean;invoke:(args:HoldRpcArgs)=>Promise<{data:unknown;error:{code:string}|null}>}):Promise<{status:number;body:unknown}>;
export function requestCheckoutHold(c:HoldCommand,options:{baseUrl:string;accessToken?:string;signal?:AbortSignal;fetchImpl?:typeof fetch}):Promise<HoldReceipt>;
