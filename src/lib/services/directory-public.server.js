import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {normalizeDirectoryContactQuery,projectDirectoryContactPage} from './directory-public.js';
export const directoryPublicEnabled=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
export async function searchDirectoryContacts(input,invoke){
 const q=normalizeDirectoryContactQuery(input);
 const {data,error}=await invoke({p_state:q.state,p_city:q.city,p_category:q.category,p_after:q.after,p_limit:q.limit});
 if(error)throw Error('Contact directory temporarily unavailable.');
 return projectDirectoryContactPage(data,q);
}
const json=(state,status,extra={})=>Response.json({apiVersion:1,state,...extra},{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
export async function handleDirectoryContactSearch(request,{enabled,invoke}){
 if(!enabled)return json('unavailable',404);
 if(request.method!=='GET')return json('invalid_request',405);
 let q;
 try{q=normalizeDirectoryContactQuery(new URL(request.url).searchParams);}catch{return json('invalid_request',400);}
 try{const page=await searchDirectoryContacts(q,invoke);return json('available',200,{items:page.items,hasMore:page.hasMore});}
 catch{return json('unavailable',503);}
}
