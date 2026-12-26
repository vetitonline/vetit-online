import type {CheckoutQuote} from './checkout-quote.js';
export type ReturnPolicyPreview={state:'review_required'}|{state:'released';releaseId:string;policyRevision:string;locale:'en-IN';disclosureText:string;disclosureDigest:string};
export type ReturnPolicyPreviewArgs={p_lines:{listing_id:string;variant_id:string}[]};
export function returnPolicyReleaseEnabled(origin:unknown,flag:unknown):boolean;
export function validDisclosureText(value:unknown):value is string;
export function normalizeReturnPolicyPreview(value:unknown,variantId:unknown):ReturnPolicyPreview;
export function reviewCheckoutReturnPolicies(quote:CheckoutQuote,invoke:(args:ReturnPolicyPreviewArgs)=>Promise<{data:unknown;error:unknown}>):Promise<CheckoutQuote>;
export function returnPolicyPreviewCopy(language?:string):{heading:string;review_required:string;released:string;note:string};
