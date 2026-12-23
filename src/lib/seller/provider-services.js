import {isSellerUuid} from './validation.js';
import {SellerOnboardingError,projectSellerOnboardingStatus} from './onboarding.js';
export const deliveryModes=['at_provider','mobile','remote','farm_visit'];
export const deliveryLabels={at_provider:'At provider location',mobile:'Mobile service',remote:'Remote consultation',farm_visit:'Farm visit'};
const fail=(status=503,message='Service draft could not be confirmed.')=>{throw new SellerOnboardingError(status,message);};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=v=>isSellerUuid(v)?v.toLowerCase():fail(422,'Select a valid business, service category, animal and location.');
function text(v,min,max,multiline=false){if(typeof v!=='string')fail(422,'Enter valid service details.');const s=v.replace(/\r\n/g,'\n').trim();if(s.length<min||s.length>max||/[\u0000-\u001f\u007f]/.test(multiline?s.replaceAll('\n',''):s))fail(422,'Enter valid service details.');return s;}
function integer(v,min,max){if(typeof v==='string'){if(!/^\d+$/.test(v))fail(422,'Enter a valid whole number.');v=Number(v);}if(!Number.isSafeInteger(v)||v<min||v>max)fail(422,'Enter a value within the allowed range.');return v;}
const fields=['businessId','title','description','categoryId','speciesIds','amountMinor','durationMinutes','locationId','deliveryMode'];
export function normalizeServiceDraft(v){
 if(!object(v)||Object.keys(v).some(k=>!fields.includes(k)))fail(400,'Invalid service details.');
 if(!Array.isArray(v.speciesIds)||v.speciesIds.length<1||v.speciesIds.length>8)fail(422,'Select between one and eight animals.');
 const speciesIds=v.speciesIds.map(id).sort();if(new Set(speciesIds).size!==speciesIds.length)fail(422,'Select each animal once.');
 if(!deliveryModes.includes(v.deliveryMode))fail(422,'Select a delivery mode.');
 return{businessId:id(v.businessId),title:text(v.title,3,160),description:text(v.description??'',0,5000,true),categoryId:id(v.categoryId),speciesIds,amountMinor:integer(v.amountMinor,1,99999999),durationMinutes:integer(v.durationMinutes,5,1440),locationId:id(v.locationId),deliveryMode:v.deliveryMode};
}
export function rupeesToMinor(value){
 if(typeof value!=='string'||!/^\d{1,6}(?:\.\d{1,2})?$/.test(value.trim()))fail(422,'Enter a valid INR price with up to two decimal places.');
 const [whole,decimal='']=value.trim().split('.');return integer(Number(whole)*100+Number(decimal.padEnd(2,'0')),1,99999999);
}
const option=v=>{if(!object(v))fail();return{id:id(v.id),label:text(v.label,1,180)};};
function collection(v,max,project){if(!Array.isArray(v)||v.length>max)fail();const result=v.map(project);if(new Set(result.map(x=>x.id)).size!==result.length)fail();return result;}
export function projectProviderServices(v){
 if(!object(v)||!['setup_required','review_required','ready'].includes(v.state))fail();
 if(v.state!=='ready'){if(v.business!==null||['locations','categories','animals','services'].some(k=>!Array.isArray(v[k])||v[k].length))fail();return{state:v.state,business:null,locations:[],categories:[],animals:[],services:[]};}
 const business=projectSellerOnboardingStatus({state:'existing',business:v.business}).business;
 const locations=collection(v.locations,20,option),animals=collection(v.animals,200,option),categories=collection(v.categories,500,row=>{
  const o=option(row);if(!Array.isArray(row.speciesIds)||row.speciesIds.length>400||row.speciesIds.some(x=>!isSellerUuid(x))||new Set(row.speciesIds).size!==row.speciesIds.length)fail();return{...o,speciesIds:row.speciesIds.map(id)};
 });
 const services=collection(v.services,100,row=>{
  if(!object(row)||!['draft','submitted','published','rejected'].includes(row.status))fail();
  return{id:id(row.id),title:text(row.title,1,160),status:row.status};
 });
 if(!locations.length)fail();
 return{state:'ready',business,locations,animals,categories,services};
}
export function validateServiceSelection(value,workspace){
 const d=normalizeServiceDraft(value),w=projectProviderServices(workspace);
 if(w.state!=='ready'||w.business.id!==d.businessId||!w.locations.some(x=>x.id===d.locationId))fail(403,'Provider access or location changed. Refresh.');
 const category=w.categories.find(x=>x.id===d.categoryId);
 if(!category||d.speciesIds.some(x=>!w.animals.some(a=>a.id===x)||category.speciesIds.length&&!category.speciesIds.includes(x)))fail(422,'Select animals allowed for this service category.');
 return d;
}
export function projectServiceDraftReceipt(v,details){
 if(!object(v)||v.apiVersion!==1||!['created','reused'].includes(v.outcome)||v.status!=='draft'||v.appointmentRequired!==true||!isSellerUuid(v.listingId))fail();
 const d=normalizeServiceDraft(Object.fromEntries(fields.map(k=>[k,v[k]])));
 if(details&&JSON.stringify(d)!==JSON.stringify(normalizeServiceDraft(details)))fail();
 return{apiVersion:1,...d,listingId:id(v.listingId),status:'draft',appointmentRequired:true,outcome:v.outcome};
}
