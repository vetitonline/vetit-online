import type {AuthenticatedApiRequest} from '../supabase/api-auth';
type Auth=Extract<AuthenticatedApiRequest,{state:'authenticated'}>;
type Name='vetit_directory_interest'|'vetit_submit_directory_interest'|'vetit_withdraw_directory_interest'|'vetit_admin_pending_directory_interest'|'vetit_admin_resolve_directory_interest';
export function directoryInterestEnabled(url:unknown,flag:unknown):boolean;
export function handleDirectoryInterest(request:Request,options:{enabled:boolean;mode:'admin'|'provider';authenticate:()=>Promise<AuthenticatedApiRequest>;invoke:(auth:Auth,name:Name,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>}):Promise<Response>;
