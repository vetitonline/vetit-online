import type {DirectoryContactPage} from './directory-public.js';
export type DirectorySearchArgs={p_state:string;p_city:string;p_category:string|null;p_after:string|null;p_limit:number};
export type DirectorySearchInvoke=(args:DirectorySearchArgs)=>PromiseLike<{data:unknown;error:unknown}>;
export function directoryPublicEnabled(url:unknown,flag:unknown):boolean;
export function searchDirectoryContacts(input:unknown,invoke:DirectorySearchInvoke):Promise<DirectoryContactPage>;
export function handleDirectoryContactSearch(request:Request,options:{enabled:boolean;invoke:DirectorySearchInvoke}):Promise<Response>;
