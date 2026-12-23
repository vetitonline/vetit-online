export type ProviderListing={id:string;title:string;category:string;duration:number|null;amountMinor:number|null;currencyCode:string;appointmentRequired:boolean};
export type PublicProviderProfile={state:'available';business:{id:string;display_name:string};profile:{provider_type:string;biography:string|null;contact_email:string|null;contact_phone:string|null};listings:ProviderListing[];locations:{address_line1:string|null;locality:string|null;city:string|null}[];availability:{service_listing_id:string;weekday:number;start_local_time:string;end_local_time:string;timezone:string}[];truncated:boolean};
export type ProviderProfileResult=PublicProviderProfile|{state:'not_found'};
export const PROVIDER_LIST_LIMIT:number;
export const PROVIDER_DETAIL_LIMIT:number;
export class ProviderProfileError extends Error{status:number;constructor(status?:number)}
export function providerId(value:unknown):string;
export function normalizeProviderProfile(value:unknown,expectedId:string):ProviderProfileResult;
export function requestProviderProfile(args:{baseUrl:string;businessId:string;signal?:AbortSignal;fetchImpl?:typeof fetch}):Promise<ProviderProfileResult>;
