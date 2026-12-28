import type {AuthenticatedApiRequest} from '../supabase/api-auth';
type Auth=Extract<AuthenticatedApiRequest,{state:'authenticated'}>;
type Name='vetit_directory_correction'|'vetit_submit_directory_correction'|'vetit_admin_pending_directory_corrections'|'vetit_admin_resolve_directory_correction';
export function directoryCorrectionsEnabled(url:unknown,flag:unknown):boolean;
export function handleDirectoryCorrection(request:Request,options:{enabled:boolean;mode:'admin'|'reporter';authenticate:()=>Promise<AuthenticatedApiRequest>;invoke:(auth:Auth,name:Name,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>}):Promise<Response>;
