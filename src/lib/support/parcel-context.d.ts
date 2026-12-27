import type {OrderSummary,OrderFulfilment} from '../buyer/order-contract.js';
import type {requestBuyerOrders} from '../buyer/orders-client.js';
export type ParcelSupportTarget={orderId:string;parcelId:string};
export function parcelSupportTarget(order:OrderSummary,parcel:OrderFulfilment):ParcelSupportTarget|null;
export function parcelSupportHref(target:ParcelSupportTarget):string|null;
export function parseParcelSupportFragment(hash:string):ParcelSupportTarget|null;
export function verifyParcelSupportReference(options:{target:ParcelSupportTarget;expectedUserId:string;baseUrl:string;getIdentity:(signal?:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;signal?:AbortSignal;read?:typeof requestBuyerOrders}):Promise<string>;
export function parcelSupportCopy(language:string):{report:string;verify:string;checking:string;verified:string;unavailable:string};
