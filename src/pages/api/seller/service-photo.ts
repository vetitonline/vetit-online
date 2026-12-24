import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../../lib/supabase/api-auth';
import {isSameOriginMutation} from '../../../lib/api/request-security.js';
import {normalizeServicePhotoUpload,readServicePhotoBytes,servicePhotoExtension} from '../../../lib/seller/provider-service-photos.js';
import {uploadProviderServicePhoto} from '../../../lib/seller/provider-service-photos.server.js';
export const prerender=false;
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization, Cookie'}});
export const POST:APIRoute=async({request,cookies})=>{
 if(new URL(request.url).search)return json({apiVersion:1,state:'invalid'},400);
 // File selection is deliberately web-only until a verified native picker is
 // installed. Do not allow bearer-only or cross-site binary uploads here.
 if(!isSameOriginMutation(request,{allowBearer:false})||request.headers.has('authorization'))return json({apiVersion:1,state:'forbidden'},403);
 const contentType=request.headers.get('content-type');
 if(!servicePhotoExtension(contentType))return json({apiVersion:1,state:'invalid'},415);
 const auth=await authenticateApiRequest(request,cookies);
 if(auth.state!=='authenticated')return json({apiVersion:1,state:auth.state},auth.state==='unavailable'?503:401);
 if(request.headers.get('x-vetit-expected-user')!==auth.user.id)return json({apiVersion:1,state:'unauthenticated'},401);
 try{
  const details=normalizeServicePhotoUpload({businessId:request.headers.get('x-vetit-business'),listingId:request.headers.get('x-vetit-listing'),expectedRevision:request.headers.get('x-vetit-revision'),objectId:request.headers.get('x-vetit-object'),contentType});
  const bytes=await readServicePhotoBytes(request);
  return json({apiVersion:1,data:await uploadProviderServicePhoto(auth.supabase,auth.user.id,details,bytes)});
 }catch(error){
  const code=typeof error==='object'&&error&&'status' in error?Number(error.status):503,status=[400,401,403,409,413,415,422].includes(code)?code:503;
  return json({apiVersion:1,state:status===409?'refresh_required':status===403?'forbidden':status===503?'unconfirmed':'invalid'},status);
 }
};
