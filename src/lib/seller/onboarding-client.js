import {normalizeSellerOnboardingDetails,normalizeSellerContactCorrection,projectSellerContactCorrectionReceipt,projectSellerOnboardingStatus,projectSellerOnboardingReceipt,SellerOnboardingError} from './onboarding.js';
import {isSellerUuid} from './validation.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
export async function requestSellerOnboarding({apiBaseUrl,testApiOrigin,accessToken,expectedUserId,details,contactCorrection,signal,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(!isSellerUuid(expectedUserId)||typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken))throw new SellerOnboardingError(401);
 if(details!==undefined&&contactCorrection!==undefined)throw new SellerOnboardingError(400);
 const correcting=contactCorrection!==undefined;
 const correction=correcting?normalizeSellerContactCorrection(contactCorrection):null;
 const writing=details!==undefined;
 const headers={accept:'application/json',authorization:'Bearer '+accessToken,'x-vetit-expected-user':expectedUserId.toLowerCase()};
 const init={method:correcting?'PATCH':writing?'POST':'GET',headers,credentials:'omit',redirect:'error',cache:'no-store',signal};
 if(writing||correcting){headers['content-type']='application/json';init.body=JSON.stringify(correcting?correction:normalizeSellerOnboardingDetails(details));}
 let response;
 try{response=await fetchImpl(new URL('/api/seller/onboarding',base).href,init);}
 catch{throw new SellerOnboardingError(503);}
 if(response.redirected||!response.ok)throw new SellerOnboardingError(response.redirected?503:response.status);
 let value;try{value=await response.json();}catch{throw new SellerOnboardingError(503);}
 if(value?.apiVersion!==1)throw new SellerOnboardingError(503);
 return correcting?projectSellerContactCorrectionReceipt(value.data,correction.businessId):writing?projectSellerOnboardingReceipt(value.data):projectSellerOnboardingStatus(value.data);
}
