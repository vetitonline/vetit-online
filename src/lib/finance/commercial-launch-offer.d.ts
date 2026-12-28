export const INTRODUCTORY_OFFER_DAYS:90;
export type LaunchOfferPreview={state:'unscheduled'|'invalid'}|{state:'preview_only';proposedLaunchDate:string;finalOfferDate:string;reviewFromDate:string};
export function previewLaunchOffer(params:URLSearchParams):LaunchOfferPreview;
