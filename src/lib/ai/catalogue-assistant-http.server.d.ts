import type { APIRoute } from 'astro';
export function createCatalogueAssistantHttpHandler(options?:{
 enabled?:boolean;authenticate?:(request:Request,cookies:unknown)=>Promise<unknown>;
 readTaxonomy?:(request:Request,cookies:unknown)=>Promise<unknown>;
 authorizeUse?:(input:{userId:string;signal:AbortSignal})=>Promise<boolean>;
 provider?:{suggest:(input:unknown,options:{signal:AbortSignal})=>Promise<unknown>};
 timeoutMs?:number;
}):APIRoute;
