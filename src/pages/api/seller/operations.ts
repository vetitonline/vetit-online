import type { APIRoute } from 'astro';
import { authenticateApiRequest } from '../../../lib/supabase/api-auth';
import { loadSellerOperations } from '../../../lib/seller/operations-api.js';

export const prerender = false;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
 status, headers: {'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization, Cookie'},
});
export const GET: APIRoute = async ({request,cookies}) => {
 const auth = await authenticateApiRequest(request,cookies);
 if (auth.state === 'unavailable') return json({state:'unavailable'},503);
 if (auth.state !== 'authenticated') return json({state:'unauthorized'},401);
 try {return json(await loadSellerOperations(auth.supabase,auth.user.id));}
 catch {return json({state:'unavailable'},503);}
};
