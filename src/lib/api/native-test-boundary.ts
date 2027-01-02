import {stockHealthQuery} from '../seller/stock-health.js';
import {parseBearerAccessToken} from '../supabase/auth-token.js';
import {parsePaymentNotificationQuery} from '../buyer/payment-notifications.js';
import {parseOrderNotificationQuery} from '../buyer/order-notifications.js';
import {parseSupportNotificationQuery} from '../support/notifications.js';
import {parseSupportHistoryQuery} from '../support/history.js';
import {reviewQuery,publicReviewQuery} from '../buyer/verified-reviews.js';
import {favouriteQuery} from '../buyer/favourites.js';
import {returnQuery} from '../buyer/return-intake.js';
import {returnHistoryQuery} from '../buyer/return-history.js';
import {communityQuery} from '../community/community.js';
import {providerSetupCorrectionQuery} from '../seller/provider-setup-corrections.js';
import {normalizeDirectoryContactQuery} from '../services/directory-public.js';
import {serviceLocationPostStatus} from './public-service-request.js';

const publicReads = new Set(['/api/catalog', '/api/catalog/window', '/api/services', '/api/services/slots']);
const signedMethods = new Map<string,readonly string[]>([
  ['/api/moderation-session',['GET']],
  ['/api/moderation',['GET','POST']],
  ['/api/buyer/orders',['GET']],
  ['/api/buyer/payment-notifications',['GET','POST']],
  ['/api/buyer/order-notifications',['GET','POST']],
  ['/api/account/deletion-request',['GET','POST']],
  ['/api/account/support',['GET','POST']],
  ['/api/account/animals',['GET','POST']],
  ['/api/account/animal-reminders',['GET','POST']],
  ['/api/community',['GET','POST']],
  ['/api/account/support-history',['GET']],
  ['/api/account/support-notifications',['GET','POST']],
  ['/api/buyer/order-cancellation',['GET','POST']],
  ['/api/buyer/item-return',['GET','POST']],
  ['/api/buyer/return-history',['GET']],
  ['/api/buyer/favourites',['GET','POST']],
  ['/api/buyer/reviews',['GET','POST']],
  ['/api/buyer/addresses',['GET','POST','PATCH']],
  ['/api/buyer/cart',['GET','POST']],
  ['/api/appointments',['GET','POST']],
  ['/api/buyer/appointments',['POST']],
  ['/api/checkout/quote',['POST']],
  ['/api/checkout/hold',['POST']],
  ['/api/seller/catalogue',['GET','POST']],
  ['/api/seller/onboarding',['GET','POST','PATCH']],
  ['/api/seller/provider-setup',['GET','POST']],
  ['/api/seller/provider-setup-correction',['GET','PATCH']],
  ['/api/seller/provider-activation',['GET','POST']],
  ['/api/seller/directory-claim',['POST']],
  ['/api/services/directory-correction',['POST']],
  ['/api/services/directory-interest',['POST']],
  ['/api/seller/provider-services',['GET','POST','PATCH']],
  ['/api/seller/operations',['GET']],
  ['/api/seller/stock-health',['GET','POST']],
  ['/api/seller/dispatch-address',['GET']],
  ['/api/seller/fulfilments',['POST']],
  ['/api/seller/inventory',['POST']],
  ['/api/seller/stock-batch',['POST']],
  // The route remains disabled unless provider, quota and auth are configured.
  ['/api/catalog/assistant',['POST']],
]);
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const reject=(status:number,error:string)=>Response.json({error},{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
/** Restrict the separate device-facing Test deployment before any page or RPC runs.
 * Only exact paths and implemented methods; syntactically valid bearers are
 * admitted to the handler, never considered authenticated by this boundary. */
export function nativeTestApiRejection(request: Request): Response | undefined {
  const url=new URL(request.url);
  const path=url.pathname.replace(/\/$/,'');
  const method=request.method;
  if(method==='GET'&&path==='/api/services/directory-privacy')return url.searchParams.size?reject(400,'Invalid directory privacy request'):undefined;
  if(method==='GET'&&path==='/api/services/directory'){try{normalizeDirectoryContactQuery(url.searchParams);return;}catch{return reject(400,'Invalid contact directory request');}}
  if(method==='GET'&&path==='/api/services/provider'){
    const id=url.searchParams.get('businessId');
    return url.searchParams.size===1&&id!==null&&uuid.test(id)?undefined:reject(400,'Invalid provider profile request');
  }
  if(method==='GET'&&path==='/api/reviews'){try{publicReviewQuery(url.searchParams);return;}catch{return reject(400,'Invalid public review request');}}
  if(method==='GET'&&publicReads.has(path))return;
  if(method==='POST'&&path==='/api/services'){
    const status=serviceLocationPostStatus(request);
    return status?reject(status,'Invalid location search request'):undefined;
  }
  // Public policy quote is separate from the private dashboard. No mixed
  // query, duplicate identifier, provider or notification scope is admitted.
  if(method==='GET'&&path==='/api/appointments'&&url.searchParams.has('serviceListingId')){
    const id=url.searchParams.get('serviceListingId');
    return url.searchParams.size===1&&id!==null&&uuid.test(id)?undefined:reject(400,'Invalid service policy request');
  }
  if(!signedMethods.get(path)?.includes(method))return reject(404,'Not found');
  // The native saved-cart client uses only this versioned, expected-account
  // guarded view. Legacy cart methods remain outside the device API.
  if(path==='/api/buyer/cart'&&(url.searchParams.size!==1||url.searchParams.get('view')!=='saved'))return reject(404,'Not found');
  if(path==='/api/seller/provider-setup-correction'){try{if(method==='GET')providerSetupCorrectionQuery(url.searchParams);else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid provider setup correction request');}}
  if(['/api/seller/onboarding','/api/seller/provider-setup','/api/seller/provider-services'].includes(path)&&url.search)return reject(400,'Invalid seller onboarding request');
  if(path==='/api/buyer/payment-notifications'){try{if(method==='GET')parsePaymentNotificationQuery(url.searchParams);else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid payment notification request');}}
  if(path==='/api/buyer/order-notifications'){try{if(method==='GET')parseOrderNotificationQuery(url.searchParams);else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid order notification request');}}
  if(path==='/api/account/support-notifications'){try{if(method==='GET')parseSupportNotificationQuery(url.searchParams);else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid support notification request');}}
  if(path==='/api/account/support-history'){try{parseSupportHistoryQuery(url.searchParams);}catch{return reject(400,'Invalid support history request');}}
  if(path==='/api/community'){try{if(method==='GET'){if(communityQuery(url.searchParams).view==='admin')return reject(404,'Not found');}else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid community request');}}
  if(path==='/api/account/animal-reminders'&&url.searchParams.size!==0)return reject(400,'Invalid animal reminder request');
  if(path==='/api/account/animals'&&url.searchParams.size!==0)return reject(400,'Invalid animal profile request');
  if(path==='/api/account/support'&&url.searchParams.size!==0)return reject(400,'Invalid support request');
  if(path==='/api/account/deletion-request'&&url.searchParams.size!==0)return reject(400,'Invalid privacy request');
  if(path==='/api/buyer/reviews'){try{if(method==='GET'){if(reviewQuery(url.searchParams).view==='admin')return reject(404,'Not found');}else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid review request');}}
  if(path==='/api/buyer/favourites'){try{if(method==='GET')favouriteQuery(url.searchParams);else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid favourites request');}}
  if(path==='/api/buyer/return-history'){try{returnHistoryQuery(url.searchParams);}catch{return reject(400,'Invalid return history request');}}
  if(path==='/api/buyer/item-return'){try{if(method==='GET')returnQuery(url.searchParams);else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid return request');}}
  if(path==='/api/buyer/order-cancellation'){
    const id=url.searchParams.get('orderId');
    if(method==='GET'?(url.searchParams.size!==1||id===null||!uuid.test(id)):url.searchParams.size!==0)return reject(400,'Invalid cancellation request');
  }
  if(path==='/api/checkout/hold'&&url.search)return reject(400,'Invalid checkout hold request');
  if(path==='/api/seller/dispatch-address'){
    const id=url.searchParams.get('fulfilmentId');
    if(url.searchParams.size!==1||id===null||!uuid.test(id))return reject(400,'Invalid dispatch request');
  }
  if(path==='/api/seller/stock-health'){try{if(method==='GET')stockHealthQuery(url.searchParams);else if(url.searchParams.size)throw Error();}catch{return reject(400,'Invalid stock health request');}}
  if((path==='/api/seller/inventory'||path==='/api/seller/stock-batch')&&url.search)return reject(400,'Invalid stock adjustment request');
  if(path==='/api/seller/directory-claim'&&url.search)return reject(400,'Invalid directory claim request');
  if(path==='/api/services/directory-correction'&&url.search)return reject(400,'Invalid directory correction request');
  if(path==='/api/services/directory-interest'&&url.search)return reject(400,'Invalid directory interest request');
  if(path==='/api/seller/provider-activation'){
    const p=url.searchParams,view=p.get('view'),id=p.get('request');
    if(p.size!==0&&(method!=='GET'||!(p.size===1&&view==='queue'||p.size===2&&view==='case'&&id!==null&&uuid.test(id))))return reject(400,'Invalid provider activation request');
  }
  if(!parseBearerAccessToken(request.headers.get('authorization')))return reject(401,'Test bearer session required');
}
