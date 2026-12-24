import {normalizeSellerOperations} from './operations-contract.js';
export async function requestSellerOperations({baseUrl,accessToken,expectedUserId,signal,fetchImpl=fetch}){
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 if(typeof expectedUserId!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(expectedUserId))throw Error('Invalid expected account');
 const url=new URL(baseUrl);
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Invalid API origin');
 const response=await fetchImpl(new URL('/api/seller/operations',url).toString(),{
  method:'GET',headers:{accept:'application/json',...(accessToken?{authorization:'Bearer '+accessToken}:{}),'x-vetit-expected-user':expectedUserId},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,
 });
 if(!response.ok||response.redirected)throw Object.assign(Error('Operations unavailable'),{status:response.status});
 return normalizeSellerOperations(await response.json());
}
