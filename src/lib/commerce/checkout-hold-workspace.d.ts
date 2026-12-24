import type {CheckoutQuoteResponse} from './checkout-quote.js';
import type {HoldCommand,HoldReceipt} from './checkout-hold.js';
export type HoldReviewLine={listingId:string;variantId?:string|null;title?:string;variantLabel?:string|null;quantity:number;unitAmountMinor:number};
export type HoldWorkspaceState={phase:'idle'|'checking'|'ready'|'review_reserve'|'review_release'|'submitting'|'uncertain'|'disabled'|'signin'|'unavailable';receipt:HoldReceipt|null;review:{command:HoldCommand;subtotalMinor:number;lines:HoldReviewLine[];expiresAt?:string}|null;canReserve:boolean};
export function createCheckoutHoldWorkspace(options:{getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;baseUrl:string;makeAttemptId:()=>string;render:(state:HoldWorkspaceState)=>void}):{load():Promise<void>;setQuote(quote:CheckoutQuoteResponse|null):void;stageReserve():void;stageRelease():void;back():void;confirm():Promise<void>;clear():void;dispose():void};
