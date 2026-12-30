import {normalizeActivationCommand,projectActivationReceipt,activationViewQuery,projectReviewerActivationCase,projectActivationQueue,projectOwnerActivation} from './provider-activation.js';
import {SellerOnboardingError} from './onboarding.js';
import {isSellerUuid} from './validation.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
export async function requestProviderActivation({apiBaseUrl,testApiOrigin,accessToken,expectedUserId,view={kind:'owner'},command,signal,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(!isSellerUuid(expectedUserId)||typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken))throw new SellerOnboardingError(401);
 const headers={accept:'application/json',authorization:'Bearer '+accessToken,'x-vetit-expected-user':expectedUserId.toLowerCase()};
 const writing=command!==undefined,init={method:writing?'POST':'GET',headers,credentials:'omit',redirect:'error',cache:'no-store',signal};
 let body;
 if(writing){body=normalizeActivationCommand(command);headers['content-type']='application/json';init.body=JSON.stringify(body);}
 const url=new URL('/api/seller/provider-activation'+(writing?'':activationViewQuery(view)),base).href;
 let response;try{response=await fetchImpl(url,init);}catch{throw new SellerOnboardingError(503);}
 if(response.redirected||!response.ok)throw new SellerOnboardingError(response.redirected?503:response.status);
 let value;try{value=await response.json();}catch{throw new SellerOnboardingError(503);}
 if(value?.apiVersion!==1)throw new SellerOnboardingError(503);
 if(writing)return projectActivationReceipt(value.data,body);
 if(view.kind==='owner')return projectOwnerActivation(value.data);
 if(view.kind==='queue')return projectActivationQueue(value.data);
 const result=projectReviewerActivationCase(value.data);
 if(result.requestId!==view.requestId)throw new SellerOnboardingError(503);
 return result;
}
