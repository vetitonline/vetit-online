import {allowTestInventoryActions,normalizeInventoryReview,normalizeInventoryReceipt,stockCountInput} from './inventory-actions.js';
import {stockHealthEnabled} from './stock-health.js';
import {resolveMobileApiBase} from '../supabase/test-endpoints.js';
import {readJsonBody} from '../api/json-body.js';
import {isSameOriginMutation} from '../api/request-security.js';

const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const rowKeys=['stockId','businessId','productVariantId','stockLocation','expectedActorId','expectedOnHand','expectedReserved','expectedUpdatedAt','quantityOnHand','confirmed'];
export const bulkStockEnabled=(origin,health,inventory,batch)=>stockHealthEnabled(origin,health)&&allowTestInventoryActions(origin,inventory)&&batch==='true';
export function normalizeBulkStock(value){
 if(!exact(value,['expectedActorId','confirmed','rows'])||value.confirmed!==true||!Array.isArray(value.rows)||value.rows.length<1||value.rows.length>25)throw Error('Invalid stock review');
 const rows=value.rows.map(row=>{if(!exact(row,rowKeys))throw Error('Invalid stock row');return normalizeInventoryReview(row);});
 const actor=rows[0].expectedActorId;
 if(value.expectedActorId!==actor||rows.some(r=>r.expectedActorId!==actor)||new Set(rows.map(r=>r.stockId)).size!==rows.length)throw Error('Invalid batch scope');
 return {expectedActorId:actor,confirmed:true,rows};
}
export function prepareBulkStock(rows,values,actor){
 if(!Array.isArray(rows)||rows.length>25||!values||typeof values!=='object'||Array.isArray(values)||new Set(rows.map(r=>r.id)).size!==rows.length||Object.keys(values).some(k=>!rows.some(r=>r.id===k)))throw Error('Invalid stock selection');
 const commands=[];
 for(const r of rows){
  if(!Object.hasOwn(values,r.id)||values[r.id]==='')continue;
  const quantity=stockCountInput(values[r.id]);if(quantity===null)throw Error('Enter a valid quantity');
  if(quantity===r.onHand)continue;
  commands.push({stockId:r.id,businessId:r.businessId,productVariantId:r.variantId,stockLocation:r.location,expectedActorId:actor,expectedOnHand:r.onHand,expectedReserved:r.reserved,expectedUpdatedAt:r.updatedAt,quantityOnHand:quantity,confirmed:true});
 }
 return normalizeBulkStock({expectedActorId:actor,confirmed:true,rows:commands});
}
export function normalizeBulkReceipt(value,command){
 if(value?.state!=='updated'||value.actorId!==command.expectedActorId||!Array.isArray(value.receipts)||value.receipts.length!==command.rows.length)throw Error('Batch not confirmed');
 const seen=new Set();
 const receipts=value.receipts.map(r=>{const row=command.rows.find(c=>c.stockId===r?.stockId);if(!row||seen.has(row.stockId))throw Error('Batch not confirmed');seen.add(row.stockId);return normalizeInventoryReceipt(r,row);});
 return {state:'updated',actorId:command.expectedActorId,receipts};
}
export async function bulkStockResponse(request,auth,enabled,invoke){
 const reply=(status,data=null)=>Response.json({apiVersion:1,data},{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
 if(!enabled)return reply(404);
 if(request.method!=='POST')return reply(405);
 if(new URL(request.url).search)return reply(400);
 if(!isSameOriginMutation(request))return reply(403);
 if(request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='application/json')return reply(415);
 if(auth.state!=='authenticated')return reply(auth.state==='unavailable'?503:401);
 const actor=auth.user.id;
 if(request.headers.get('x-vetit-expected-user')!==actor)return reply(401);
 const body=await readJsonBody(request,24*1024);if(!body.ok)return reply(body.status);
 let command;try{command=normalizeBulkStock(body.value);}catch{return reply(400);}
 if(command.expectedActorId!==actor)return reply(401);
 try{
  const {data,error}=await invoke({p_commands:command.rows});
  if(error)return reply(['42501','P0002'].includes(error.code)?403:['40001','40P01','23514'].includes(error.code)?409:['22023','22007','22008'].includes(error.code)?400:503);
  return reply(200,normalizeBulkReceipt(data,command));
 }catch{return reply(503);}
}
export async function requestBulkStock(input,{baseUrl,accessToken,signal,fetchImpl=fetch}){
 const command=normalizeBulkStock(input),base=resolveMobileApiBase(baseUrl,baseUrl);
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))throw Error('Invalid session');
 if(signal?.aborted)throw Error('Cancelled');
 const response=await fetchImpl(base+'/api/seller/stock-batch',{method:'POST',headers:{accept:'application/json','content-type':'application/json','x-vetit-expected-user':command.expectedActorId,...(accessToken?{authorization:'Bearer '+accessToken}:{})},credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',body:JSON.stringify(command),signal});
 if(!response.ok||response.redirected||signal?.aborted)throw Error('Batch not confirmed');
 const body=await response.json();if(body?.apiVersion!==1||signal?.aborted)throw Error('Batch not confirmed');
 return normalizeBulkReceipt(body.data,command);
}
export async function requestNativeBulkStock(input,{session,apiBaseUrl,testApiOrigin,signal,fetchImpl}){
 const command=normalizeBulkStock(input),actor=command.expectedActorId,baseUrl=resolveMobileApiBase(apiBaseUrl,testApiOrigin);
 if(session.snapshot()?.userId!==actor)throw Error('Session changed');
 const auth=await session.getSession();
 if(auth.userId!==actor||session.snapshot()?.userId!==actor||signal?.aborted)throw Error('Session changed');
 const result=await requestBulkStock(command,{baseUrl,accessToken:auth.accessToken,signal,fetchImpl});
 const latest=await session.getSession();
 if(latest.userId!==actor||session.snapshot()?.userId!==actor||signal?.aborted)throw Error('Session changed');
 return result;
}
const en={heading:'Bulk adjust stock',intro:'Enter new on-hand quantities for recorded rows on this page. Leave unchanged rows blank. Reserved stock cannot be reduced.',quantity:'New on-hand quantity',review:'Review stock changes',apply:'Apply all stock changes',cancel:'Cancel review',invalid:'Enter at least one changed quantity between reserved stock and 10,000,000.',confirmed:'All selected stock changes confirmed.',uncertain:'Stock changes could not be confirmed. Refresh before retrying.'};
const hi={heading:'एक साथ स्टॉक बदलें',intro:'इस पेज की दर्ज पंक्तियों में नई कुल मात्रा भरें। जिनको बदलना नहीं है उन्हें खाली छोड़ें। आरक्षित मात्रा सुरक्षित रहेगी।',quantity:'नई कुल मात्रा',review:'स्टॉक बदलाव की समीक्षा करें',apply:'सभी स्टॉक बदलाव लागू करें',cancel:'समीक्षा रद्द करें',invalid:'कम से कम एक नई मात्रा आरक्षित स्टॉक से 10,000,000 तक भरें।',confirmed:'सभी चुने हुए स्टॉक बदलावों की पुष्टि हुई।',uncertain:'स्टॉक बदलाव की पुष्टि नहीं हुई। फिर प्रयास से पहले रीफ़्रेश करें।'};
export const bulkStockCopy=language=>language==='hi'?hi:en;
