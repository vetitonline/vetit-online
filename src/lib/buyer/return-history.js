// Read-only private customer history. Never infer a refund from return progress.
import {allowTestReturnProgress,normalizeReturnReceipt,returnCopy,returnReceiptMessage} from './return-intake.js';
import {orderId} from './order-contract.js';
import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {parseBearerAccessToken} from '../supabase/auth-token.js';
export const returnHistoryEnabled=(origin,intake,decisions,progress,history)=>allowTestReturnProgress(origin,intake,decisions,progress)&&history==='true';
export const nativeReturnHistoryEnabled=(origin,flag,revision)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true'&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
const date=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,23)!==v.slice(0,23))throw Error('Invalid return history date');
 return v;
};
export function returnHistoryQuery(p){
 if(p.size===0)return {p_before_at:null,p_before_id:null};
 if(p.size!==2||p.getAll('beforeAt').length!==1||p.getAll('beforeId').length!==1)throw Error('Invalid return history cursor');
 return {p_before_at:date(p.get('beforeAt')),p_before_id:orderId(p.get('beforeId'))};
}
export function returnHistoryParams(cursor){
 const p=new URLSearchParams();
 if(cursor.p_before_at!==null||cursor.p_before_id!==null){p.set('beforeAt',cursor.p_before_at);p.set('beforeId',cursor.p_before_id);}
 returnHistoryQuery(p);return p;
}
export function returnHistoryNext(page){
 const r=page.rows.at(-1);
 return page.more&&r?{p_before_at:r.requestedAt,p_before_id:r.requestId}:null;
}
export function normalizeReturnHistory(v,actor,cursor){
 const accountId=orderId(actor);
 if(v?.state!=='available'||orderId(v.accountId)!==accountId||!Array.isArray(v.rows)||v.rows.length>20||typeof v.more!=='boolean'||v.more&&v.rows.length!==20)throw Error('Return history unavailable');
 const rows=v.rows.map(r=>{const row=normalizeReturnReceipt(r,r.orderId,r.orderItemId);date(row.requestedAt);return row;});
 const key=r=>r.requestedAt+'|'+r.requestId;
 let previous=cursor.p_before_at===null?null:cursor.p_before_at+'|'+cursor.p_before_id;
 const ids=new Set(),items=new Set();
 for(const r of rows){const k=key(r);if(previous!==null&&k>=previous||ids.has(r.requestId)||items.has(r.orderItemId))throw Error('Invalid return history order');previous=k;ids.add(r.requestId);items.add(r.orderItemId);}
 return {state:'available',accountId,rows,more:v.more};
}
export async function returnHistoryResponse(request,auth,enabled,invoke){
 const json=(status,data=null)=>Response.json({apiVersion:1,data},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
 if(!enabled)return json(404);
 if(auth.state!=='authenticated')return json(auth.state==='unavailable'?503:401);
 if(request.headers.get('x-vetit-expected-user')!==auth.user.id)return json(401);
 if(request.method!=='GET')return json(405);
 let cursor;try{cursor=returnHistoryQuery(new URL(request.url).searchParams);}catch{return json(400);}
 try{const {data,error}=await invoke(cursor);if(error)throw Error();return json(200,normalizeReturnHistory(data,auth.user.id,cursor));}catch{return json(503);}
}
export async function requestReturnHistory({baseUrl,testApiOrigin,expectedUserId,cursor={p_before_at:null,p_before_id:null},accessToken,signal,fetchImpl=fetch}){
 const base=resolveMobileApiBase(baseUrl,testApiOrigin);const actor=orderId(expectedUserId);
 if(!parseBearerAccessToken('Bearer '+accessToken))throw Error('Invalid session');
 const url=new URL('/api/buyer/return-history',base);url.search=returnHistoryParams(cursor).toString();
 const r=await fetchImpl(url.toString(),{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal,headers:{accept:'application/json','x-vetit-expected-user':actor,authorization:'Bearer '+accessToken}});
 if(!r.ok||r.redirected)throw Error('Return history unavailable');
 const v=await r.json();if(v.apiVersion!==1)throw Error();
 return normalizeReturnHistory(v.data,actor,cursor);
}
export const returnHistoryCopy=language=>language==='hi'?{title:'वापसी अनुरोध',intro:'आपके दर्ज वापसी अनुरोध। वापसी की प्रगति रिफंड की पुष्टि नहीं है।',empty:'कोई वापसी अनुरोध दर्ज नहीं है।',unavailable:'वापसी अनुरोध उपलब्ध नहीं हैं।',newest:'नवीनतम अनुरोध',older:'पुराने अनुरोध',order:'ऑर्डर देखें',quantity:'मात्रा',reason:'कारण',loading:'वापसी अनुरोध जाँच रहे हैं…',back:'वापसी अनुरोधों पर लौटें',orderReference:'ऑर्डर',requestReference:'अनुरोध'}:{title:'Return requests',intro:'Your recorded item return requests. Return progress is not confirmation of a refund.',empty:'No return requests recorded.',unavailable:'Return requests are unavailable.',newest:'Newest requests',older:'Older requests',order:'View order',quantity:'Quantity',reason:'Reason',loading:'Checking return requests…',back:'Back to return requests',orderReference:'Order',requestReference:'Request'};
export function returnHistoryRowCopy(row,language){return {reason:returnCopy(language).reasons[row.reason],status:returnReceiptMessage(row,language)};}
