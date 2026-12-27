export type CheckoutAttemptState='not_recorded'|'confirmation_pending'|'recovery_required'|'order_recorded'|'recovery_resolved';
export type CheckoutAttemptReceipt={apiVersion:1;holdAttempt:string;state:CheckoutAttemptState};
export function readCheckoutAttemptStatus(holdAttempt:string,options:{enabled?:boolean;baseUrl:string;testApiOrigin:string;expectedUserId:string;getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;signal?:AbortSignal;fetchImpl?:typeof fetch;timeoutMs?:number}):Promise<CheckoutAttemptReceipt>;
