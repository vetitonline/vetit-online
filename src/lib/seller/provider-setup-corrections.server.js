import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
import {isSellerUuid} from './validation.js';
import {SellerOnboardingError} from './onboarding.js';
import {providerSetupCorrectionQuery,normalizeProviderSetupCorrection,readProviderSetupCorrection,editProviderSetupCorrection} from './provider-setup-corrections.js';

const respond=(state,status,extra={})=>Response.json({apiVersion:1,state,...extra},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'}});
const errorStatus=error=>error instanceof SellerOnboardingError?error.status:503;
const verified=(auth,expected)=>auth?.state==='authenticated'&&auth.user?.id===expected;

export async function handleProviderSetupCorrection(request,{enabled,authenticate,invoke}){
 if(!enabled)return respond('unavailable',404);
 const writing=request.method==='PATCH';
 if(!writing&&request.method!=='GET')return respond('method_not_allowed',405);
 const params=new URL(request.url).searchParams;
 if(writing&&params.size)return respond('invalid_request',400);
 if(request.headers.get('sec-fetch-site')?.toLowerCase()==='cross-site'||writing&&!isSameOriginMutation(request))return respond('restricted',403);
 if(writing&&request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return respond('invalid_request',415);
 const expected=request.headers.get('x-vetit-expected-user');
 if(!isSellerUuid(expected)||expected!==expected.toLowerCase())return respond('unauthenticated',401);
 let target;
 if(!writing){try{target=providerSetupCorrectionQuery(params);}catch{return respond('invalid_request',400);}}
 let auth;try{auth=await authenticate();}catch{return respond('unavailable',503);}
 if(auth?.state!=='authenticated')return respond(auth?.state==='unauthenticated'?'unauthenticated':'unavailable',auth?.state==='unauthenticated'?401:503);
 if(!verified(auth,expected))return respond('unauthenticated',401);
 const clientFor=identity=>({rpc:(name,args)=>invoke(identity,name,args)});
 if(writing){
  const body=await readJsonBody(request,8192);if(!body.ok)return respond('invalid_request',body.status);
  try{target=normalizeProviderSetupCorrection(body.value);}
  catch(error){return respond('invalid_request',errorStatus(error)===422?422:400);}
 }
 try{
  const result=writing?await editProviderSetupCorrection(clientFor(auth),target,async t=>{
   // A write receipt is not sufficient. Re-authenticate the same actor and
   // independently fetch the current state, with no fallback or retry.
   try{
    const fresh=await authenticate();
    if(!verified(fresh,expected))throw Error('Session changed');
    return await readProviderSetupCorrection(clientFor(fresh),t);
   }catch{throw new SellerOnboardingError(503);}
  }):await readProviderSetupCorrection(clientFor(auth),target);
  return respond('available',200,{item:result});
 }catch(error){
  const code=errorStatus(error);
  if(code===403)return respond('restricted',403);
  if(code===409)return respond('conflict',409);
  if(code===422||code===400)return respond('invalid_request',code);
  return respond(writing?'confirmation_required':'unavailable',503);
 }
}
