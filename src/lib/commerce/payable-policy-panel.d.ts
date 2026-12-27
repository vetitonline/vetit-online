import type {PayablePolicyStatus} from './payable-policy-client.js';
/** Opaque contextRevision must change on cart or delivery selection change; never derive it from a quote alone. */
export type PayablePolicyContext={enabled:boolean;holdAttempt:string;expectedUserId:string;contextRevision:string;expiresAtMs?:number;baseUrl:string;testApiOrigin:string};
export const blankPayablePolicyPanel:PayablePolicyStatus;
export function payablePolicyContextKey(context:PayablePolicyContext|null):string|null;
export function payablePolicyPanelModel(state?:PayablePolicyStatus,language?:string):{language:string;direction:'ltr'|'rtl';fallbackNotice:string|null;heading:string;notice:string;status:string;reviewLabel:string;acceptLabel:string;busy:boolean;canReview:boolean;canAccept:boolean;lines:{key:string;title:string;sku:string;amount:string;version:string;locale:string;disclosureText:string}[];totals:{label:string;value:string}[]};
