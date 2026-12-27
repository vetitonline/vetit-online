import type {PayablePolicyContext} from './payable-policy-panel.js';
import type {PayablePolicyTransportOptions} from './payable-policy-client.js';
export type PayablePrepareCommand={action:'prepare';holdAttempt:string;selection:{id:string;revision:string}};
export type PreparedPayableContext=PayablePolicyContext&{expiresAtMs:number};
export function requestPreparedPayableContext(command:PayablePrepareCommand,options:PayablePolicyTransportOptions):Promise<PreparedPayableContext>;
export type PayablePreparationState={phase:'idle'|'disabled'|'preparing'|'prepared'|'expired'|'signin'|'new_checkout_required'|'unavailable';context:PreparedPayableContext|null};
export function createPayablePreparation(options:{enabled?:boolean;baseUrl:string;testApiOrigin:string;expectedUserId:string;holdAttempt:string;selection:{id:string;revision:string};getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;render:(state:PayablePreparationState)=>void;prepare?:typeof requestPreparedPayableContext;timeoutMs?:number}):{run:()=>Promise<void>;clear:()=>void;dispose:()=>void};
