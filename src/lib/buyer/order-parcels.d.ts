import type {OrderItem,OrderFulfilment} from './order-contract.js';
export type ParcelContents={state:'available'|'unallocated'|'unavailable';items:Array<{id:string;orderItemId:string;quantity:number}>};
export type OrderParcel=OrderFulfilment & {contents:ParcelContents};
export function normalizeBuyerParcels(items:OrderItem[],fulfilments:Array<OrderFulfilment & {contents?:unknown}>):OrderParcel[];
export function buyerParcelLines(parcel:OrderParcel,items:OrderItem[]):Array<{id:string;title:string;quantity:number}>;
