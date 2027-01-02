export type SellerBusinessType='individual'|'company'|'farm'|'other';
export type SellerOnboardingDetails={display_name:string;legal_name:string;business_type:SellerBusinessType;public_email:string;public_phone:string;website_url:string};
export const sellerBusinessTypes:SellerBusinessType[];
export type SellerOnboardingBusiness={id:string;displayName:string;businessType:SellerBusinessType|'clinic'|'service_provider';verificationStatus:'pending'|'verified'|'rejected';verificationContactPresent?:boolean};
export type SellerOnboardingStatus={state:'can_create'|'review_required';business:null}|{state:'existing';business:SellerOnboardingBusiness};
export type SellerOnboardingReceipt={state:'existing';business:SellerOnboardingBusiness;outcome:'created'|'reused'};
export type SellerContactCorrection={businessId:string;public_email:string;public_phone:string};
export type SellerContactCorrectionReceipt={state:'existing';business:SellerOnboardingBusiness;outcome:'contact_added'};
export function normalizeSellerContactCorrection(value:unknown):SellerContactCorrection;
export function projectSellerContactCorrectionReceipt(value:unknown,businessId:string):SellerContactCorrectionReceipt;
export class SellerOnboardingError extends Error{status:number;constructor(status?:number,message?:string)}
export function sellerVerificationContactPresent(value:unknown):boolean;
export function normalizeSellerOnboardingDetails(value:unknown):SellerOnboardingDetails;
export function projectSellerOnboardingStatus(value:unknown):SellerOnboardingStatus;
export function projectSellerOnboardingReceipt(value:unknown):SellerOnboardingReceipt;
