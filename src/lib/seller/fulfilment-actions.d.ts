export type ForwardStatus='packed'|'shipped'|'delivered';
export type ForwardFulfilmentInput={fulfilmentId:string;expectedActorId:string;expectedStatus:string;nextStatus:ForwardStatus;carrier?:string|null;trackingReference?:string|null;confirmed:true};
export function nextFulfilmentStatus(status:string):ForwardStatus|null;
export function allowTestFulfilmentActions(databaseUrl:string|undefined,flag:string|undefined):boolean;
export function normalizeForwardFulfilment(input:unknown):ForwardFulfilmentInput;
export function executeForwardFulfilment(options:{input:unknown;actorId:string;enabled:boolean;invoke:(args:{p_fulfilment_id:string;p_next_status:ForwardStatus;p_carrier:string|null;p_tracking_reference:string|null})=>Promise<{data:string|null;error:{code:string}|null}>}):Promise<{status:number;body:unknown}>;
export function requestForwardFulfilment(input:ForwardFulfilmentInput,options:{baseUrl:string;accessToken?:string;signal?:AbortSignal;fetchImpl?:typeof fetch}):Promise<{fulfilmentId:string}>;
