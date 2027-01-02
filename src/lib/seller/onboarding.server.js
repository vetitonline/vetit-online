import {isSellerUuid} from './validation.js';
import {normalizeSellerOnboardingDetails,projectSellerOnboardingStatus,projectSellerOnboardingReceipt,sellerVerificationContactPresent,normalizeSellerContactCorrection,projectSellerContactCorrectionReceipt,SellerOnboardingError} from './onboarding.js';
const fail=status=>{throw new SellerOnboardingError(status);};
const review=()=>({state:'review_required',business:null});
/** The verified session is the only owner reference. Do not filter out suspended
 * or removed ownership, which would imply a replacement profile is permitted. */
async function readSellerOwner(client,userId,includeVerificationContact=false){
 if(!isSellerUuid(userId))fail(401);
 const actor=userId.toLowerCase();
 const {data:memberships,error,count}=await client.from('business_memberships')
  .select('profile_id,business_id,member_role,membership_status',{count:'exact'})
  .eq('profile_id',actor).eq('member_role','owner').limit(2);
 if(error||!Array.isArray(memberships)||!Number.isSafeInteger(count)||count<0||memberships.length!==Math.min(2,count))fail(503);
 if(memberships.some(row=>row.profile_id!==actor||row.member_role!=='owner'||!isSellerUuid(row.business_id)))fail(503);
 if(count===0)return {state:'can_create',business:null};
 if(count!==1||memberships[0].membership_status!=='active')return review();
 const id=memberships[0].business_id.toLowerCase();
 const {data:business,error:businessError}=await client.from('businesses')
  .select('id,display_name,business_type,verification_status,is_active,archived_at,country_code'+(includeVerificationContact?',public_email,public_phone':'')).eq('id',id).maybeSingle();
 if(businessError)fail(503);
 if(!business||business.id!==id||business.is_active!==true||business.archived_at!==null||business.country_code!=='IN'||
    !['pending','verified','rejected'].includes(business.verification_status))return review();
 // Only the owner-scoped boolean crosses the API boundary, never the contact values.
 if(includeVerificationContact&&[business.public_email,business.public_phone].some(v=>v!==null&&typeof v!=='string'))fail(503);
 return {state:'existing',business};
}
function ownerStatus(row,includeVerificationContact){
 if(row.state!=='existing')return projectSellerOnboardingStatus(row);
 const business=row.business;
 return projectSellerOnboardingStatus({state:'existing',business:{id:business.id,displayName:business.display_name,businessType:business.business_type,verificationStatus:business.verification_status,...(includeVerificationContact?{verificationContactPresent:sellerVerificationContactPresent(business)}:{})}});
}
export async function loadSellerOnboarding(client,userId,{includeVerificationContact=false}={}){
 return ownerStatus(await readSellerOwner(client,userId,includeVerificationContact),includeVerificationContact);
}
/** Existing authenticated column grants and RLS authorize the mutation.
 * Compare both original empty values and the pending/rejected state in the
 * UPDATE itself. A competing web/native write cannot be overwritten. */
export async function correctSellerVerificationContact(client,userId,input){
 if(!isSellerUuid(userId))fail(401);
 const requested=normalizeSellerContactCorrection(input);
 const current=await readSellerOwner(client,userId,true);
 if(current.state!=='existing'||current.business.id!==requested.businessId)fail(403);
 const row=current.business;
 if(!['pending','rejected'].includes(row.verification_status)||sellerVerificationContactPresent(row))fail(409);
 const values={public_email:requested.public_email||null,public_phone:requested.public_phone||null};
 let update=client.from('businesses').update(values).eq('id',row.id).eq('country_code','IN').eq('is_active',true).is('archived_at',null).eq('verification_status',row.verification_status);
 for(const key of ['public_email','public_phone'])update=row[key]===null?update.is(key,null):update.eq(key,row[key]);
 const {data,error}=await update.select('id,public_email,public_phone').maybeSingle();
 if(error)fail(error.code==='42501'?403:503);
 if(!data)fail(409);
 if(data.id!==row.id||data.public_email!==values.public_email||data.public_phone!==values.public_phone)fail(503);
 const status=await loadSellerOnboarding(client,userId,{includeVerificationContact:true});
 return projectSellerContactCorrectionReceipt({...status,outcome:'contact_added'},row.id);
}
/** Uses only the existing v2 transaction. No legacy RPC fallback: an absent
 * migration must fail closed rather than risk duplicate business creation. */
export async function createSellerOnboarding(client,userId,input){
 if(!isSellerUuid(userId))fail(401);
 const normalized=normalizeSellerOnboardingDetails(input);
 const {data,error}=await client.rpc('onboard_seller_business_v2',{
  p_display_name:normalized.display_name,p_legal_name:normalized.legal_name||null,p_business_type:normalized.business_type,
  p_public_email:normalized.public_email||null,p_public_phone:normalized.public_phone||null,p_website_url:normalized.website_url||null,
 });
 if(error)fail(error.code==='42501'?403:['21000','23505','40001','40P01'].includes(error.code)?409:['22023','23514'].includes(error.code)?422:503);
 if(data?.apiVersion!==2||!isSellerUuid(data.businessId)||!['created','reused'].includes(data.outcome))fail(503);
 const status=await loadSellerOnboarding(client,userId,{includeVerificationContact:true});
 if(status.state!=='existing'||status.business.id!==data.businessId.toLowerCase())fail(503);
 return projectSellerOnboardingReceipt({...status,outcome:data.outcome});
}
