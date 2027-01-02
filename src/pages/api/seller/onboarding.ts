import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {isSameOriginMutation} from '../../../lib/api/request-security.js';
import {readJsonBody} from '../../../lib/api/json-body.js';
import {loadSellerOnboarding,createSellerOnboarding,correctSellerVerificationContact} from '../../../lib/seller/onboarding.server.js';
import {parseBearerAccessToken} from '../../../lib/supabase/auth-token.js';
export const prerender=false;
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization, Cookie'}});
const errorResponse=(error:unknown)=>{
 const code=typeof error==='object'&&error&&'status' in error?Number(error.status):503;
 const status=[400,401,403,409,422].includes(code)?code:503;
 return json({apiVersion:1,state:status===403||status===409?'review_required':status===400||status===422?'invalid':status===401?'unauthenticated':'unconfirmed'},status);
};
export const GET:APIRoute=async({request,cookies})=>{
 if(new URL(request.url).search)return json({apiVersion:1,state:'invalid'},400);
 const auth=await authenticateApiRequest(request,cookies);
 if(auth.state!=='authenticated')return json({apiVersion:1,state:auth.state},auth.state==='unavailable'?503:401);
 const expected=request.headers.get('x-vetit-expected-user');
 if(expected!==null&&expected!==auth.user.id)return json({apiVersion:1,state:'unauthenticated'},401);
 try{return json({apiVersion:1,data:await loadSellerOnboarding(auth.supabase,auth.user.id,{includeVerificationContact:true})});}catch(error){return errorResponse(error);}
};
export const POST:APIRoute=async({request,cookies})=>{
 if(new URL(request.url).search)return json({apiVersion:1,state:'invalid'},400);
 if(!isSameOriginMutation(request))return json({apiVersion:1,state:'forbidden'},403);
 if(request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')return json({apiVersion:1,state:'invalid'},415);
 const auth=await authenticateApiRequest(request,cookies);
 if(auth.state!=='authenticated')return json({apiVersion:1,state:auth.state},auth.state==='unavailable'?503:401);
 const expected=request.headers.get('x-vetit-expected-user');
 if(expected!==null&&expected!==auth.user.id)return json({apiVersion:1,state:'unauthenticated'},401);
 const body=await readJsonBody(request,16384);
 if(!body.ok)return json({apiVersion:1,state:'invalid'},body.status);
 try{return json({apiVersion:1,data:await createSellerOnboarding(auth.supabase,auth.user.id,body.value)});}catch(error){return errorResponse(error);}
};

// Native missing-contact correction only. Existing config/auth enforces the Test
// project, and the caller must explicitly bind a verified bearer to its actor.
export const PATCH:APIRoute=async({request,cookies})=>{
 if(new URL(request.url).search)return json({apiVersion:1,state:'invalid'},400);
 if(!isSameOriginMutation(request))return json({apiVersion:1,state:'forbidden'},403);
 if(!parseBearerAccessToken(request.headers.get('authorization')))return json({apiVersion:1,state:'unauthenticated'},401);
 if(request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')return json({apiVersion:1,state:'invalid'},415);
 const auth=await authenticateApiRequest(request,cookies);
 if(auth.state!=='authenticated')return json({apiVersion:1,state:auth.state},auth.state==='unavailable'?503:401);
 if(request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({apiVersion:1,state:'unauthenticated'},401);
 const body=await readJsonBody(request,2048);
 if(!body.ok)return json({apiVersion:1,state:'invalid'},body.status);
 try{return json({apiVersion:1,data:await correctSellerVerificationContact(auth.supabase,auth.user.id,body.value)});}catch(error){return errorResponse(error);}
};
