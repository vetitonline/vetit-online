const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const types=new Set(['veterinary_clinic','veterinarian','groomer','daycare','boarding','trainer','walker','pet_sitter','transport','livestock_provider','other']);
export const PROVIDER_LIST_LIMIT=50;
export const PROVIDER_DETAIL_LIMIT=500;
export class ProviderProfileError extends Error{constructor(status=503){super('Provider profile is unavailable.');this.status=status;}}
const fail=(status=503)=>{throw new ProviderProfileError(status);};
export const providerId=value=>typeof value==='string'&&uuid.test(value)?value.toLowerCase():fail(400);
const text=(v,max,nullable=false)=>{
 if(nullable&&v===null)return null;
 if(typeof v!=='string'||v.length>max||(!nullable&&!v.trim())||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v))fail();
 return v;
};
const phone=v=>typeof v==='string'&&/^\+?[0-9][0-9 ()-]{4,30}$/.test(v)?v:null;
const email=v=>typeof v==='string'&&v.length<=254&&/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(v)?v:null;
const list=(v,max)=>Array.isArray(v)&&v.length<=max?v:fail();
const time=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/.test(v)?v:fail();
const seconds=v=>v.split(':').reduce((sum,part)=>sum*60+Number(part),0)*(v.length===5?60:1);
function zone(v){if(typeof v!=='string'||v.length>100)fail();try{new Intl.DateTimeFormat('en',{timeZone:v});return v;}catch{fail();}}
/** Re-project the response on both server and client. No private identifiers,
 * coordinates, verification documents, or unapproved upstream fields escape. */
export function normalizeProviderProfile(value,expectedId){
 const id=providerId(expectedId);
 if(value?.state==='not_found')return {state:'not_found'};
 if(value?.state!=='available'||providerId(value.business?.id)!==id||typeof value.truncated!=='boolean'||!types.has(value.profile?.provider_type))fail();
 const listings=list(value.listings,PROVIDER_LIST_LIMIT).map(row=>{
  if(!row||typeof row.appointmentRequired!=='boolean'||row.currencyCode!=='INR'||!(row.duration===null||Number.isInteger(row.duration)&&row.duration>=5&&row.duration<=1440)||!(row.amountMinor===null||Number.isSafeInteger(row.amountMinor)&&row.amountMinor>=0))fail();
  return {id:providerId(row.id),title:text(row.title,256),category:text(row.category,256),duration:row.duration,amountMinor:row.amountMinor,currencyCode:row.currencyCode,appointmentRequired:row.appointmentRequired};
 });
 const ids=new Set(listings.map(r=>r.id));if(ids.size!==listings.length)fail();
 const locations=list(value.locations,PROVIDER_LIST_LIMIT).map(row=>({address_line1:text(row.address_line1,512,true),locality:text(row.locality,256,true),city:text(row.city,256,true)}));
 const availability=list(value.availability,PROVIDER_DETAIL_LIMIT).map(row=>{
  const service_listing_id=providerId(row.service_listing_id),start=time(row.start_local_time),end=time(row.end_local_time);
  if(!ids.has(service_listing_id)||!Number.isInteger(row.weekday)||row.weekday<0||row.weekday>6||seconds(start)>=seconds(end))fail();
  return {service_listing_id,weekday:row.weekday,start_local_time:start,end_local_time:end,timezone:zone(row.timezone)};
 });
 return {state:'available',business:{id,display_name:text(value.business.display_name,256)},profile:{provider_type:value.profile.provider_type,biography:text(value.profile.biography,10000,true),contact_email:email(value.profile.contact_email),contact_phone:phone(value.profile.contact_phone)},listings,locations,availability,truncated:value.truncated};
}
export async function requestProviderProfile({baseUrl, businessId, signal,fetchImpl=fetch}={}){
 const id=providerId(businessId);let url;
 try{url=new URL(baseUrl);if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)fail(400);}catch{fail(400);}
 url=new URL('/api/services/provider',url);url.searchParams.set('businessId',id);
 let response;try{response=await fetchImpl(url.toString(),{method:'GET',headers:{accept:'application/json'},credentials:'omit',redirect:'error',cache:'no-store',signal});}catch{fail();}
 if(response.redirected||![200,404].includes(response.status))fail(response.status);
 let body;try{body=await response.json();}catch{fail();}
 if(body?.apiVersion!==1||response.status===404&&body.state!=='not_found'||response.status===200&&body.state!=='available')fail();
 return normalizeProviderProfile(body,id);
}
