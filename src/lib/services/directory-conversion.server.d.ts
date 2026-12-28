import type {AuthenticatedApiRequest} from '../supabase/api-auth';
import type {DirectoryConversionSummary} from './directory-conversion.js';
type Auth=Extract<AuthenticatedApiRequest,{state:'authenticated'}>;
type Result={state:'available';status:200;summary:DirectoryConversionSummary}|{state:'unavailable'|'restricted'|'invalid_request'|'unauthenticated';status:number};
export function directoryConversionEnabled(url:unknown,flag:unknown):boolean;
export function loadDirectoryConversion(options:{enabled:boolean;request:Request;authenticate:()=>Promise<AuthenticatedApiRequest>;invoke:(auth:Auth,args:{p_expected_actor:string;p_state:string|null;p_city:string|null})=>PromiseLike<{data:unknown;error:unknown}>}):Promise<Result>;
