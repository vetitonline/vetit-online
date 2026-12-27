import type {AuthenticatedApiRequest} from '../supabase/api-auth';
type Auth=Extract<AuthenticatedApiRequest,{state:'authenticated'}>;
type Name='vetit_directory_claim'|'vetit_accept_directory_claim'|'vetit_admin_offer_directory_claim'|'vetit_admin_decide_directory_claim';
export function directoryClaimsEnabled(url:unknown,flag:unknown):boolean;
export function handleDirectoryClaim(request:Request,config:{enabled:boolean;mode:'owner'|'admin';authenticate:()=>Promise<AuthenticatedApiRequest>;invoke:(auth:Auth,name:Name,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>}):Promise<Response>;
