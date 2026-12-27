import {TEST_SUPABASE_ORIGIN,resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {inventoryRevision} from './inventory-actions.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const id=v=>{if(!uuid(v))throw Error('Invalid identifier');return v.toLowerCase();};
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
const threshold=v=>v===null||count(v);
const label=v=>typeof v==='string'&&v.length<=2000;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
export const stockHealthEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const nativeStockHealthEnabled=(origin,flag,revision)=>stockHealthEnabled(origin,flag)&&typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
// Search is an exact, case-sensitive seller SKU, never a pattern or arbitrary
// business scope. Blank input means no filter; all query bounds remain in force.
export function stockSkuFilter(value){
 if(value==='')return null;
 if(typeof value!=='string'||value.trim()!==value||[...value].length<1||[...value].length>128||/[\u0000-\u001f\u007f-\u009f]/u.test(value))throw Error('Invalid SKU filter');
 return value;
}
export function stockHealthQuery(params){
 if(!params.size)return {view:'attention',after:null};
 const view=params.get('view'),after=params.get('after'),raw=params.get('sku');
 if(!['all','attention'].includes(view)||params.size!==(1+(after===null?0:1)+(raw===null?0:1))||params.getAll('view').length!==1||params.getAll('after').length>1||params.getAll('sku').length>1)throw Error('Invalid stock view');
 const sku=raw===null?null:stockSkuFilter(raw);
 return {view,after:after===null?null:id(after),...(sku===null?{}:{sku})};
}
export function stockHealthQueryString(q){
 if(!q||!['all','attention'].includes(q.view)||!(q.after===null||uuid(q.after)))throw Error('Invalid stock query');
 const sku=q.sku===undefined?null:stockSkuFilter(q.sku),p=new URLSearchParams({view:q.view});
 if(q.sku!==undefined&&sku===null)throw Error('Invalid SKU filter');
 if(q.after)p.set('after',id(q.after));if(sku!==null)p.set('sku',sku);
 return p.toString();
}
export function stockStatus(onHand,reserved,t){return onHand===reserved?'out':t===null?'unconfigured':onHand-reserved<=t?'low':'adequate';}
export function normalizeStockHealthPage(value,q,actor){
 if(!value||!['available','restricted'].includes(value.state)||value.actorId!==actor||value.view!==q.view||(q.sku!==undefined?value.skuFilter!==q.sku:value.skuFilter!==undefined)||!Array.isArray(value.rows)||value.rows.length>25||!(value.nextAfter===null||uuid(value.nextAfter))||value.state==='restricted'&&(value.rows.length||value.nextAfter!==null))throw Error('Invalid stock page');
 let last=q.after;const rows=value.rows.map(r=>{
  if(!uuid(r?.id)||!uuid(r.businessId)||!uuid(r.variantId)||last!==null&&r.id<=last||!label(r.title)||!label(r.sku)||q.sku!==undefined&&r.sku!==q.sku||!label(r.businessName)||!(r.location===null||label(r.location))||!count(r.onHand)||!count(r.reserved)||r.reserved>r.onHand||r.unreserved!==r.onHand-r.reserved||!threshold(r.threshold)||!inventoryRevision(r.updatedAt)||r.status!==stockStatus(r.onHand,r.reserved,r.threshold)||q.view==='attention'&&!['out','low'].includes(r.status))throw Error('Invalid stock row');
  last=r.id;return {id:r.id,businessId:r.businessId,variantId:r.variantId,title:r.title,sku:r.sku,businessName:r.businessName,location:r.location,onHand:r.onHand,reserved:r.reserved,unreserved:r.unreserved,threshold:r.threshold,status:r.status,updatedAt:r.updatedAt};
 });
 if(value.nextAfter!==null&&(rows.length!==25||value.nextAfter!==last))throw Error('Invalid stock cursor');
 return {state:value.state,actorId:actor,view:q.view,rows,nextAfter:value.nextAfter,...(q.sku!==undefined?{skuFilter:q.sku}:{}),...(value.state==='available'&&value.batchEnabled===true?{batchEnabled:true}:{})};
}
export function stockThresholdInput(v){
 if(v==='')return null;
 if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,7})$/.test(v)||Number(v)>10000000)return undefined;
 return Number(v);
}
export function stockThresholdCommand(v){
 if(!exact(v,['stockId','expectedThreshold','expectedUpdatedAt','threshold','confirmed'])||!threshold(v.expectedThreshold)||!threshold(v.threshold)||v.threshold>10000000||v.threshold===v.expectedThreshold||!inventoryRevision(v.expectedUpdatedAt)||v.confirmed!==true)throw Error('Invalid threshold review');
 return {stockId:id(v.stockId),expectedThreshold:v.expectedThreshold,expectedUpdatedAt:v.expectedUpdatedAt,threshold:v.threshold,confirmed:true};
}
export const stockThresholdArgs=c=>({p_stock_id:c.stockId,p_expected_threshold:c.expectedThreshold,p_expected_updated_at:c.expectedUpdatedAt,p_threshold:c.threshold});
const micros=t=>(/\.(\d{1,6})(?:Z|[+-]\d{2}:\d{2})$/i.exec(t)?.[1]??'').padEnd(6,'0').slice(3);
export function normalizeStockThresholdReceipt(v,c,actor){
 if(v?.state!=='saved'||v.actorId!==actor||v.stockId!==c.stockId||v.threshold!==c.threshold||!inventoryRevision(v.updatedAt)||!(Date.parse(v.updatedAt)>Date.parse(c.expectedUpdatedAt)||Date.parse(v.updatedAt)===Date.parse(c.expectedUpdatedAt)&&micros(v.updatedAt)>micros(c.expectedUpdatedAt)))throw Error('Threshold not confirmed');
 return {state:'saved',actorId:actor,stockId:c.stockId,threshold:c.threshold,updatedAt:v.updatedAt};
}
export function stockThresholdForm(body,actor){
 const p=new URLSearchParams(body),keys=['expectedActor','stockId','expectedThreshold','expectedUpdatedAt','threshold','confirmed'];
 if(p.size!==keys.length||!keys.every(k=>p.getAll(k).length===1)||p.get('expectedActor')!==actor||p.get('confirmed')!=='yes')throw Error();
 const raw=p.get('expectedThreshold');if(raw!==''&&(!/^(0|[1-9][0-9]{0,9})$/.test(raw)||!count(Number(raw))))throw Error();
 return stockThresholdCommand({stockId:p.get('stockId'),expectedThreshold:raw===''?null:Number(raw),expectedUpdatedAt:p.get('expectedUpdatedAt'),threshold:stockThresholdInput(p.get('threshold')),confirmed:true});
}
export const stockHealthErrorStatus=error=>['42501','P0002'].includes(error?.code)?403:['40001','40P01'].includes(error?.code)?409:error?.code==='22023'?400:503;
export async function stockHealthResponse(request,auth,enabled,invoke,batchEnabled=false){
 const reply=(status,data=null)=>Response.json({apiVersion:1,data},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
 if(!enabled)return reply(404);if(auth.state!=='authenticated')return reply(auth.state==='unavailable'?503:401);
 const actor=auth.user.id;if(request.headers.get('x-vetit-expected-user')!==actor)return reply(401);
 const p=new URL(request.url).searchParams;let q,c;
 try{if(request.method==='GET')q=stockHealthQuery(p);else if(request.method==='POST'){
  if(p.size)return reply(400);if(!isSameOriginMutation(request))return reply(403);if(request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')return reply(415);
  const b=await readJsonBody(request,2048);if(!b.ok)return reply(b.status);c=stockThresholdCommand(b.value);
 }else return reply(405);}catch{return reply(400);}
 try{const {data,error}=await invoke(c?{kind:'write',command:c}:{kind:'read',query:q});if(error)return reply(stockHealthErrorStatus(error));return reply(200,c?normalizeStockThresholdReceipt(data,c,actor):normalizeStockHealthPage({...data,batchEnabled:batchEnabled===true},q,actor));}catch{return reply(503);}
}
export function createStockHealthClient({session,apiBaseUrl,testApiOrigin,fetchImpl=fetch}){
 const base=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 async function call(q,c,signal){
  const actor=session.snapshot()?.userId;if(!actor)throw Error();
  const auth=await session.getSession();if(auth.userId!==actor||session.snapshot()?.userId!==actor||signal?.aborted)throw Error();
  const response=await fetchImpl(base+'/api/seller/stock-health'+(q?'?'+stockHealthQueryString(q):''),{method:c?'POST':'GET',headers:{Authorization:'Bearer '+auth.accessToken,'x-vetit-expected-user':actor,...(c?{'Content-Type':'application/json'}:{})},...(c?{body:JSON.stringify(c)}:{}),credentials:'omit',cache:'no-store',redirect:'error',signal});
  if(!response.ok||response.redirected)throw Error();const body=await response.json(),latest=await session.getSession();
  if(body?.apiVersion!==1||latest.userId!==actor||session.snapshot()?.userId!==actor||signal?.aborted)throw Error();
  return c?normalizeStockThresholdReceipt(body.data,c,actor):normalizeStockHealthPage(body.data,q,actor);
 }
 return {read:(q,signal)=>call(q,null,signal),write:(c,signal)=>call(null,stockThresholdCommand(c),signal)};
}
const en={heading:'Stock health',skuSearch:'Exact SKU',search:'Find SKU',clearSearch:'Clear SKU filter',invalidSku:'Enter a valid SKU (up to 128 characters, no outer spaces).',intro:'Stock shown is unreserved inventory per recorded active product option and location. Out of stock is always flagged. Set a threshold to flag low stock; leave blank to remove the low-stock threshold. These are dashboard indicators, not external alerts.',attention:'Needs attention',all:'All recorded stock',out:'Out of stock',low:'Low stock',unconfigured:'No threshold set',adequate:'Above threshold',onHand:'On hand',reserved:'Reserved',unreserved:'Unreserved',threshold:'Low-stock threshold',defaultLocation:'Default location',edit:'Edit threshold',save:'Save threshold',cancel:'Cancel',next:'Next page',refresh:'Refresh',restricted:'An active stock management role is required.',empty:'No matching recorded stock on this page.',loading:'Checking stock…',error:'Stock or threshold could not be confirmed. Refresh before retrying.',saved:'Threshold saved.',invalid:'Enter 0 to 10,000,000, or leave blank.'};
const hi={heading:'स्टॉक की स्थिति',skuSearch:'सटीक SKU',search:'SKU खोजें',clearSearch:'SKU फ़िल्टर हटाएँ',invalidSku:'मान्य SKU दर्ज करें (128 अक्षरों तक, किनारों पर रिक्त स्थान नहीं)।',intro:'प्रत्येक दर्ज सक्रिय उत्पाद विकल्प और स्थान के लिए बिना आरक्षित स्टॉक देखें। स्टॉक खत्म होने पर हमेशा संकेत मिलेगा। कम स्टॉक की सीमा सेट करें या हटाने के लिए खाली छोड़ें। ये डैशबोर्ड संकेत हैं, बाहरी अलर्ट नहीं।',attention:'ध्यान आवश्यक',all:'सभी दर्ज स्टॉक',out:'स्टॉक खत्म',low:'कम स्टॉक',unconfigured:'सीमा सेट नहीं है',adequate:'सीमा से अधिक',onHand:'कुल स्टॉक',reserved:'आरक्षित',unreserved:'बिना आरक्षित',threshold:'कम स्टॉक की सीमा',defaultLocation:'डिफ़ॉल्ट स्थान',edit:'सीमा बदलें',save:'सीमा सहेजें',cancel:'रद्द करें',next:'अगला पेज',refresh:'रीफ़्रेश करें',restricted:'स्टॉक प्रबंधन की सक्रिय अनुमति आवश्यक है।',empty:'इस पेज पर कोई मेल खाता दर्ज स्टॉक नहीं है।',loading:'स्टॉक जाँच रहे हैं…',error:'स्टॉक या सीमा की पुष्टि नहीं हुई। फिर प्रयास से पहले रीफ़्रेश करें।',saved:'सीमा सहेजी गई।',invalid:'0 से 10,000,000 तक दर्ज करें या खाली छोड़ें।'};
export const stockHealthCopy=language=>language==='hi'?hi:en;
