import {isSellerUuid,sellerBusinessInput,sellerPublicContactInput} from './validation.js';

export const sellerBusinessTypes=['individual','company','farm','other'];
const limits={display_name:120,legal_name:180,business_type:32,public_email:254,public_phone:32,website_url:2048};
const types=new Set(sellerBusinessTypes);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
export class SellerOnboardingError extends Error {
 constructor(status=503,message='Seller profile could not be confirmed.'){super(message);this.name='SellerOnboardingError';this.status=status;}
}
const fail=(status,message)=>{throw new SellerOnboardingError(status,message);};
export function normalizeSellerOnboardingDetails(value){
 if(!record(value)||Object.keys(value).some(key=>!own(limits,key))||
    !own(value,'display_name')||!own(value,'business_type'))fail(400,'Enter the business name and type.');
 const fields={};
 for(const [key,max] of Object.entries(limits)){
  const v=own(value,key)?value[key]:'';
  if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/.test(v))fail(422,'Enter valid business details.');
  fields[key]=v;
 }
 let normalized;
 try{normalized=sellerBusinessInput({get:key=>fields[key]??null,has:key=>own(fields,key)});}
 catch(error){fail(422,error instanceof Error?error.message:'Enter valid business details.');}
 return {display_name:normalized.displayName,legal_name:normalized.legalName??'',business_type:normalized.businessType,public_email:normalized.publicEmail??'',public_phone:normalized.publicPhone??'',website_url:normalized.websiteUrl??''};
}
// Contact presence is a prerequisite, not proof of ownership or delivery.
export function sellerVerificationContactPresent(value){
 return [value?.public_email,value?.public_phone].some(field=>typeof field==='string'&&field.trim().length>0);
}
/** Strict missing-contact correction; no names, roles, arbitrary target fields or verification changes. */
export function normalizeSellerContactCorrection(value){
 if(!record(value)||Object.keys(value).length!==3||!['businessId','public_email','public_phone'].every(key=>own(value,key))||!isSellerUuid(value.businessId))fail(400,'Invalid business contact request.');
 for(const key of ['public_email','public_phone']){
  if(typeof value[key]!=='string'||value[key].length>limits[key]||/[\u0000-\u001f\u007f]/.test(value[key]))fail(422,'Enter valid public business contact details.');
 }
 let contact;
 try{contact=sellerPublicContactInput({get:key=>value[key]??null});}catch(error){fail(422,error instanceof Error?error.message:'Enter valid public business contact details.');}
 if(!contact.publicEmail&&!contact.publicPhone)fail(422,'Add a public business email or phone.');
 return {businessId:value.businessId.toLowerCase(),public_email:contact.publicEmail??'',public_phone:contact.publicPhone??''};
}
export function projectSellerContactCorrectionReceipt(value,businessId){
 const status=projectSellerOnboardingStatus(value);
 if(status.state!=='existing'||status.business.id!==businessId||status.business.verificationContactPresent!==true||value.outcome!=='contact_added')fail(503);
 return {...status,outcome:'contact_added'};
}
const validBusinessType=value=>types.has(value)||['clinic','service_provider'].includes(value);
export function projectSellerOnboardingStatus(value){
 if(!record(value)||!['can_create','existing','review_required'].includes(value.state))fail(503);
 if(value.state!=='existing'){
  if(value.business!==null)fail(503);
  return {state:value.state,business:null};
 }
 const row=value.business;
 if(!record(row)||!isSellerUuid(row.id)||typeof row.displayName!=='string'||row.displayName.trim().length<2||row.displayName.length>120||
    /[\u0000-\u001f\u007f]/.test(row.displayName)||!validBusinessType(row.businessType)||!['pending','verified','rejected'].includes(row.verificationStatus))fail(503);
 // Older clients/servers may omit this additive field. Unknown is not missing.
 if(own(row,'verificationContactPresent')&&typeof row.verificationContactPresent!=='boolean')fail(503);
 return {state:'existing',business:{id:row.id.toLowerCase(),displayName:row.displayName,businessType:row.businessType,verificationStatus:row.verificationStatus,...(own(row,'verificationContactPresent')?{verificationContactPresent:row.verificationContactPresent}:{})}};
}
export function projectSellerOnboardingReceipt(value){
 const status=projectSellerOnboardingStatus(value);
 if(status.state!=='existing'||status.business.verificationStatus==='rejected'||!['created','reused'].includes(value.outcome))fail(503);
 return {...status,outcome:value.outcome};
}
