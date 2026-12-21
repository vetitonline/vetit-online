import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '../supabase/database.types';
type Auth={state:string;user?:{app_metadata?:Record<string,unknown>};supabase?:SupabaseClient<Database>};
type Species={id:string;label:string;active:boolean};
type Result={status:number;message?:string;category?:{id:string;name:string;state:string;revision:string};mapped?:Species[];available?:Species[];linked?:boolean};
export function readCategorySpecies(auth:Auth,id:string):Promise<Result>;
export function addCategorySpecies(auth:Auth,id:string,request:Request):Promise<Result>;
