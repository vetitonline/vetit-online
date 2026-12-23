import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '../supabase/database.types';
import type {ProviderProfileResult} from './provider-profile.js';
export function readPublicProviderProfile(client:SupabaseClient<Database>,businessId:string,now?:Date):Promise<ProviderProfileResult>;
