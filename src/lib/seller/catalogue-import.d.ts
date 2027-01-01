import type {CatalogueFields,CatalogueCategory} from './catalogue-contract.js';
export const CATALOGUE_CSV_HEADER:string;
export const CATALOGUE_CSV_LIMIT:number;
export const CATALOGUE_CSV_SIZE:number;
export type ImportRow={index:number;status:'invalid'|'ready'|'saved'|'uncertain';error?:string;title?:string;description?:string;category?:string;species?:string[];price?:string;fields?:CatalogueFields;slug?:string;listingId?:string};
export type ImportView={phase:'loading'|'ready'|'saving'|'blocked'|'closed'|'unavailable';error:string|null;rows:ImportRow[];businessName:string;categories:string[];animals:string[]};
export function previewCatalogueCsv(source:string,data:unknown,businessId:string):ImportRow[];
export function createCatalogueImport(options:{session:{snapshot:()=>{userId:string}|null;subscribe:(fn:(v:{userId:string}|null)=>void)=>()=>void;getSession:()=>Promise<{userId:string;accessToken:string}>};apiBaseUrl:string;testApiOrigin:string;businessId:string;render:(view:ImportView)=>void;request?:Function;timeoutMs?:number}):{load():Promise<void>;preview(source:string):boolean;clearPreview():void;save(index:number):Promise<void>;clear():void;dispose():void};
