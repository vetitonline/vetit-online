import type { APIRoute } from 'astro';
import type { AuthenticatedApiRequest,authenticateApiRequest } from '../supabase/api-auth';
import type {RecordedPaymentStatus} from './order-contract.js';
type PaymentRead=(input:{auth:Extract<AuthenticatedApiRequest,{state:'authenticated'}>;orderId:string})=>Promise<RecordedPaymentStatus>;
export const readRecordedPaymentStatus:PaymentRead;
export function createBuyerOrderHistoryHandler(options:{authenticate:typeof authenticateApiRequest;readPaymentStatus?:PaymentRead;readReturnIntakes?:(input:{auth:Extract<AuthenticatedApiRequest,{state:'authenticated'}>;orderId:string})=>Promise<unknown>;readCancellationStatus?:(input:{auth:Extract<AuthenticatedApiRequest,{state:'authenticated'}>;orderId:string})=>Promise<unknown>}):APIRoute;
