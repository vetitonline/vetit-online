import {createClient} from '@supabase/supabase-js';
import type {Database} from '../supabase/database.types';
import {getSupabasePublicConfig} from '../supabase/config';
import {callProposedCommerceRpc} from '../supabase/proposed-commerce-rpc';
import {publicReviewQuery,normalizePublicReviewPage,reviewErrorStatus} from '../buyer/verified-reviews.js';
export async function getPublicVerifiedReviews(input:unknown){
 const query=publicReviewQuery(input),config=getSupabasePublicConfig();
 if(!config)return {status:503,data:null};
 const client=createClient<Database>(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 try{
  const {data,error}=await callProposedCommerceRpc(client,'vetit_verified_review_public',{p_query:query});
  if(error)return {status:503,data:null};
  if((data as {state?:string})?.state!=='available')return {status:reviewErrorStatus((data as {state?:string})?.state),data:null};
  return {status:200,data:normalizePublicReviewPage(data,query)};
 }catch{return {status:503,data:null};}
}
