import type {SavedCart,SavedCartCommand} from './saved-cart.js';
import type {QuoteRequestLine,CheckoutQuote} from '../commerce/checkout-quote.js';
export type SavedCartState={phase:'idle'|'loading'|'saving'|'error'|'signin'|'uncertain'}|{phase:'ready';data:SavedCart;price:CheckoutQuote|null};
export type BasketIntent=Omit<Extract<SavedCartCommand,{action:'add'}>,'confirmed'|'expectedUserId'>|Omit<Extract<SavedCartCommand,{action:'quantity'|'remove'}>,'confirmed'|'expectedUserId'>;
export function createSavedCartWorkspace(options:{userId:string;getIdentity:()=>Promise<{userId:string;accessToken?:string}|null>;request:(options:any)=>Promise<any>;quote?:(lines:QuoteRequestLine[],options:any)=>Promise<CheckoutQuote>;render:(state:SavedCartState)=>void;timeoutMs?:number}):{load():Promise<void>;apply(input:BasketIntent):Promise<void>;clear():void;dispose():void};
