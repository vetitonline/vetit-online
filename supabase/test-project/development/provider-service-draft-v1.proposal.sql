-- TEST ONLY, after provider setup v1 and durable moderation. A provider may
-- create a private appointment service, never publish or replace an existing draft.
begin;
create schema if not exists vetit_provider_services;
revoke all on schema vetit_provider_services from public,anon,authenticated,service_role;
grant usage on schema vetit_provider_services to authenticated;
create or replace function vetit_provider_services.create_draft(
 p_business uuid,p_title text,p_description text,p_category uuid,p_species uuid[],
 p_price bigint,p_duration integer,p_location uuid,p_delivery text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); b public.businesses%rowtype; l public.listings%rowtype;
 offering public.service_offerings%rowtype; price public.listing_prices%rowtype;
 species uuid[]; requested uuid[]; s uuid; outcome text:='created'; service_slug text; checked_at timestamptz;
 title_text text:=trim(coalesce(p_title,'')); description_text text:=trim(coalesce(p_description,''));
begin
 if actor is null or not exists(select 1 from auth.users where id=actor) then raise exception 'Authentication required.' using errcode='42501';end if;
 if p_business is null or length(title_text) not between 3 and 160 or title_text ~ '[[:cntrl:]]'
 or length(description_text)>5000 or replace(description_text,chr(10),'') ~ '[[:cntrl:]]'
 or p_category is null or coalesce(cardinality(p_species),0) not between 1 and 8
 or p_price is null or p_price not between 1 and 99999999
 or p_duration is null or p_duration not between 5 and 1440
 or p_location is null or p_delivery is null or p_delivery not in ('at_provider','mobile','remote','farm_visit') then
  raise exception 'Invalid service details.' using errcode='22023';
 end if;
 select array_agg(distinct x order by x) into requested from unnest(p_species) x;
 if cardinality(requested)<>cardinality(p_species) or array_position(requested,null) is not null then raise exception 'Invalid service species.' using errcode='22023';end if;
 -- Serialize with onboarding, seller review, moderation and the existing RPC.
 perform id from public.profiles where id=actor for update;
 if not found or (select count(*) from public.business_memberships where profile_id=actor and member_role='owner')<>1
 or not exists(select 1 from public.business_memberships where profile_id=actor and business_id=p_business and member_role='owner' and membership_status='active') then
  raise exception 'Active sole owner required.' using errcode='42501';
 end if;
 perform vetit_moderation.lock_subject('seller',p_business);
 perform profile_id from public.business_memberships where profile_id=actor and business_id=p_business and member_role='owner' and membership_status='active' for share;
 if not found then raise exception 'Active sole owner required.' using errcode='42501';end if;
 select * into b from public.businesses where id=p_business;
 if not found or not b.is_active or b.archived_at is not null or b.country_code<>'IN' or b.verification_status not in ('pending','rejected','verified')
 or not exists(select 1 from public.provider_profiles where business_id=p_business and published_status in ('draft','published') and credential_verification_status<>'rejected') then
  raise exception 'Eligible India provider required.' using errcode='42501';
 end if;
 perform id from public.provider_locations where id=p_location and business_id=p_business and country_code='IN' and is_active for share;
 if not found then raise exception 'Owned active service location required.' using errcode='42501';end if;
 perform country_code from public.markets where country_code='IN' and currency_code='INR' and market_status='active' for share;
 if not found then raise exception 'India market unavailable.' using errcode='22023';end if;
 perform id from public.categories where id=p_category and kind in ('service','both') and moderation_status='active' for share;
 if not found or exists(select 1 from unnest(requested) x where not exists(select 1 from public.animal_species where id=x and is_active))
 or (exists(select 1 from public.category_species where category_id=p_category) and exists(select 1 from unnest(requested) x where not exists(select 1 from public.category_species where category_id=p_category and species_id=x))) then
  raise exception 'Invalid service taxonomy.' using errcode='22023';
 end if;
 -- Stable per-business, case-insensitive name; supports non-Latin titles.
 service_slug:='service-'||replace(p_business::text,'-','')||'-'||substr(encode(sha256(convert_to(lower(title_text),'UTF8')),'hex'),1,40);
 select * into l from public.listings where slug=service_slug;
 if found then
  if l.business_id<>p_business or l.kind<>'service' or l.moderation_status<>'draft' or l.archived_at is not null then raise exception 'Existing service requires review.' using errcode='21000';end if;
  perform vetit_moderation.lock_subject('service',l.id);
  s:=l.id;outcome:='reused';
 else
  if exists(select 1 from public.listings where business_id=p_business and kind='service' and archived_at is null and lower(trim(title))=lower(title_text)) then raise exception 'Existing service requires review.' using errcode='21000';end if;
  if (select count(*) from public.listings where business_id=p_business and kind='service' and archived_at is null)>=100 then raise exception 'Service workspace limit reached.' using errcode='21000';end if;
  s:=public.save_seller_service(null,p_business,title_text,service_slug,description_text,p_category,requested,p_price,p_duration,p_location,p_delivery);
  update public.service_offerings set appointment_required=true where listing_id=s;
 end if;
 select * into l from public.listings where id=s;
 select * into offering from public.service_offerings where listing_id=s;
 select array_agg(species_id order by species_id) into species from public.listing_species where listing_id=s;
 -- A waiting transaction can start before the winning draft's price exists.
 -- Evaluate price validity after serialization, not at transaction start.
 checked_at:=clock_timestamp();
 select * into price from public.listing_prices where listing_id=s and market_code='IN' and currency_code='INR' and product_variant_id is null and status='active' and valid_from<=checked_at and (valid_to is null or valid_to>checked_at);
 if l.business_id<>p_business or l.kind<>'service' or l.moderation_status<>'draft' or l.archived_at is not null
 or l.title is distinct from title_text or coalesce(l.description,'') is distinct from description_text or l.category_id is distinct from p_category
 or species is distinct from requested or offering.listing_id is null or offering.provider_location_id is distinct from p_location
 or offering.delivery_mode is distinct from p_delivery or offering.duration_minutes is distinct from p_duration or offering.appointment_required is distinct from true
 or price.amount_minor is distinct from p_price or (select count(*) from public.listing_prices where listing_id=s and status='active')<>1
 or not exists(select 1 from public.listing_markets where listing_id=s and market_code='IN' and availability_status='available' and compliance_status='pending')
 or (select count(*) from public.listing_markets where listing_id=s)<>1 then
  raise exception 'Existing service details require review.' using errcode='21000';
 end if;
 return jsonb_build_object('apiVersion',1,'outcome',outcome,'listingId',s,'businessId',l.business_id,'title',l.title,'description',coalesce(l.description,''),'categoryId',l.category_id,'speciesIds',species,'amountMinor',price.amount_minor,'durationMinutes',offering.duration_minutes,'locationId',offering.provider_location_id,'deliveryMode',offering.delivery_mode,'status',l.moderation_status,'appointmentRequired',offering.appointment_required);
end;$$;
revoke all on function vetit_provider_services.create_draft(uuid,text,text,uuid,uuid[],bigint,integer,uuid,text) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_services.create_draft(uuid,text,text,uuid,uuid[],bigint,integer,uuid,text) to authenticated;
create or replace function public.create_provider_service_draft_v1(
 p_business uuid,p_title text,p_description text,p_category uuid,p_species uuid[],
 p_price bigint,p_duration integer,p_location uuid,p_delivery text
) returns jsonb language sql security invoker set search_path='' as $$
 select vetit_provider_services.create_draft(p_business,p_title,p_description,p_category,p_species,p_price,p_duration,p_location,p_delivery)
$$;
revoke all on function public.create_provider_service_draft_v1(uuid,text,text,uuid,uuid[],bigint,integer,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.create_provider_service_draft_v1(uuid,text,text,uuid,uuid[],bigint,integer,uuid,text) to authenticated;
commit;
