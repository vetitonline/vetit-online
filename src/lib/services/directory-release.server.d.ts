import type {AuthenticatedApiRequest} from '../supabase/api-auth';
type Auth=Extract<AuthenticatedApiRequest,{state:'authenticated'}>;
type Name='vetit_admin_directory_intake'|'vetit_admin_directory_contact_release'|'vetit_admin_release_directory_contact'|'vetit_admin_withdraw_directory_contact';
export function directoryReleaseEnabled(url:unknown,flag:unknown):boolean;
export function handleDirectoryRelease(request:Request,options:{enabled:boolean;authenticate:()=>Promise<AuthenticatedApiRequest>;invoke:(auth:Auth,name:Name,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:unknown}>}):Promise<Response>;
