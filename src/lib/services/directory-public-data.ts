import {createClient} from '@supabase/supabase-js';
import {getSupabasePublicConfig} from '../supabase/config';
import type {Database} from '../supabase/database.types';
import {directoryPublicEnabled,type DirectorySearchInvoke} from './directory-public.server.js';
export const directoryPublicConfigured=()=>directoryPublicEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_DIRECTORY_PUBLIC);
export const invokeDirectoryContactSearch:DirectorySearchInvoke=async args=>{
 if(!directoryPublicConfigured())return {data:null,error:true};
 const config=getSupabasePublicConfig();
 if(!config)return {data:null,error:true};
 // Deliberately anonymous, using only public config. Never forwards cookies,
 // caller bearer, service role, or user/location identity to this read.
 const client=createClient<Database>(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const rpc=client.rpc.bind(client) as unknown as (name:string,args:object)=>PromiseLike<{data:unknown;error:unknown}>;
 return rpc('vetit_directory_contact_search',args);
};
