import {projectServiceReviews,normalizeServiceReviewAction,validateServiceReviewAction,projectServiceReviewReceipt} from './provider-service-review.js';
import {readProviderServicePhotos} from './provider-service-photos.server.js';
import {summarizeServicePhotos} from './provider-service-photos.js';
import {loadProviderSetup} from './provider-setup.server.js';
import {SellerOnboardingError} from './onboarding.js';
import {normalizeServiceDraft,projectProviderServices,validateServiceSelection,projectServiceDraftReceipt,projectEditableService,normalizeServiceEdit,validateProviderServiceRequest,projectServiceEditReceipt} from './provider-services.js';
const fail=status=>{throw new SellerOnboardingError(status);};
const empty=state=>({state,business:null,locations:[],categories:[],animals:[],services:[]});
async function rows(query,max){const {data,error,count}=await query.limit(max+1);if(error||!Array.isArray(data)||!Number.isSafeInteger(count)||count!==data.length||count>max)fail(503);return data;}
export async function loadProviderServices(client,userId){
 const setup=await loadProviderSetup(client,userId);
 if(setup.state!=='existing')return empty(setup.state==='review_required'?'review_required':'setup_required');
 if(setup.profile.publishedStatus==='suspended'||setup.profile.credentialStatus==='rejected')return empty('review_required');
 const locations=setup.locations.filter(x=>x.isActive).map(x=>({id:x.id,label:[x.locality,x.city,x.stateRegion,x.postalCode].filter(Boolean).join(', ')||'Business location'}));
 if(!locations.length)return empty('review_required');
 const business=setup.business;
 const [categories,animals,links,listings,market]=await Promise.all([
  rows(client.from('categories').select('id,name,kind,moderation_status',{count:'exact'}).in('kind',['service','both']).eq('moderation_status','active').order('name'),500),
  rows(client.from('animal_species').select('id,display_name,is_active',{count:'exact'}).eq('is_active',true).order('display_name'),200),
  rows(client.from('category_species').select('category_id,species_id',{count:'exact'}),4000),
  rows(client.from('listings').select('id,business_id,kind,title,moderation_status,archived_at',{count:'exact'}).eq('business_id',business.id).eq('kind','service').is('archived_at',null).order('updated_at',{ascending:false}),100),
  client.from('markets').select('country_code,currency_code,market_status').eq('country_code','IN').maybeSingle(),
 ]);
 if(market.error)fail(503);
 if(market.data?.country_code!=='IN'||market.data.currency_code!=='INR'||market.data.market_status!=='active')return empty('review_required');
 if(categories.some(x=>!['service','both'].includes(x.kind)||x.moderation_status!=='active')||animals.some(x=>x.is_active!==true)||listings.some(x=>x.business_id!==business.id||x.kind!=='service'||x.archived_at!==null))fail(503);
 let editable=[];
 if(listings.some(l=>l.moderation_status==='draft')){
  const {data,error}=await client.rpc('read_provider_service_drafts_v1',{p_business:business.id});
  if(error||!Array.isArray(data)||data.length>100)fail(503);
  editable=data.map(projectEditableService);
  if(new Set(editable.map(e=>e.listingId)).size!==editable.length||editable.some(e=>e.details.businessId!==business.id||!listings.some(l=>l.id===e.listingId&&l.title===e.details.title&&l.moderation_status==='draft')))fail(409);
 }
 const photoStates=listings.length?await readProviderServicePhotos(client,business.id):[];
 if(photoStates.length!==listings.length||listings.some(l=>!photoStates.some(p=>p.listingId===l.id&&p.title===l.title&&p.status===l.moderation_status)))fail(409);
 let reviews=[];
 if(listings.length){const {data,error}=await client.rpc('read_provider_service_reviews_v1',{p_business:business.id});if(error)fail(503);reviews=projectServiceReviews(data);if(reviews.length!==listings.length||listings.some(l=>!reviews.some(r=>r.listingId===l.id&&r.title===l.title&&r.status===l.moderation_status)))fail(409);}
 return projectProviderServices({state:'ready',business,locations,categories:categories.map(c=>({id:c.id,label:c.name,speciesIds:links.filter(x=>x.category_id===c.id).map(x=>x.species_id)})),animals:animals.map(a=>({id:a.id,label:a.display_name})),services:listings.map(l=>({id:l.id,title:l.title,status:l.moderation_status,photos:summarizeServicePhotos(photoStates.find(p=>p.listingId===l.id)),review:reviews.find(r=>r.listingId===l.id),...(editable.some(e=>e.listingId===l.id)?{edit:editable.find(e=>e.listingId===l.id)}:{})}))});
}
export async function createProviderService(client,userId,input){
 const d=normalizeServiceDraft(input);validateServiceSelection(d,await loadProviderServices(client,userId));
 const {data,error}=await client.rpc('create_provider_service_draft_v1',{p_business:d.businessId,p_title:d.title,p_description:d.description,p_category:d.categoryId,p_species:d.speciesIds,p_price:d.amountMinor,p_duration:d.durationMinutes,p_location:d.locationId,p_delivery:d.deliveryMode});
 if(error)fail(error.code==='42501'?403:['21000','23505','40001','40P01'].includes(error.code)?409:['22023','23514','22P02'].includes(error.code)?422:503);
 const receipt=projectServiceDraftReceipt(data,d);
 const after=await loadProviderServices(client,userId);
 if(after.state!=='ready'||after.business.id!==d.businessId||!after.services.some(x=>x.id===receipt.listingId&&x.title===d.title&&x.status==='draft'))fail(503);
 return receipt;
}

export async function editProviderService(client,userId,input){
 const edit=normalizeServiceEdit(input),d=edit.details;
 validateProviderServiceRequest(edit,await loadProviderServices(client,userId));
 const {data,error}=await client.rpc('edit_provider_service_draft_v1',{p_business:d.businessId,p_listing:edit.listingId,p_revision:edit.expectedRevision,p_title:d.title,p_description:d.description,p_category:d.categoryId,p_species:d.speciesIds,p_price:d.amountMinor,p_duration:d.durationMinutes,p_location:d.locationId,p_delivery:d.deliveryMode});
 if(error)fail(error.code==='42501'?403:['21000','23505','40001','40P01'].includes(error.code)?409:['22023','23514','22P02'].includes(error.code)?422:503);
 const receipt=projectServiceEditReceipt(data,edit);
 const after=await loadProviderServices(client,userId);
 if(after.state!=='ready'||after.business.id!==d.businessId||!after.services.some(x=>x.id===receipt.listingId&&x.edit?.revision===receipt.revision&&JSON.stringify(x.edit.details)===JSON.stringify(receipt.details)))fail(503);
 return receipt;
}

export async function changeProviderServiceReview(client,userId,input){
 const command=normalizeServiceReviewAction(input);validateServiceReviewAction(command,await loadProviderServices(client,userId));
 const {data,error}=await client.rpc('change_provider_service_review_v1',{p_business:command.businessId,p_listing:command.listingId,p_revision:command.expectedRevision,p_action:command.action});
 if(error)fail(error.code==='42501'?403:['21000','23505','40001','40P01'].includes(error.code)?409:['22023','23514','22P02'].includes(error.code)?422:503);
 const receipt=projectServiceReviewReceipt(data,command),after=await loadProviderServices(client,userId);
 if(after.state!=='ready'||after.business.id!==command.businessId||!after.services.some(s=>s.id===command.listingId&&JSON.stringify(s.review)===JSON.stringify(receipt.review)))fail(503);
 return receipt;
}
