import type {BuyerAddressInput} from './validation.js';
export class AddressBookError extends Error{constructor(status?:number);status:number}
export type SavedAddress=BuyerAddressInput & {id:string;updatedAt:string};
export type AddressBookState={phase:'idle'|'loading'|'ready'|'confirm'|'saving'|'success'|'duplicate'|'conflict'|'uncertain'|'signin'|'error';addresses:SavedAddress[]};
type RequestOptions={baseUrl?:string;accessToken?:string;expectedUserId?:string;signal?:AbortSignal;command?:unknown;fetchImpl?:typeof fetch};
export function newDeliveryAddress(input:unknown):BuyerAddressInput;
export function requestBuyerAddresses(options?:RequestOptions):Promise<SavedAddress[]|{addressId:string}>;
export function createAddressBook(options:{userId:string;getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;request:(options:RequestOptions)=>Promise<SavedAddress[]|{addressId:string}>;render:(state:AddressBookState)=>void;timeoutMs?:number}):{load():Promise<void>;prepare(input:unknown):boolean;cancel():void;confirm():Promise<void>;clear():void;dispose():void};
