import {isServiceReviewAction,normalizeServiceReviewAction} from './provider-service-review.js';
import {normalizeServiceDraft,projectProviderServices,projectProviderServiceWriteReceipt,isServiceEdit,normalizeServiceEdit} from './provider-services.js';
import {SellerOnboardingError} from './onboarding.js';
import {isSellerUuid} from './validation.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
export async function requestProviderServices({apiBaseUrl,testApiOrigin,accessToken,expectedUserId,details,signal,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(!isSellerUuid(expectedUserId)||typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken))throw new SellerOnboardingError(401);
 const writing=details!==undefined,editing=isServiceEdit(details);
 const headers={accept:'application/json',authorization:'Bearer '+accessToken,'x-vetit-expected-user':expectedUserId.toLowerCase()};
 const init={method:editing?'PATCH':writing?'POST':'GET',headers,credentials:'omit',redirect:'error',cache:'no-store',signal};
 if(writing){headers['content-type']='application/json';init.body=JSON.stringify(isServiceReviewAction(details)?normalizeServiceReviewAction(details):editing?normalizeServiceEdit(details):normalizeServiceDraft(details));}
 let response;
 try{response=await fetchImpl(new URL('/api/seller/provider-services',base).href,init);}
 catch{throw new SellerOnboardingError(503);}
 if(response.redirected||!response.ok)throw new SellerOnboardingError(response.redirected?503:response.status);
 let value;try{value=await response.json();}catch{throw new SellerOnboardingError(503);}
 if(value?.apiVersion!==1)throw new SellerOnboardingError(503);
 return writing?projectProviderServiceWriteReceipt(value.data,details):projectProviderServices(value.data);
}
