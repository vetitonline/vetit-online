import type {APIRoute} from 'astro';
import {getPublicVerifiedReviews} from '../../lib/marketplace/verified-reviews';
import {reviewEnabled,publicReviewQuery} from '../../lib/buyer/verified-reviews.js';
export const prerender=false;
export const GET:APIRoute=async({url})=>{
 const reply=(status:number,data:unknown=null)=>Response.json({apiVersion:1,data},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(!reviewEnabled(import.meta.env.PUBLIC_SUPABASE_URL,import.meta.env.VETIT_TEST_VERIFIED_REVIEWS))return reply(404);
 let q;try{q=publicReviewQuery(url.searchParams);}catch{return reply(400);}
 const {status,data}=await getPublicVerifiedReviews(q);return reply(status,data);
};
