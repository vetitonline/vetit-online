import type {SellerOnboardingDetails,SellerOnboardingStatus,SellerOnboardingReceipt,SellerContactCorrection,SellerContactCorrectionReceipt} from './onboarding.js';
type RequestOptions={apiBaseUrl:string;testApiOrigin:string;accessToken:string;expectedUserId:string;signal?:AbortSignal;fetchImpl?:typeof fetch};
export function requestSellerOnboarding(options:RequestOptions & {contactCorrection:SellerContactCorrection;details?:undefined}):Promise<SellerContactCorrectionReceipt>;
export function requestSellerOnboarding(options:RequestOptions & {details:SellerOnboardingDetails;contactCorrection?:undefined}):Promise<SellerOnboardingReceipt>;
export function requestSellerOnboarding(options:RequestOptions & {details?:undefined;contactCorrection?:undefined}):Promise<SellerOnboardingStatus>;
