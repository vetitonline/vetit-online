import {isSellerUuid} from './validation.js';
import {projectSellerOnboardingStatus,SellerOnboardingError} from './onboarding.js';
export const providerTypes=['veterinary_clinic','veterinarian','groomer','daycare','boarding','trainer','walker','pet_sitter','transport','livestock_provider','other'];
export const providerTypeLabels={veterinary_clinic:'Veterinary clinic',veterinarian:'Veterinarian',groomer:'Grooming',daycare:'Daycare',boarding:'Boarding',trainer:'Training',walker:'Dog walking',pet_sitter:'Pet sitting',transport:'Animal transport',livestock_provider:'Livestock services',other:'Other service'};
const keys=['businessId','providerType','biography','addressLine1','locality','city','stateRegion','postalCode','latitude','longitude'];
const record=v=>v&&typeof v==='object'&&!Array.isArray(v);
const fail=(status=503,message='Provider setup could not be confirmed.')=>{throw new SellerOnboardingError(status,message);};
const text=(v,max,min=0,multiline=false)=>{
 if(typeof v!=='string')fail(422,'Enter valid provider details.');
 const s=v.trim();
 if(s.length<min||s.length>max||/[\u0000-\u001f\u007f]/.test(multiline?s.replaceAll('\n',''):s))fail(422,'Enter valid provider details.');
 return s;
};
const coordinate=(v,min,max)=>{
 if(v===null||v==='')return null;
 if(typeof v==='string'&&!/^-?\d{1,3}(?:\.\d{1,7})?$/.test(v.trim()))fail(422,'Enter valid latitude and longitude.');
 if(!['number','string'].includes(typeof v)||!Number.isFinite(Number(v))||Number(v)<min||Number(v)>max)fail(422,'Enter valid latitude and longitude.');
 return Number(v);
};
export function normalizeProviderSetup(value){
 if(!record(value)||Object.keys(value).some(k=>!keys.includes(k))||!isSellerUuid(value.businessId)||!providerTypes.includes(value.providerType))fail(400,'Select your business and provider type.');
 const city=text(value.city,100,2),stateRegion=text(value.stateRegion,100,2),postalCode=text(value.postalCode,6,6);
 if(!/^[1-9][0-9]{5}$/.test(postalCode))fail(422,'Enter a six-digit India PIN code.');
 const latitude=coordinate(value.latitude??null,-90,90),longitude=coordinate(value.longitude??null,-180,180);
 const bio=value.biography??'';if(typeof bio!=='string')fail(422,'Enter valid provider details.');
 if((latitude===null)!==(longitude===null))fail(422,'Enter both coordinates or leave both empty.');
 return{businessId:value.businessId.toLowerCase(),providerType:value.providerType,biography:text(bio.replace(/\r\n/g,'\n'),1200,0,true),
  addressLine1:text(value.addressLine1??'',180),locality:text(value.locality??'',100),city,stateRegion,postalCode,latitude,longitude};
}
const checkedText=(v,max)=>{if(typeof v!=='string'||v.length>max)fail();return v;};
const checkedCoordinate=(v,min,max)=>{if(v===null)return null;if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail();return v;};
export function projectProviderSetup(value){
 if(!record(value)||!['needs_business','review_required','can_create','existing'].includes(value.state))fail();
 if(['needs_business','review_required'].includes(value.state)){
  if(value.business!==null||value.profile!==null||!Array.isArray(value.locations)||value.locations.length)fail();
  return{state:value.state,business:null,profile:null,locations:[]};
 }
 const business=projectSellerOnboardingStatus({state:'existing',business:value.business}).business;
 if(!Array.isArray(value.locations)||value.locations.length>20)fail();
 if(value.state==='can_create'){
  if(!['pending','rejected'].includes(business.verificationStatus)||value.profile!==null||value.locations.length)fail();
  return{state:'can_create',business,profile:null,locations:[]};
 }
 const p=value.profile;
 if(!record(p)||!providerTypes.includes(p.providerType)||!['not_required','pending','verified','rejected'].includes(p.credentialStatus)||!['draft','published','suspended'].includes(p.publishedStatus))fail();
 const locations=value.locations.map(l=>{
  if(!record(l)||!isSellerUuid(l.id)||typeof l.isActive!=='boolean'||typeof l.isPublic!=='boolean')fail();
  const latitude=checkedCoordinate(l.latitude,-90,90),longitude=checkedCoordinate(l.longitude,-180,180);
  return{id:l.id.toLowerCase(),addressLine1: checkedText(l.addressLine1,180),locality:checkedText(l.locality,100),city:checkedText(l.city,100),stateRegion:checkedText(l.stateRegion,100),postalCode:checkedText(l.postalCode,20),latitude,longitude,isActive:l.isActive,isPublic:l.isPublic};
 });
 if(new Set(locations.map(l=>l.id)).size!==locations.length)fail();
 return{state:'existing',business,profile:{providerType:p.providerType,biography:checkedText(p.biography,1200),credentialStatus:p.credentialStatus,publishedStatus:p.publishedStatus},locations};
}
export function projectProviderSetupReceipt(value,details){
 const status=projectProviderSetup(value);
 if(status.state!=='existing'||!['created','reused'].includes(value.outcome)||!isSellerUuid(value.locationId)||status.locations.length!==1)fail();
 const loc=status.locations[0],p=status.profile;
 if(loc.id!==value.locationId.toLowerCase()||loc.isPublic||!loc.isActive||p.publishedStatus!=='draft'||p.credentialStatus!=='pending'||!['pending','rejected'].includes(status.business.verificationStatus))fail();
 if(details){
  const d=normalizeProviderSetup(details);
  if(status.business.id!==d.businessId||p.providerType!==d.providerType||p.biography!==d.biography||
     ['addressLine1','locality','city','stateRegion','postalCode','latitude','longitude'].some(k=>loc[k]!==d[k]))fail();
 }
 return{...status,locationId:loc.id,outcome:value.outcome};
}
