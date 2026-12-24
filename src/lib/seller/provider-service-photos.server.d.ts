import type {SellerOnboardingBusiness} from './onboarding.js';
import type {ServicePhotoState,ServicePhotoReceipt} from './provider-service-photos.js';
export function readProviderServicePhotos(client:any,businessId:string,listingId?:string|null):Promise<ServicePhotoState[]>;
export function loadProviderPhotoWorkspace(client:any,userId:string,listingId:string):Promise<{business:SellerOnboardingBusiness;state:ServicePhotoState}>;
export function uploadProviderServicePhoto(client:any,userId:string,input:unknown,bytes:Uint8Array):Promise<ServicePhotoReceipt>;
