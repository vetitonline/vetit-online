import type {PreparedPayableContext,createPayablePreparation,PayablePreparationState} from './payable-prepare-client.js';
import type {CheckoutStatusContext} from './checkout-status-panel.js';
export type GuardedCheckoutContext={enabled:true;expectedUserId:string;holdAttempt:string;holdExpiresAtMs:number;selection:{id:string;revision:string};cartRevision:string;baseUrl:string;testApiOrigin:string};
export type GuardedCheckoutState={phase:PayablePreparationState['phase'];consentContext:PreparedPayableContext|null;statusContext:CheckoutStatusContext};
export function guardedCheckoutFlowKey(context:GuardedCheckoutContext|null|undefined):string|null;
export function createGuardedCheckoutFlow(options:{context:GuardedCheckoutContext;getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;render:(state:GuardedCheckoutState)=>void;createPreparation?:typeof createPayablePreparation}):{prepare:()=>Promise<void>;clear:()=>void;dispose:()=>void};
export function checkoutPreparationSourceCopy():Readonly<Record<string,string>>;
export function guardedCheckoutFlowModel(state:GuardedCheckoutState|null,language?:string):{heading:string;prepareLabel:string;status:string;language:string;direction:'ltr'|'rtl';fallbackNotice:string|null;canPrepare:boolean;busy:boolean};
