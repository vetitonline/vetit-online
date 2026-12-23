-- TEST ONLY, after provider-service-draft-v1. Edit only private, unscheduled
-- service drafts using a database-generated revision. Existing reviews and
-- published/booked services remain outside this operation.
begin;
create or replace function vetit_provider_services.require_owner(p_business uuid)
returns void language plpgsql stable set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid())
 or (select count(*) from public.business_memberships where profile_id=auth.uid() and member_role='owner')<>1
 or not exists(select 1 from public.business_memberships where profile_id=auth.uid() and business_id=p_business and member_role='owner' and membership_status='active')
 or not exists(select 1 from public.businesses b join public.provider_profiles pp on pp.business_id=b.id where b.id=p_business and b.is_active and b.archived_at is null and b.country_code='IN' and b.verification_status in ('pending','verified','rejected') and pp.published_status in ('draft','published') and pp.credential_verification_status<>'rejected') then
  raise exception 'Eligible sole provider owner required.' using errcode='42501';
 end if;
end;$$;
revoke all on function vetit_provider_services.require_owner(uuid) from public,anon,authenticated,service_role;

-- A bounded, exact projection in one database snapshot. Never expose the
-- moderation fingerprint's underlying business or storage data.
create or replace function vetit_provider_services.editable_snapshot(p_business uuid,p_listing uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'listingId',l.id,'revision',vetit_moderation.fingerprint('service',l.id),
  'details',jsonb_build_object('businessId',l.business_id,'title',l.title,'description',coalesce(l.description,''),'categoryId',l.category_id,
   'speciesIds',(select jsonb_agg(s.species_id order by s.species_id) from public.listing_species s where s.listing_id=l.id),
   'amountMinor',pr.amount_minor,'durationMinutes',o.duration_minutes,'locationId',o.provider_location_id,'deliveryMode',o.delivery_mode))
 from public.listings l
 join public.service_offerings o on o.listing_id=l.id
 join public.provider_locations loc on loc.id=o.provider_location_id and loc.business_id=l.business_id and loc.is_active and loc.country_code='IN'
 join public.listing_prices pr on pr.listing_id=l.id and pr.market_code='IN' and pr.currency_code='INR' and pr.product_variant_id is null and pr.status='active' and pr.valid_from<=now() and (pr.valid_to is null or pr.valid_to>now())
 where l.id=p_listing and l.business_id=p_business and l.kind='service' and l.moderation_status='draft' and l.archived_at is null
 and length(trim(l.title)) between 3 and 160 and length(coalesce(l.description,''))<=5000
 and o.appointment_required and o.duration_minutes between 5 and 1440 and pr.amount_minor between 1 and 99999999
 and (select count(*) from public.listing_species where listing_id=l.id) between 1 and 8
 and (select count(*) from public.listing_prices where listing_id=l.id and status='active')=1
 and (select count(*) from public.listing_markets where listing_id=l.id)=1
 and exists(select 1 from public.listing_markets where listing_id=l.id and market_code='IN' and availability_status='available' and compliance_status='pending')
 and not exists(select 1 from public.product_variants where listing_id=l.id)
 and not exists(select 1 from public.appointment_slots where service_listing_id=l.id)
 and not exists(select 1 from public.bookings where service_listing_id=l.id)
 and not exists(select 1 from public.service_availability_rules where service_listing_id=l.id)
 and not exists(select 1 from public.service_availability_exceptions where service_listing_id=l.id)
 and not exists(select 1 from vetit_moderation.cases where subject_kind='service' and subject_id=l.id and is_current)
