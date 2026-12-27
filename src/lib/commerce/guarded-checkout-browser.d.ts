import type {GuardedCheckoutContext,createGuardedCheckoutFlow} from './guarded-checkout-flow.js';
import type {mountPayablePolicyPanel} from './payable-policy-browser.js';
import type {mountCheckoutStatusPanel} from './checkout-status-browser.js';
export function mountGuardedCheckoutFlow(options:{root:HTMLElement;window:Window;document:Document;getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;subscribeIdentity:(callback:(identity:{userId:string}|null)=>void)=>()=>void;language?:string;createFlow?:typeof createGuardedCheckoutFlow;mountConsent?:typeof mountPayablePolicyPanel;mountStatus?:typeof mountCheckoutStatusPanel}):{setContext:(context:GuardedCheckoutContext|null)=>void;clear:()=>void;dispose:()=>void};
