import type {CheckoutAttemptState,readCheckoutAttemptStatus} from './checkout-attempt-status-client.js';
export type CheckoutStatusContext={enabled:true;holdAttempt:string;expectedUserId:string;contextRevision:string;baseUrl:string;testApiOrigin:string};
export type CheckoutStatusPanelState={phase:'idle'|'loading'|'unavailable'|CheckoutAttemptState};
export const blankCheckoutStatus:CheckoutStatusPanelState;
export function checkoutStatusContextKey(context:CheckoutStatusContext|null|undefined):string|null;
export function checkoutStatusPanelModel(state?:CheckoutStatusPanelState,language?:string):{language:string;direction:'ltr'|'rtl';fallbackNotice:string|null;heading:string;notice:string;status:string;caution:string;checkLabel:string;busy:boolean;canCheck:boolean};
export function createCheckoutStatusPanel(options:{context:CheckoutStatusContext;getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;render:(state:CheckoutStatusPanelState)=>void;read?:typeof readCheckoutAttemptStatus}):{check:()=>Promise<void>;clear:()=>void;dispose:()=>void};
