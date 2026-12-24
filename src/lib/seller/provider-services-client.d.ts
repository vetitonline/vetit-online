import type {ProviderServices,ServiceDraftReceipt,ServiceDraft,ServiceEdit,ServiceEditReceipt} from './provider-services.js';
type Options={apiBaseUrl:string;testApiOrigin:string;accessToken:string;expectedUserId:string;signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestProviderServices(o:Options&{details?:undefined}):Promise<ProviderServices>;
export function requestProviderServices(o:Options&{details:ServiceDraft}):Promise<ServiceDraftReceipt>;
export function requestProviderServices(o:Options&{details:ServiceEdit}):Promise<ServiceEditReceipt>;
export function requestProviderServices(o:Options&{details:import('./provider-service-review.js').ServiceReviewAction}):Promise<import('./provider-service-review.js').ServiceReviewReceipt>;
