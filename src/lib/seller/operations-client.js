import {normalizeSellerOperations} from './operations-contract.js';
import {fulfilmentQueryParams,assertFulfilmentPage} from './fulfilment-queue.js';
export async function requestSellerOperations({baseUrl,accessToken,expectedUserId,signal,fulfilmentQuery=null,fetchImpl=fetch}){
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 if(typeof expectedUserId!=='string'||! /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(expectedUserId))throw Error('Invalid expected account');
 const url=new URL(baseUrl);
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Invalid API origin');
 const target=new URL('/api/seller/operations',url);target.search=fulfilmentQueryParams(fulfilmentQuery).toString();
 const response=await fetchImpl(target.toString(),{
  method:'GET',headers:{accept:'application/json',...(accessToken?{authorization:'Bearer '+accessToken}:{}),'x-vetit-expected-user':expectedUserId},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',signal,
 });
 if(!response.ok||response.redirected)throw Object.assign(Error('Operations unavailable'),{status:response.status});
 const data=normalizeSellerOperations(await response.json());assertFulfilmentPage(data.fulfilments,fulfilmentQuery);return data;
}
