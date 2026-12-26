import {TEST_SUPABASE_ORIGIN} from '../supabase/test-endpoints.js';
import {isSameOriginFormMutation} from '../api/request-security.js';
import {inboxId as uuid,inboxTime as time} from '../notifications/private-inbox.js';
export const pricingDraftsEnabled=(origin,flag)=>origin===TEST_SUPABASE_ORIGIN&&flag==='true';
export const isPricingAdmin=auth=>auth?.state==='authenticated'&&[true,'true'].includes(auth.user.app_metadata?.vetit_admin);
export const initialPricingDraft=Object.freeze({launchDays:90,essentialsBps:null,accessoriesBps:null,nonclinicalServicesBps:null,subscriptionMinor:null,advertisingMinor:null});
const numeric=(v,min,max)=>{if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('Invalid number');return v;};
const optional=(v,max)=>v===null?null:numeric(v,0,max);
const integerText=(v,min,max)=>{if(typeof v!=='string'||!/^(?:0|[1-9]\d{0,9})$/.test(v))throw Error('Invalid integer');return numeric(Number(v),min,max);};
// Percentage to basis points, INR to paise, without binary floating rounding.
// Blank means undecided, not zero; only canonical decimal text is accepted.
const decimal=(v,max)=>{
 if(v==='')return null;
 if(typeof v!=='string'||!/^(?:0|[1-9]\d{0,4})(?:\.\d{1,2})?$/.test(v))throw Error('Invalid decimal');
 const [whole,fraction='']=v.split('.');return numeric(Number(whole)*100+Number(fraction.padEnd(2,'0')),0,max);
};
export const draftDecimal=value=>value===null?'':(value/100).toFixed(2);
export function pricingDraftTerms(v){
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid draft');
 return{launchDays:numeric(v.launchDays,1,365),essentialsBps:optional(v.essentialsBps,2000),accessoriesBps:optional(v.accessoriesBps,2000),nonclinicalServicesBps:optional(v.nonclinicalServicesBps,2000),subscriptionMinor:optional(v.subscriptionMinor,1000000),advertisingMinor:optional(v.advertisingMinor,1000000)};
}
function item(v){
 if(v?.scope!=='draft_only'||v.market!=='IN'||v.currency!=='INR')throw Error('Invalid draft scope');
 return{scope:'draft_only',market:'IN',currency:'INR',requestId:uuid(v.requestId),revision:numeric(v.revision,1,2147483646),savedBy:uuid(v.savedBy),savedAt:time(v.savedAt),...pricingDraftTerms(v)};
}
export function pricingDraftCursor(p){
 if(!p.size)return null;
 if(p.size!==1||p.getAll('beforeRevision').length!==1)throw Error('Invalid cursor');
 return integerText(p.get('beforeRevision'),1,2147483646);
}
export function normalizePricingDrafts(v,before=null){
 if(v?.state!=='available'||v.scope!=='draft_only'||v.market!=='IN'||v.currency!=='INR'||!Array.isArray(v.rows)||v.rows.length>20||typeof v.more!=='boolean'||v.more&&v.rows.length!==20)throw Error('Invalid pricing page');
 const currentRevision=numeric(v.currentRevision,0,2147483646),rows=v.rows.map(item);
 if(new Set(rows.map(r=>r.requestId)).size!==rows.length||rows.some((r,i)=>r.revision>currentRevision||before!==null&&r.revision>=before||i>0&&r.revision>=rows[i-1].revision)||before===null&&(rows[0]?.revision??0)!==currentRevision)throw Error('Inconsistent draft page');
 return{currentRevision,rows,more:v.more};
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const formFields=['expectedActor','requestId','expectedRevision','launchDays','essentialsPercent','accessoriesPercent','nonclinicalServicesPercent','monthlySubscription','dailyAdvertising','confirmed'].sort().join(',');
export async function savePricingDraftForm(request,auth,enabled,readBody,write,readExact){
 const result=(status,state)=>({status,state});
 if(auth?.state==='unavailable'||!enabled)return result(503,'unavailable');
 if(auth?.state!=='authenticated')return result(401,'restricted');
 if(!isPricingAdmin(auth))return result(403,'restricted');
 if(request.method!=='POST'||new URL(request.url).searchParams.size)return result(400,'invalid');
 if(!isSameOriginFormMutation(request))return result(403,'restricted');
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/x-www-form-urlencoded')return result(415,'invalid');
 let raw;try{raw=await readBody(request,2048);}catch{return result(413,'invalid');}
 let command,expected;
 try{
  const p=new URLSearchParams(raw);
  if([...p.keys()].sort().join(',')!==formFields||p.get('confirmed')!=='yes')throw Error('Invalid form');
  if(p.get('expectedActor')!==auth.user.id)return result(401,'restricted');
  const requestId=uuid(p.get('requestId')),expectedRevision=integerText(p.get('expectedRevision'),0,2147483645),terms=pricingDraftTerms({
   launchDays:integerText(p.get('launchDays'),1,365),essentialsBps:decimal(p.get('essentialsPercent'),2000),accessoriesBps:decimal(p.get('accessoriesPercent'),2000),nonclinicalServicesBps:decimal(p.get('nonclinicalServicesPercent'),2000),subscriptionMinor:decimal(p.get('monthlySubscription'),1000000),advertisingMinor:decimal(p.get('dailyAdvertising'),1000000)
  });
  command={p_request_id:requestId,p_expected_revision:expectedRevision,p_launch_days:terms.launchDays,p_essentials_bps:terms.essentialsBps,p_accessories_bps:terms.accessoriesBps,p_nonclinical_services_bps:terms.nonclinicalServicesBps,p_subscription_minor:terms.subscriptionMinor,p_advertising_minor:terms.advertisingMinor};
  expected={requestId,revision:expectedRevision+1,savedBy:uuid(auth.user.id),...terms};
 }catch{return result(400,'invalid');}
 try{
  const {data,error}=await write(command);if(error)throw Error();
  if(data?.state==='conflict')return result(409,'conflict');
  if(data?.state==='restricted')return result(403,'restricted');
  if(data?.state==='invalid_request')return result(400,'invalid');
  if(data?.state!=='saved')throw Error();
  const saved=item(data.item);
  if(!same({requestId:saved.requestId,revision:saved.revision,savedBy:saved.savedBy,...pricingDraftTerms(saved)},expected))throw Error('Receipt mismatch');
  const confirm=await readExact(command.p_request_id);
  if(confirm.error||confirm.data?.state!=='available'||!same(item(confirm.data.item),saved))throw Error('Unconfirmed save');
  return result(303,'saved');
 }catch{return result(503,'uncertain');}
}
