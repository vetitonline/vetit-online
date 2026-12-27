import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {normalizeDirectoryContactQuery,directoryContactQueryString,projectDirectoryContactPage} from './directory-public.js';
export async function requestDirectoryContacts({filters,apiBaseUrl,testApiOrigin,signal,fetchImpl=globalThis.fetch}){
 const q=normalizeDirectoryContactQuery(filters),path='/api/services/directory'+directoryContactQueryString(q);
 const target=apiBaseUrl!==undefined||testApiOrigin!==undefined?new URL(path,resolveMobileApiBase(apiBaseUrl,testApiOrigin)).href:path;
 const response=await fetchImpl(target,{method:'GET',headers:{accept:'application/json'},credentials:'omit',cache:'no-store',redirect:'error',signal});
 if(response.redirected||response.status!==200)throw Error('Contact directory temporarily unavailable.');
 const payload=await response.json();
 if(payload?.apiVersion!==1)throw Error('Unsupported contact directory response.');
 const {apiVersion,...page}=payload;
 return projectDirectoryContactPage(page,q);
}
