import type {SavedCart,SavedCartCommand} from './saved-cart.js';
import type {QuoteRequestLine,CheckoutQuoteResponse} from '../commerce/checkout-quote.js';
export type SavedCartState={phase:'idle'|'loading'|'saving'|'error'|'signin'|'uncertain'|'restoring'|'restore_changed'|'restore_conflict'}|{phase:'ready';data:SavedCart;price:CheckoutQuoteResponse|null;restored?:boolean};
export type BasketIntent=Omit<Extract<SavedCartCommand,{action:'add'}>,'confirmed'|'expectedUserId'>|Omit<Extract<SavedCartCommand,{action:'quantity'|'remove'}>,'confirmed'|'expectedUserId'>;
export function canRestoreSavedBasket(data:SavedCart,price:CheckoutQuoteResponse|null):boolean;
export function createSavedCartWorkspace(options:{userId:string;getIdentity:()=>Promise<{userId:string;accessToken?:string}|null>;request:(options:any)=>Promise<any>;quote?:(lines:QuoteRequestLine[],options:any)=>Promise<CheckoutQuoteResponse>;render:(state:SavedCartState)=>void;timeoutMs?:number}):{load():Promise<void>;apply(input:BasketIntent):Promise<void>;restore(data:SavedCart,price:CheckoutQuoteResponse|null,commit:(quote:CheckoutQuoteResponse)=>boolean):Promise<void>;clear():void;dispose():void};
