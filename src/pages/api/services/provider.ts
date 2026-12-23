import type {APIRoute} from 'astro';
import {getPublicProviderProfile} from '../../../lib/marketplace/provider-profile';
import {ProviderProfileError,providerId} from '../../../lib/services/provider-profile.js';
export const prerender=false;
const reply=(status:number,body:object)=>Response.json({apiVersion:1,...body},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export const GET:APIRoute=async({url})=>{
 try{
  if(url.searchParams.size!==1||!url.searchParams.has('businessId'))return reply(400,{state:'invalid_request'});
  const result=await getPublicProviderProfile(providerId(url.searchParams.get('businessId')));
  return reply(result.state==='available'?200:404,result);
 }catch(error){return error instanceof ProviderProfileError&&error.status===400?reply(400,{state:'invalid_request'}):reply(503,{state:'unavailable'});}
};
