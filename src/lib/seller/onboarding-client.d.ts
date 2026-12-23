import type {SellerOnboardingDetails,SellerOnboardingStatus,SellerOnboardingReceipt} from './onboarding.js';
type RequestOptions={apiBaseUrl:string;testApiOrigin:string;accessToken:string;expectedUserId:string;signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestSellerOnboarding(options:RequestOptions & {details:SellerOnboardingDetails}):Promise<SellerOnboardingReceipt>;
export function requestSellerOnboarding(options:RequestOptions & {details?:undefined}):Promise<SellerOnboardingStatus>;
