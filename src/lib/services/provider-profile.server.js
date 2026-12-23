import {normalizeProviderProfile,providerId,ProviderProfileError,PROVIDER_LIST_LIMIT,PROVIDER_DETAIL_LIMIT} from './provider-profile.js';
const missing={state:'not_found'};
const one=x=>Array.isArray(x)?x.length===1?x[0]:null:x;
const checked=result=>{if(result.error)throw new ProviderProfileError();return result.data;};
const rows=result=>{const value=checked(result);if(!Array.isArray(value))throw new ProviderProfileError();return value;};
function effective(rule,now){
 try{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:rule.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  const day=parts.year+'-'+parts.month+'-'+parts.day;
  return (!rule.effective_from||rule.effective_from<=day)&&(!rule.effective_to||rule.effective_to>=day);
 }catch{return false;}
}
/** Anonymous public reader. Explicit publication, verification, market,
 * business and location checks; bounded results and no inferred availability. */
export async function readPublicProviderProfile(client,businessId,now=new Date()){
 const id=providerId(businessId);
 const business=checked(await client.from('businesses').select('id,display_name').eq('id',id).eq('is_active',true).is('archived_at',null).eq('verification_status','verified').maybeSingle());
 if(!business||business.id!==id)return missing;
 const profile=checked(await client.from('provider_profiles').select('business_id,provider_type,biography,contact_email,contact_phone').eq('business_id',id).eq('published_status','published').eq('credential_verification_status','verified').maybeSingle());
 if(!profile||profile.business_id!==id)return missing;
 const market=checked(await client.from('markets').select('currency_code,market_status').eq('country_code','IN').maybeSingle());
 if(!market||market.market_status!=='active'||market.currency_code!=='INR')return missing;
 const raw=rows(await client.from('listings').select('id,business_id,title,categories!inner(name,moderation_status),service_offerings!inner(duration_minutes,provider_location_id,appointment_required),listing_markets!inner(market_code,availability_status,compliance_status)')
  .eq('business_id',id).eq('kind','service').eq('moderation_status','published').is('archived_at',null).eq('categories.moderation_status','active')
  .eq('listing_markets.market_code','IN').eq('listing_markets.availability_status','available').eq('listing_markets.compliance_status','approved')
  .order('created_at',{ascending:false}).order('id').limit(PROVIDER_LIST_LIMIT+1));
 if(raw.some(r=>r.business_id!==id||!one(r.categories)||one(r.categories).moderation_status!=='active'||!one(r.service_offerings)||!Array.isArray(r.listing_markets)||!r.listing_markets.some(m=>m.market_code==='IN'&&m.availability_status==='available'&&m.compliance_status==='approved')))throw new ProviderProfileError();
 const selected=raw.slice(0,PROVIDER_LIST_LIMIT),ids=selected.map(r=>providerId(r.id));let truncated=raw.length>PROVIDER_LIST_LIMIT;
 let prices=[],availability=[],locations=[];
 if(ids.length){
  const instant=now.toISOString();
  const result=await Promise.all([
   client.from('listing_prices').select('listing_id,amount_minor,currency_code').in('listing_id',ids).eq('market_code','IN').eq('currency_code','INR').eq('status','active').is('product_variant_id',null).lte('valid_from',instant).or('valid_to.is.null,valid_to.gt.'+instant).order('valid_from',{ascending:false}).order('created_at',{ascending:false}).order('id').limit(PROVIDER_DETAIL_LIMIT+1),
   client.from('service_availability_rules').select('service_listing_id,weekday,start_local_time,end_local_time,timezone,effective_from,effective_to').in('service_listing_id',ids).eq('active_status',true).order('weekday').order('start_local_time').limit(PROVIDER_DETAIL_LIMIT+1),
  ]);
  prices=rows(result[0]);if(prices.length>PROVIDER_DETAIL_LIMIT||prices.some(p=>!ids.includes(p.listing_id)||p.currency_code!=='INR'))throw new ProviderProfileError();
  const rules=rows(result[1]);if(rules.some(r=>!ids.includes(r.service_listing_id)))throw new ProviderProfileError();truncated ||=rules.length>PROVIDER_DETAIL_LIMIT;
  availability=rules.slice(0,PROVIDER_DETAIL_LIMIT).filter(r=>effective(r,now));
  const locationIds=[...new Set(selected.map(r=>one(r.service_offerings).provider_location_id).filter(Boolean).map(providerId))];
  if(locationIds.length){
   locations=rows(await client.from('provider_locations').select('id,business_id,address_line1,locality,city').in('id',locationIds).eq('business_id',id).eq('country_code','IN').eq('is_public',true).eq('is_active',true).order('id').limit(PROVIDER_LIST_LIMIT));
   if(locations.some(l=>l.business_id!==id||!locationIds.includes(l.id)))throw new ProviderProfileError();
  }
 }
 const listings=selected.map(r=>{
  const offering=one(r.service_offerings),price=prices.find(p=>p.listing_id===r.id);
  return{id:r.id,title:r.title,category:one(r.categories).name,duration:offering.duration_minutes,amountMinor:price?.amount_minor??null,currencyCode:'INR',appointmentRequired:offering.appointment_required};
 });
 return normalizeProviderProfile({state:'available',business,profile,listings,locations,availability,truncated},id);
}
