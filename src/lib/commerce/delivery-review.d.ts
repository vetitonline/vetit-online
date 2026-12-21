import type {SavedAddress} from '../buyer/address-book.js';
export type DeliveryChoice={id:string;revision:string;label:string;recipient:string;summary:string;isDefault:boolean};
export type DeliveryReviewState={phase:'idle'|'loading'|'ready'|'empty'|'changed'|'signin'|'error';choices:DeliveryChoice[];selectedId:string|null};
export function deliveryChoices(addresses:SavedAddress[]):DeliveryChoice[];
export function createDeliveryReview(options:{getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;read:(options:{accessToken?:string;expectedUserId:string;signal:AbortSignal})=>Promise<SavedAddress[]|{addressId:string}>;render:(state:DeliveryReviewState)=>void;timeoutMs?:number}):{load():Promise<void>;choose(id:string):Promise<void>;clear():void;dispose():void};
