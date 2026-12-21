import type {BuyerAddressInput} from './validation.js';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '../supabase/database.types';
export function isAddressRevision(value:unknown):value is string;
export function normalizeAddressEdit(input:unknown):BuyerAddressInput & {id:string;expectedUpdatedAt:string};
export function updateExistingDeliveryAddress(client:SupabaseClient<Database>,owner:string,input:unknown,now?:number):Promise<{status:number;addressId?:string}>;
