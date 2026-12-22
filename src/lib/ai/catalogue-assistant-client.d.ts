import type {CatalogApiResponse,CatalogRequestFilters} from '../marketplace/catalog-client.js';
export function requestCatalogueSuggestion(input:{query:string;language:string;consent:boolean},options:{
 taxonomy:CatalogApiResponse['taxonomy'];baseUrl?:string;testApiOrigin?:string;accessToken?:string;expectedUserId?:string;signal?:AbortSignal;fetchImpl?:typeof fetch;
}):Promise<{state:'suggested';destination:{filters:CatalogRequestFilters;webPath:string;apiUrl:string}}|{state:'unsupported'|'unavailable'|'signin';destination:null}>;
