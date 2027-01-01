import type {APIRoute} from 'astro';
import {authenticateApiRequest} from '../../lib/supabase/api-auth';
import {callProposedCommerceRpc} from '../../lib/supabase/proposed-commerce-rpc';
import {communityEnabled,communityQuery,communityCommand,normalizeCommunityPage,normalizeCommunityReceipt,failureStatus} from '../../lib/community/community.js';
import {isSameOriginMutation} from '../../lib/api/request-security.js';
import {readBoundedBody} from '../../lib/api/read-bounded-body';
export const prerender=false;
const response=(status:number,data:unknown=null)=>new Response(JSON.stringify({apiVersion:1,data}),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
const handle:APIRoute=async({request,cookies})=>{
 if(!communityEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_COMMUNITY))return response(404);
 const auth=await authenticateApiRequest(request,cookies);
 if(auth.state!=='authenticated')return response(auth.state==='unauthenticated'?401:503);
 if(request.headers.get('X-Vetit-Expected-User')!==auth.user.id)return response(403);
 const staff=[true,'true'].includes(auth.user.app_metadata?.vetit_admin);
 try{
  if(request.method==='GET'){
   let query;try{query=communityQuery(new URL(request.url).searchParams);}catch{return response(422);}
   if(query.view==='admin'&&!staff)return response(403);
   const {data,error}=await callProposedCommerceRpc(auth.supabase,'vetit_community_read',{p_query:query});
   if(error)return response(503);
   if((data as {state?:string})?.state!=='available')return response(failureStatus((data as {state?:string})?.state));
   return response(200,{...normalizeCommunityPage(data,query,auth.user.id),state:'available',actorId:auth.user.id});
  }
  if(new URL(request.url).search||!isSameOriginMutation(request)||!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??''))return response(403);
  let command;try{command=communityCommand(JSON.parse(await readBoundedBody(request,8192)));}catch{return response(422);}
  if(command.action==='moderate'&&!staff)return response(403);
  const {data,error}=await callProposedCommerceRpc(auth.supabase,'vetit_community_command',{p_command:command});
  if(error)return response(503);
  const state=(data as {state?:string})?.state;
  if(!state||!['submitted','already_submitted','reported','already_reported','withdrawn','moderated','blocked','already_blocked','unblocked'].includes(state))return response(failureStatus(state));
  const receipt=normalizeCommunityReceipt(data,command,auth.user.id);
  return response(200,{...receipt,actorId:auth.user.id,...(command.action==='submit'?{clientRequestId:command.clientRequestId}:{})});
 }catch{return response(503);}
};
export const GET=handle;
export const POST=handle;
