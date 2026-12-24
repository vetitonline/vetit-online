import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {normalizeSelectionLines,selectionKey} from './selection-quote.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const fail=()=>{throw Error('Checkout hold not confirmed.');};
export const allowTestCheckoutHold=(url,flag)=>url===TEST_SUPABASE_ORIGIN&&flag==='true';
export class HoldClientError extends Error{constructor(status,disabled=false){super('Checkout hold not confirmed. Check its current status before retrying.');this.status=status;this.disabled=disabled;}}
export function normalizeHoldCommand(value){
 if(!value||!uuid(value.expectedActorId)||!['reserve','status','release'].includes(value.action))fail();
 const action=value.action,attemptId=value.attemptId==null?null:uuid(value.attemptId)?value.attemptId.toLowerCase():fail();
 if(action!=='status'&&!attemptId)fail();
 const basic={action,attemptId,expectedActorId:value.expectedActorId.toLowerCase()};
 if(action!=='reserve'){
  if(action==='release'&&value.confirmed!==true)fail();
  if(value.lines!=null&&(!Array.isArray(value.lines)||value.lines.length))fail();
  return {...basic,...(action==='release'?{confirmed:true}:{}),lines:[]};
 }
 if(value.confirmed!==true)fail();
 const selections=normalizeSelectionLines(value),byKey=new Map();
 for(const raw of value.lines){
  const id=raw.variantId;if(!uuid(id)||!positive(raw.expectedUnitAmountMinor))fail();
  const key=selectionKey(raw.listingId.toLowerCase(),id.toLowerCase());
  if(byKey.has(key)&&byKey.get(key)!==raw.expectedUnitAmountMinor)fail();
  byKey.set(key,raw.expectedUnitAmountMinor);
 }
 let subtotal=0;
 const lines=selections.map(line=>{
  const expectedUnitAmountMinor=byKey.get(selectionKey(line.listingId,line.variantId));
  if(!line.variantId||!positive(expectedUnitAmountMinor))fail();
  subtotal+=line.quantity*expectedUnitAmountMinor;if(!positive(subtotal))fail();
  return{...line,expectedUnitAmountMinor};
 });
 return{...basic,confirmed:true,lines};
}
export function prepareHoldReview(quote,actor,attemptId){
 if(quote?.state!=='quote_only'||quote.checkoutEnabled!==false||quote.marketCode!=='IN'||quote.currencyCode!=='INR'||
 !Array.isArray(quote.lines)||!quote.lines.length||quote.lines.some(l=>l.stockAvailability!=='available'))fail();
 const c=normalizeHoldCommand({action:'reserve',expectedActorId:actor,attemptId,confirmed:true,lines:quote.lines.map(l=>({
  listingId:l.listingId,variantId:l.variantId,quantity:l.quantity,expectedUnitAmountMinor:l.unitAmountMinor}))});
 if(c.lines.reduce((sum,l)=>sum+l.quantity*l.expectedUnitAmountMinor,0)!==quote.subtotalMinor)fail();
 return c;
}
export function normalizeHoldReceipt(value,command){
 if(value?.state==='none'){
  if(command.action!=='status')fail();
  return{state:'none'};
 }
 if(!['held','released','expired','closed'].includes(value?.state)||!uuid(value.attemptId)||
  command.attemptId!==null&&value.attemptId!==command.attemptId||
  typeof value.expiresAt!=='string'||!Number.isFinite(Date.parse(value.expiresAt))||
  !Array.isArray(value.lines)||value.lines.length<1||value.lines.length>50)fail();
 let subtotal=0;const keys=new Set();
 const lines=value.lines.map(l=>{
  if(!uuid(l?.listingId)||!uuid(l.variantId)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>99||!positive(l.unitAmountMinor))fail();
  const key=selectionKey(l.listingId,l.variantId);if(keys.has(key))fail();keys.add(key);
  subtotal+=l.quantity*l.unitAmountMinor;if(!positive(subtotal))fail();
  return{listingId:l.listingId,variantId:l.variantId,quantity:l.quantity,unitAmountMinor:l.unitAmountMinor};
 });
 if(subtotal!==value.subtotalMinor)fail();
 if(command.action==='reserve'){
  if(value.state!=='held'||lines.length!==command.lines.length)fail();
  for(const l of command.lines)if(!lines.some(r=>r.listingId===l.listingId&&r.variantId===l.variantId&&r.quantity===l.quantity&&r.unitAmountMinor===l.expectedUnitAmountMinor))fail();
 }
 if(command.action==='release'&&value.state!=='released')fail();
 return{state:value.state,attemptId:value.attemptId,expiresAt:value.expiresAt,lines,subtotalMinor:subtotal};
}
export async function executeHoldCommand({input,actorId,enabled,invoke}){
 if(!enabled)return{status:503,body:{state:'unavailable'}};
 let c;try{c=normalizeHoldCommand(input);}catch{return{status:400,body:{state:'invalid_request'}};}
 if(c.expectedActorId!==actorId)return{status:401,body:{state:'unauthorized'}};
 try{
  const{data,error}=await invoke({p_action:c.action,p_attempt:c.attemptId,p_lines:c.lines.map(l=>({listing_id:l.listingId,variant_id:l.variantId,quantity:l.quantity,expected_unit_minor:l.expectedUnitAmountMinor}))});
  if(error)return{status:error.code==='42501'?403:['40001','23505','22023','P0001'].includes(error.code)?409:503,body:{state:'not_confirmed'}};
  return{status:200,body:{apiVersion:1,ownerId:actorId,hold:normalizeHoldReceipt(data,c)}};
 }catch{return{status:503,body:{state:'not_confirmed'}};}
}
export async function requestCheckoutHold(input,{baseUrl,accessToken,signal,fetchImpl=fetch}){
 const c=normalizeHoldCommand(input),origin=new URL(baseUrl);
 if(!['https:','http:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||/(^|\.)vetit\.online$/i.test(origin.hostname.replace(/\.+$/,'')))fail();
 if(accessToken!==undefined&&(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/\s/.test(accessToken)))fail();
 const r=await fetchImpl(new URL('/api/checkout/hold',origin).href,{method:'POST',credentials:accessToken?'omit':'same-origin',redirect:'error',cache:'no-store',headers:{'content-type':'application/json',accept:'application/json','x-vetit-expected-user':c.expectedActorId,...(accessToken?{authorization:'Bearer '+accessToken}:{})},body:JSON.stringify(c),signal});
 if(!r.ok||r.redirected){let disabled=false;if(r.status===503&&!r.redirected){try{disabled=(await r.json())?.state==='disabled';}catch{}}throw new HoldClientError(r.status,disabled);}
 try{const body=await r.json();if(body?.apiVersion!==1||body.ownerId!==c.expectedActorId)fail();return normalizeHoldReceipt(body.hold,c);}
 catch{throw new HoldClientError(503);}
}
