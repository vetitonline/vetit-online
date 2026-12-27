// Request-scoped bridge to the existing Supabase Auth getUser verifier. This
// module is intentionally not mounted by the hosted Astro routes or native
// Test API allowlist. Only an explicitly configured local host may call it.
import type {AstroCookies} from 'astro';
import {authenticateApiRequest} from '../supabase/api-auth';
import {getSupabasePublicConfig} from '../supabase/config';
import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {createTestPayableCheckoutHost,type CheckoutHostConfig} from './payable-checkout-host.server.js';
export function createAstroDisposableCheckoutHost(options:Omit<CheckoutHostConfig,'verifyRequest'>,cookies:AstroCookies){
 if(options.enabled!==true)return createTestPayableCheckoutHost();
 const config=getSupabasePublicConfig();
 if(config?.url!==TEST_SUPABASE_ORIGIN||options.supabaseUrl!==config.url)throw Error('Test Auth configuration required');
 return createTestPayableCheckoutHost({...options,verifyRequest:async request=>{
  const auth=await authenticateApiRequest(request,cookies);
  if(auth.state!=='authenticated')return {state:auth.state};
  // Do not pass the Supabase client, token, metadata or email to checkout.
  return {state:'authenticated',user:{id:auth.user.id,is_anonymous:auth.user.is_anonymous}};
 }});
}
