import type {PayablePolicyContext} from './payable-policy-panel.js';
import type {createPayablePolicyConsent} from './payable-policy-client.js';
export function mountPayablePolicyPanel(options:{root:HTMLElement;window:Window;document:Document;getIdentity:(signal:AbortSignal)=>Promise<{userId:string;accessToken?:string}>;subscribeIdentity:(callback:(identity:{userId:string}|null)=>void)=>()=>void;language?:string;createConsent?:typeof createPayablePolicyConsent}):{setContext:(context:PayablePolicyContext|null)=>void;clear:()=>void;dispose:()=>void};
