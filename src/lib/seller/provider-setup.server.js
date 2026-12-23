import {loadSellerOnboarding} from './onboarding.server.js';
import {SellerOnboardingError} from './onboarding.js';
import {normalizeProviderSetup,projectProviderSetup,projectProviderSetupReceipt} from './provider-setup.js';
import {loadModerationStatus} from '../moderation/workflow.js';
import {isSellerUuid} from './validation.js';
const fail=status=>{throw new SellerOnboardingError(status);};
const empty=state=>({state,business:null,profile:null,locations:[]});
export async function loadProviderSetup(client,userId){
 const owner=await loadSellerOnboarding(client,userId);
 if(owner.state!=='existing')return empty(owner.state==='can_create'?'needs_business':'review_required');
 const business=owner.business;
 const [p,l]=await Promise.all([
  client.from('provider_profiles').select('business_id,provider_type,biography,credential_verification_status,published_status').eq('business_id',business.id).maybeSingle(),
  client.from('provider_locations').select('id,business_id,address_line1,locality,city,state_region,postal_code,latitude,longitude,is_public,is_active,country_code,timezone',{count:'exact'}).eq('business_id',business.id).order('id').limit(21),
 ]);
 if(p.error||l.error||!Array.isArray(l.data)||!Number.isSafeInteger(l.count)||l.count<0||l.data.length!==Math.min(l.count,21)||l.data.some(x=>x.business_id!==business.id)||p.data&&p.data.business_id!==business.id)fail(503);
 if(l.count>20||l.data.some(x=>x.country_code!=='IN'))return empty('review_required');
 if(!p.data){
  if(l.count!==0||business.verificationStatus==='verified')return empty('review_required');
  // A newly introduced provider type changes moderation evidence. Do not
  // offer creation once the existing seller case is actively under review.
  const status=await loadModerationStatus(client,'seller',business.id);
  if(status.case&&!['rejected','corrections'].includes(status.case.state))return empty('review_required');
  return projectProviderSetup({state:'can_create',business,profile:null,locations:[]});
 }
 return projectProviderSetup({state:'existing',business,
  profile:{providerType:p.data.provider_type,biography:p.data.biography??'',credentialStatus:p.data.credential_verification_status,publishedStatus:p.data.published_status},
  locations:l.data.map(x=>({id:x.id,addressLine1:x.address_line1??'',locality:x.locality??'',city:x.city??'',stateRegion:x.state_region??'',postalCode:x.postal_code??'',latitude:x.latitude,longitude:x.longitude,isPublic:x.is_public,isActive:x.is_active}))
 });
}
export async function createProviderSetup(client,userId,input){
 const d=normalizeProviderSetup(input);
 const owner=await loadSellerOnboarding(client,userId);
 if(owner.state!=='existing'||owner.business.id!==d.businessId||!['pending','rejected'].includes(owner.business.verificationStatus))fail(403);
 const {data,error}=await client.rpc('create_provider_setup_v1',{p_business:d.businessId,p_provider_type:d.providerType,p_biography:d.biography||null,p_address_line1:d.addressLine1||null,p_locality:d.locality||null,p_city:d.city,p_state_region:d.stateRegion,p_postal_code:d.postalCode,p_latitude:d.latitude,p_longitude:d.longitude});
 if(error)fail(error.code==='42501'?403:['21000','23505','40001','40P01'].includes(error.code)?409:['22023','23514','22P02'].includes(error.code)?422:503);
 if(data?.apiVersion!==1||data.businessId!==d.businessId||!isSellerUuid(data.locationId)||!['created','reused'].includes(data.outcome))fail(503);
 const status=await loadProviderSetup(client,userId);
 return projectProviderSetupReceipt({...status,locationId:data.locationId,outcome:data.outcome},d);
}
