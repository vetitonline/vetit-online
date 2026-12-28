-- Disposable-only proposal: private first provider profile/location corrections.
-- Requires provider-setup-v1 and durable moderation. No hosted execution.
begin;
do $$
begin
 if current_database() !~ '^vetit_disposable_provider_[a-z0-9_]+$'
 or inet_server_addr() is null or not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr() = inet '::1') then
  raise exception 'Disposable loopback provider database required.';
 end if;
end;$$;

-- Both preview and update use the same owner/business/moderation locks as
-- initial setup, service creation and activation. The current exact private
-- profile and sole location form an optimistic revision; no direct grants.
create function vetit_provider_setup.correct_initial_profile(
 p_business uuid,p_location uuid,p_expected text,p_details jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); b public.businesses%rowtype;
 pp public.provider_profiles%rowtype; loc public.provider_locations%rowtype;
 revision text; current_details jsonb; corrected jsonb; outcome text:='preview';
 pt text; bio text; address_line text; area text; city_name text; region_name text; pin text;
 lat double precision; lon double precision;
begin
 if actor is null or p_business is null or p_location is null
 or not exists(select 1 from auth.users where id=actor) then
  raise exception 'Provider correction requires authentication and ownership.' using errcode='42501';
 end if;
 if (p_expected is null)<>(p_details is null) or
    (p_expected is not null and p_expected !~ '^[a-f0-9]{64}$') then
  raise exception 'Invalid provider correction command.' using errcode='22023';
 end if;
 perform id from public.profiles where id=actor for update;
 if not found or (select count(*) from public.business_memberships where profile_id=actor and member_role='owner')<>1
 or not exists(select 1 from public.business_memberships where profile_id=actor and business_id=p_business and member_role='owner' and membership_status='active') then
  raise exception 'Provider correction requires active sole ownership.' using errcode='42501';
 end if;
 perform vetit_moderation.lock_subject('seller',p_business);
 perform profile_id from public.business_memberships where profile_id=actor and business_id=p_business and member_role='owner' and membership_status='active' for share;
 if not found then raise exception 'Provider correction requires active sole ownership.' using errcode='42501';end if;
 select * into b from public.businesses where id=p_business;
 if not found or not b.is_active or b.archived_at is not null or b.country_code<>'IN'
 or b.verification_status not in ('pending','rejected') then
  raise exception 'Provider correction requires independent review.' using errcode='42501';
 end if;
 select * into pp from public.provider_profiles where business_id=p_business for update;
 if not found or pp.published_status<>'draft' or pp.credential_verification_status<>'pending' then
  raise exception 'Provider correction requires independent review.' using errcode='42501';
 end if;
 select * into loc from public.provider_locations where id=p_location and business_id=p_business for update;
 if not found or (select count(*) from public.provider_locations where business_id=p_business)<>1
 or not loc.is_active or loc.is_public or loc.country_code<>'IN' or loc.timezone is distinct from 'Asia/Kolkata'
 or nullif(trim(coalesce(loc.address_line2,'')),'') is not null then
  raise exception 'Provider correction requires one private India location.' using errcode='42501';
 end if;
 -- Do not change the meaning of any historical or current service, scheduling
 -- record or pending application. Such corrections require staff review.
 if exists(select 1 from public.listings where business_id=p_business and kind='service')
 or exists(select 1 from public.service_offerings where provider_location_id=p_location)
 or exists(select 1 from vetit_moderation.cases c where c.subject_kind='seller' and c.subject_id=p_business and c.is_current and c.state not in ('rejected','corrections')) then
  raise exception 'Provider correction requires independent review.' using errcode='42501';
 end if;
 revision:=encode(sha256(convert_to(jsonb_build_array(to_jsonb(pp),to_jsonb(loc),b.verification_status)::text,'UTF8')),'hex');
 current_details:=jsonb_build_object('providerType',pp.provider_type,'biography',coalesce(pp.biography,''),'addressLine1',coalesce(loc.address_line1,''),'locality',coalesce(loc.locality,''),'city',coalesce(loc.city,''),'stateRegion',coalesce(loc.state_region,''),'postalCode',coalesce(loc.postal_code,''),'latitude',loc.latitude,'longitude',loc.longitude);
 if p_expected is not null then
  if revision is distinct from p_expected then raise exception 'Provider correction revision changed; refresh.' using errcode='40001';end if;
  if jsonb_typeof(p_details)<>'object' then raise exception 'Invalid provider correction details.' using errcode='22023';end if;
  if (select count(*) from jsonb_object_keys(p_details))<>9
  or not (p_details ?& array['providerType','biography','addressLine1','locality','city','stateRegion','postalCode','latitude','longitude'])
  or exists(select 1 from unnest(array['providerType','biography','addressLine1','locality','city','stateRegion','postalCode']) k where jsonb_typeof(p_details->k)<>'string')
  or jsonb_typeof(p_details->'latitude') not in ('number','null')
  or jsonb_typeof(p_details->'longitude') not in ('number','null') then
   raise exception 'Invalid provider correction details.' using errcode='22023';
  end if;
  pt:=p_details->>'providerType';bio:=trim(p_details->>'biography');
  address_line:=trim(p_details->>'addressLine1');area:=trim(p_details->>'locality');
  city_name:=trim(p_details->>'city');region_name:=trim(p_details->>'stateRegion');pin:=trim(p_details->>'postalCode');
  lat:=(p_details->>'latitude')::double precision;lon:=(p_details->>'longitude')::double precision;
  if pt not in ('veterinary_clinic','veterinarian','groomer','daycare','boarding','trainer','walker','pet_sitter','transport','livestock_provider','other')
  or length(bio)>1200 or replace(bio,chr(10),'') ~ '[[:cntrl:]]'
  or length(address_line)>180 or address_line ~ '[[:cntrl:]]' or length(area)>100 or area ~ '[[:cntrl:]]'
  or length(city_name) not between 2 and 100 or city_name ~ '[[:cntrl:]]'
  or length(region_name) not between 2 and 100 or region_name ~ '[[:cntrl:]]'
  or pin !~ '^[1-9][0-9]{5}$' or (lat is null)<>(lon is null)
  or (lat is not null and (not (lat between -90 and 90) or not (lon between -180 and 180))) then
   raise exception 'Invalid provider correction details.' using errcode='22023';
  end if;
  corrected:=jsonb_build_object('providerType',pt,'biography',bio,'addressLine1',address_line,'locality',area,'city',city_name,'stateRegion',region_name,'postalCode',pin,'latitude',lat,'longitude',lon);
  if corrected=current_details then outcome:='unchanged';
  else
   update public.provider_profiles set provider_type=pt,biography=nullif(bio,''),updated_at=greatest(clock_timestamp(),pp.updated_at+interval '1 microsecond') where business_id=p_business returning * into pp;
   update public.provider_locations set address_line1=nullif(address_line,''),locality=nullif(area,''),city=city_name,state_region=region_name,postal_code=pin,latitude=lat,longitude=lon where id=p_location and business_id=p_business returning * into loc;
   revision:=encode(sha256(convert_to(jsonb_build_array(to_jsonb(pp),to_jsonb(loc),b.verification_status)::text,'UTF8')),'hex');
   current_details:=corrected;outcome:='updated';
  end if;
 end if;
 return jsonb_build_object('apiVersion',1,'scope','private_setup_only','businessId',p_business,'locationId',p_location,'revision',revision,'details',current_details,'outcome',outcome);
end;$$;
revoke all on function vetit_provider_setup.correct_initial_profile(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_setup.correct_initial_profile(uuid,uuid,text,jsonb) to authenticated;

create function public.read_provider_setup_correction_v1(p_business uuid,p_location uuid)
 returns jsonb language sql security invoker set search_path='' as $$select vetit_provider_setup.correct_initial_profile(p_business,p_location,null,null)$$;
create function public.edit_provider_setup_correction_v1(p_business uuid,p_location uuid,p_expected text,p_details jsonb)
 returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if p_expected is null or p_details is null then raise exception 'Correction requires exact revision and details.' using errcode='22023';end if;
 return vetit_provider_setup.correct_initial_profile(p_business,p_location,p_expected,p_details);
end;$$;
revoke all on function public.read_provider_setup_correction_v1(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.edit_provider_setup_correction_v1(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.read_provider_setup_correction_v1(uuid,uuid) to authenticated;
grant execute on function public.edit_provider_setup_correction_v1(uuid,uuid,text,jsonb) to authenticated;
commit;