$$;
revoke all on function vetit_provider_services.editable_snapshot(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function vetit_provider_services.read_editable(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform vetit_provider_services.require_owner(p_business);
 if (select count(*) from public.listings where business_id=p_business and kind='service' and archived_at is null)>100 then raise exception 'Service workspace limit reached.' using errcode='21000';end if;
 select coalesce(jsonb_agg(d.snapshot order by d.id) filter(where d.snapshot is not null),'[]'::jsonb) into result
 from (select id,vetit_provider_services.editable_snapshot(p_business,id) snapshot from public.listings where business_id=p_business and kind='service' and moderation_status='draft' and archived_at is null) d;
 return result;
end;$$;
revoke all on function vetit_provider_services.read_editable(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_services.read_editable(uuid) to authenticated;
create or replace function public.read_provider_service_drafts_v1(p_business uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select vetit_provider_services.read_editable(p_business)
$$;
revoke all on function public.read_provider_service_drafts_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_provider_service_drafts_v1(uuid) to authenticated;

create or replace function vetit_provider_services.edit_draft(
 p_business uuid,p_listing uuid,p_revision text,p_title text,p_description text,p_category uuid,p_species uuid[],
 p_price bigint,p_duration integer,p_location uuid,p_delivery text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare before_snapshot jsonb; after_snapshot jsonb; requested uuid[]; slug_text text; target uuid;
 title_text text:=trim(coalesce(p_title,'')); description_text text:=trim(coalesce(p_description,'')); expected jsonb;
begin
 if p_listing is null or p_revision is null or p_revision !~ '^[a-f0-9]{64}$'
 or length(title_text) not between 3 and 160 or title_text ~ '[[:cntrl:]]'
 or length(description_text)>5000 or replace(description_text,chr(10),'') ~ '[[:cntrl:]]'
 or p_category is null or coalesce(cardinality(p_species),0) not between 1 and 8
 or p_price is null or p_price not between 1 and 99999999 or p_duration is null or p_duration not between 5 and 1440
 or p_location is null or p_delivery is null or p_delivery not in ('at_provider','mobile','remote','farm_visit') then
  raise exception 'Invalid service edit.' using errcode='22023';
 end if;
 select array_agg(distinct x order by x) into requested from unnest(p_species) x;
 if cardinality(requested)<>cardinality(p_species) or array_position(requested,null) is not null then raise exception 'Invalid service species.' using errcode='22023';end if;
 perform vetit_provider_services.require_owner(p_business);
 perform id from public.profiles where id=auth.uid() for update;
 perform vetit_moderation.lock_subject('seller',p_business);
 perform profile_id from public.business_memberships where profile_id=auth.uid() and business_id=p_business and member_role='owner' and membership_status='active' for share;
 if not found then raise exception 'Eligible sole provider owner required.' using errcode='42501';end if;
 perform vetit_provider_services.require_owner(p_business);
 if not exists(select 1 from public.listings where id=p_listing and business_id=p_business and kind='service' and moderation_status='draft' and archived_at is null) then raise exception 'Private draft access denied.' using errcode='42501';end if;
 perform vetit_moderation.lock_subject('service',p_listing);
 before_snapshot:=vetit_provider_services.editable_snapshot(p_business,p_listing);
 if before_snapshot is null or before_snapshot->>'revision' is distinct from p_revision then raise exception 'Service draft changed; refresh.' using errcode='40001';end if;
 perform id from public.provider_locations where id=p_location and business_id=p_business and country_code='IN' and is_active for share;
 if not found then raise exception 'Owned active service location required.' using errcode='42501';end if;
 perform country_code from public.markets where country_code='IN' and currency_code='INR' and market_status='active' for share;
 if not found then raise exception 'India market unavailable.' using errcode='22023';end if;
 perform id from public.categories where id=p_category and kind in ('service','both') and moderation_status='active' for share;
 if not found or exists(select 1 from unnest(requested) x where not exists(select 1 from public.animal_species where id=x and is_active))
 or (exists(select 1 from public.category_species where category_id=p_category) and exists(select 1 from unnest(requested) x where not exists(select 1 from public.category_species where category_id=p_category and species_id=x))) then raise exception 'Invalid service taxonomy.' using errcode='22023';end if;
 if exists(select 1 from public.listings where business_id=p_business and kind='service' and archived_at is null and id<>p_listing and lower(trim(title))=lower(title_text)) then raise exception 'Existing service requires review.' using errcode='21000';end if;
 expected:=jsonb_build_object('businessId',p_business,'title',title_text,'description',description_text,'categoryId',p_category,'speciesIds',requested,'amountMinor',p_price,'durationMinutes',p_duration,'locationId',p_location,'deliveryMode',p_delivery);
 if before_snapshot->'details'=expected then return before_snapshot||jsonb_build_object('apiVersion',1,'status','draft','outcome','unchanged');end if;
 slug_text:='service-'||replace(p_business::text,'-','')||'-'||substr(encode(sha256(convert_to(lower(title_text),'UTF8')),'hex'),1,40);
 target:=public.save_seller_service(p_listing,p_business,title_text,slug_text,description_text,p_category,requested,p_price,p_duration,p_location,p_delivery);
 after_snapshot:=vetit_provider_services.editable_snapshot(p_business,p_listing);
 if target is distinct from p_listing or after_snapshot is null or after_snapshot->'details' is distinct from expected or after_snapshot->>'revision' is not distinct from p_revision then raise exception 'Service edit unconfirmed.' using errcode='40001';end if;
 return after_snapshot||jsonb_build_object('apiVersion',1,'status','draft','outcome','updated');
end;$$;
revoke all on function vetit_provider_services.edit_draft(uuid,uuid,text,text,text,uuid,uuid[],bigint,integer,uuid,text) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_services.edit_draft(uuid,uuid,text,text,text,uuid,uuid[],bigint,integer,uuid,text) to authenticated;
create or replace function public.edit_provider_service_draft_v1(
 p_business uuid,p_listing uuid,p_revision text,p_title text,p_description text,p_category uuid,p_species uuid[],
 p_price bigint,p_duration integer,p_location uuid,p_delivery text
) returns jsonb language sql security invoker set search_path='' as $$
 select vetit_provider_services.edit_draft(p_business,p_listing,p_revision,p_title,p_description,p_category,p_species,p_price,p_duration,p_location,p_delivery)
$$;
revoke all on function public.edit_provider_service_draft_v1(uuid,uuid,text,text,text,uuid,uuid[],bigint,integer,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.edit_provider_service_draft_v1(uuid,uuid,text,text,text,uuid,uuid[],bigint,integer,uuid,text) to authenticated;
-- Keep the legacy implementation available to the two private owner wrappers,
-- but remove the direct API route which otherwise bypasses the revision guard.
revoke execute on function public.save_seller_service(uuid,uuid,text,text,text,uuid,uuid[],bigint,integer,uuid,text) from public,anon,authenticated,service_role;
commit;
