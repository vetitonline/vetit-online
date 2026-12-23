import {createClient} from '@supabase/supabase-js';
import type {Database} from '../supabase/database.types';
import {getSupabasePublicConfig} from '../supabase/config';
import {ProviderProfileError,providerId} from '../services/provider-profile.js';
import {readPublicProviderProfile} from '../services/provider-profile.server.js';

export async function getPublicProviderProfile(businessId:string){
 const id=providerId(businessId);
 const config=getSupabasePublicConfig();
 if(!config)throw new ProviderProfileError();
 const client=createClient<Database>(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 return readPublicProviderProfile(client,id);
}
