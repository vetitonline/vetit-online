import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';

// Only an explicitly configured organisation mailbox, never a guessed address,
// personal mailbox, URL, query string or recipient list.
export function validDirectoryPrivacyEmail(value){
 return typeof value==='string'&&value.length<=96&&/^[a-z0-9]+(?:[._-][a-z0-9]+)*@vetit\.online$/.test(value);
}
export function directoryPrivacyEmail(origin,flag,mailbox){
 return origin===TEST_SUPABASE_ORIGIN&&flag==='true'&&validDirectoryPrivacyEmail(mailbox)?mailbox:null;
}
const response=(state,status,extra={})=>Response.json({apiVersion:1,state,...extra},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function handleDirectoryPrivacyContact(request,email){
 if(request.method!=='GET')return response('invalid_request',405);
 if(new URL(request.url).searchParams.size)return response('invalid_request',400);
 if(!validDirectoryPrivacyEmail(email))return response('unavailable',404);
 return response('available',200,{email});
}
export async function requestDirectoryPrivacyContact({apiBaseUrl,testApiOrigin,signal,fetchImpl=globalThis.fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 const result=await fetchImpl(new URL('/api/services/directory-privacy',base).href,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',headers:{accept:'application/json'},signal});
 if(result.redirected||result.status!==200)throw Error('Directory privacy contact unavailable.');
 const body=await result.json();
 if(body?.apiVersion!==1||body.state!=='available'||!validDirectoryPrivacyEmail(body.email)||Object.keys(body).sort().join(',')!=='apiVersion,email,state')throw Error('Directory privacy contact unavailable.');
 return body.email;
}
