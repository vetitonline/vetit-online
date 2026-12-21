import type {QuoteRequestLine} from '../commerce/checkout-quote.js';
export type SavedCartItem={id:string;listingId:string;variantId:string|null;quantity:number;updatedAt:string;title:string|null;variantLabel:string|null};
export type SavedCart={cartId:string|null;items:SavedCartItem[];writeEnabled:boolean};
export type SavedCartCommand=({action:'add';listingId:string;variantId?:string|null;quantity:number}|{action:'quantity'|'remove';itemId:string;cartId:string;expectedUpdatedAt:string;quantity?:number})&{expectedUserId:string;confirmed:true};
export class SavedCartError extends Error{status:number;constructor(status?:number);}
export function normalizeSavedCart(body:unknown):SavedCart;
export function allowSavedCartWrites(url:string|undefined,flag:string|undefined):boolean;
export function cartQuoteLines(items:SavedCartItem[]):QuoteRequestLine[];
export function normalizeSavedCartCommand(input:unknown):SavedCartCommand;
export function mutateSavedCart(options:{client:unknown;actor:string;input:unknown;enabled:boolean;verifySelection:(line:{listingId:string;variantId:string|null;quantity:number})=>Promise<void>}):Promise<{itemId:string}>;
export function requestSavedCart(options:{baseUrl?:string;expectedUserId:string;accessToken?:string;signal?:AbortSignal;command?:undefined}):Promise<SavedCart>;
export function requestSavedCart(options:{baseUrl?:string;expectedUserId:string;accessToken?:string;signal?:AbortSignal;command:SavedCartCommand}):Promise<{itemId:string}>;
