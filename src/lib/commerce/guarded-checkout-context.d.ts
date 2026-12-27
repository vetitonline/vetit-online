import type {GuardedCheckoutContext} from './guarded-checkout-flow.js';
export type GuardedCheckoutInput={expectedUserId:string;holdAttempt:string;selection:{id:string;revision:string};cartRevision:string;lines:{listingId:string;variantId:string;quantity:number}[]};
export type GuardedContextState={phase:'idle'|'checking'|'verified'|'signin'|'changed'|'unavailable';context:GuardedCheckoutContext|null};
export function createGuardedCheckoutContext(options:{config:{enabled:string;supabaseUrl:string;baseUrl:string;testApiOrigin:string};getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;render:(state:GuardedContextState)=>void;fetchImpl?:typeof fetch;timeoutMs?:number}):{setInput:(input:GuardedCheckoutInput|null)=>void;verify:()=>Promise<void>;clear:()=>void;dispose:()=>void};
export function checkoutAdmissionSourceCopy():Readonly<Record<string,string>>;
export function guardedCheckoutAdmissionModel(phase:GuardedContextState['phase'],language?:string):{status:string;button:string;language:string;direction:'ltr'|'rtl';fallbackNotice:string|null;busy:boolean};
