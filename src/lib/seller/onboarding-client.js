import {normalizeSellerOnboardingDetails,projectSellerOnboardingStatus,projectSellerOnboardingReceipt,SellerOnboardingError} from './onboarding.js';
import {isSellerUuid} from './validation.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
export async function requestSellerOnboarding({apiBaseUrl,testApiOrigin,accessToken,expectedUserId,details,signal,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(!isSellerUuid(expectedUserId)||typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken))throw new SellerOnboardingError(401);
 const writing=details!==undefined;
 const headers={accept:'application/json',authorization:'Bearer '+accessToken,'x-vetit-expected-user':expectedUserId.toLowerCase()};
 const init={method:writing?'POST':'GET',headers,credentials:'omit',redirect:'error',cache:'no-store',signal};
 if(writing){headers['content-type']='application/json';init.body=JSON.stringify(normalizeSellerOnboardingDetails(details));}
 let response;
 try{response=await fetchImpl(new URL('/api/seller/onboarding',base).href,init);}
 catch{throw new SellerOnboardingError(503);}
 if(response.redirected||!response.ok)throw new SellerOnboardingError(response.redirected?503:response.status);
 let value;try{value=await response.json();}catch{throw new SellerOnboardingError(503);}
 if(value?.apiVersion!==1)throw new SellerOnboardingError(503);
 return writing?projectSellerOnboardingReceipt(value.data):projectSellerOnboardingStatus(value.data);
}
