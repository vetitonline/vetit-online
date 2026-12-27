import type {SupportThread} from './history.js';
import type {SupportAssignment} from './intake.js';
import type {OrderSummary,OrderFulfilment} from '../buyer/order-contract.js';
export function parseStaffParcelReference(message:unknown):{orderId:string;parcelId:string}|null;
export type StaffParcelContext={state:'unverified'}|{state:'verified';orderId:string;parcelId:string;orderStatus:OrderSummary['order_status'];parcelStatus:OrderFulfilment['status']};
export function readAssignedParcelContext(options:{thread:SupportThread|null;assignment:SupportAssignment|null;actorId:string;invoke:(caseId:string)=>Promise<{data:unknown;error:unknown}>}):Promise<StaffParcelContext|null>;
