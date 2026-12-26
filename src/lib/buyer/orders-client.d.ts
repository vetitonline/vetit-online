import type {OrderSummary,OrderItem,RecordedPaymentStatus} from './order-contract.js';
import type {OrderParcel} from './order-parcels.js';
export {BuyerOrderError} from './order-contract.js';
export type OrderHistory={apiVersion:1;state:'available';orders:OrderSummary[];nextCursor:string|null};
export type OrderDetail={apiVersion:1;state:'available';order:OrderSummary;payment?:RecordedPaymentStatus;returns?:import('./return-intake.js').ReturnIntakes;cancellation?:import('./cancellation-intake.js').CancellationState;items:OrderItem[];fulfilments:OrderParcel[];truncated:boolean};
type Options={baseUrl?:string;limit?:number;cursor?:string;accessToken?:string;expectedUserId?:string;signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestBuyerOrders(options:Options&{orderId:string}):Promise<OrderDetail>;
export function requestBuyerOrders(options?:Options&{orderId?:undefined}):Promise<OrderHistory>;
