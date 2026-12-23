import type {ProviderServices,ServiceDraftReceipt,ServiceDraft} from './provider-services.js';
type Options={apiBaseUrl:string;testApiOrigin:string;accessToken:string;expectedUserId:string;signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestProviderServices(o:Options&{details?:undefined}):Promise<ProviderServices>;
export function requestProviderServices(o:Options&{details:ServiceDraft}):Promise<ServiceDraftReceipt>;
