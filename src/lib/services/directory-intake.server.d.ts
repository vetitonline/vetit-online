import type {AuthenticatedApiRequest} from '../supabase/api-auth';
type AdminAuth=Extract<AuthenticatedApiRequest,{state:'authenticated'}>;
type Candidate=Record<string,string|null>;
type WriteArgs={p_expected_actor:string;p_request_id:string;p_batch:string;p_row:number;p_fingerprint:string;p_candidate:Candidate;p_confirmed:true};
type ReadArgs={p_request_id:string};
type RpcResult={data:unknown;error:unknown};
export function directoryIntakeEnabled(url:unknown,flag:unknown):boolean;
export function handleDirectoryIntake(request:Request,options:{
 enabled:boolean;
 authenticate:()=>Promise<AuthenticatedApiRequest>;
 invoke:(auth:AdminAuth,name:'vetit_admin_record_directory_intake'|'vetit_admin_directory_intake',args:WriteArgs|ReadArgs)=>PromiseLike<RpcResult>;
 now?:()=>Date;
}):Promise<Response>;
