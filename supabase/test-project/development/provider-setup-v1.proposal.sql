-- Forward-only TEST proposal. Prerequisites: seller foundation, owner-scoped
-- RLS/private fields and durable moderation. No hosted execution or publication.
begin;
create schema if not exists vetit_provider_setup;
revoke all on schema vetit_provider_setup from public,anon,authenticated,service_role;
grant usage on schema vetit_provider_setup to authenticated;

-- The write helper is deliberately outside the exposed API schema. The public
-- invoker wrapper accepts the same constrained fields; every call rechecks
-- ownership, current review state and the business lock. No role can self-verify.
create or replace function vetit_provider_setup.create_initial_profile(
 p_business uuid,p_provider_type text,p_biography text,p_address_line1 text,p_locality text,
 p_city text,p_state_region text,p_postal_code text,p_latitude double precision,p_longitude double precision
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); b public.businesses%rowtype; pp public.provider_profiles%rowtype;
 loc public.provider_locations%rowtype; location_id uuid; owned integer; location_count integer;
 biography text:=nullif(trim(coalesce(p_biography,'')),'');
 address_line text:=nullif(trim(coalesce(p_address_line1,'')),'');
 area text:=nullif(trim(coalesce(p_locality,'')),'');
 city_name text:=trim(coalesce(p_city,'')); region_name text:=trim(coalesce(p_state_region,''));
 pin text:=trim(coalesce(p_postal_code,''));
begin
 if actor is null or not exists(select 1 from auth.users where id=actor) then
  raise exception 'Provider setup requires authentication.' using errcode='42501';
 end if;
 if p_business is null or p_provider_type is null or p_provider_type not in
 ('veterinary_clinic','veterinarian','groomer','daycare','boarding','trainer','walker','pet_sitter','transport','livestock_provider','other')
 or length(coalesce(biography,''))>1200 or replace(coalesce(biography,''),chr(10),'') ~ '[[:cntrl:]]'
 or length(coalesce(address_line,''))>180 or coalesce(address_line,'') ~ '[[:cntrl:]]'
 or length(coalesce(area,''))>100 or coalesce(area,'') ~ '[[:cntrl:]]'
 or length(city_name) not between 2 and 100 or city_name ~ '[[:cntrl:]]'
 or length(region_name) not between 2 and 100 or region_name ~ '[[:cntrl:]]'
 or pin !~ '^[1-9][0-9]{5}$'
 or (p_latitude is null)<>(p_longitude is null)
 or (p_latitude is not null and (not (p_latitude between -90 and 90) or not (p_longitude between -180 and 180))) then
  raise exception 'Invalid provider setup details.' using errcode='22023';
 end if;
 -- Match the onboarding transaction's account lock. Disabled/different owner
 -- memberships cannot be ignored to create a replacement profile or location.
 perform id from public.profiles where id=actor for update;
 if not found then raise exception 'Seller ownership required.' using errcode='42501';end if;
 select count(*) into owned from public.business_memberships where profile_id=actor and member_role='owner';
 if owned<>1 or not exists(select 1 from public.business_memberships where profile_id=actor and business_id=p_business and member_role='owner' and membership_status='active') then
  raise exception 'Seller ownership required.' using errcode='42501';
 end if;
 -- Same global lock ordering as moderation. This serializes initial setup with
 -- a simultaneous seller application or decision and protects profile data.
 perform vetit_moderation.lock_subject('seller',p_business);
 perform profile_id from public.business_memberships where profile_id=actor and business_id=p_business and member_role='owner' and membership_status='active' for share;
 if not found then raise exception 'Seller ownership required.' using errcode='42501';end if;
 select * into b from public.businesses where id=p_business;
 if not found or not b.is_active or b.archived_at is not null or b.country_code<>'IN'
 or b.verification_status not in ('pending','rejected') then
  raise exception 'Provider setup requires review of this business.' using errcode='42501';
 end if;
 select * into pp from public.provider_profiles where business_id=p_business;
 select count(*) into location_count from public.provider_locations where business_id=p_business;
 if pp.business_id is not null then
  -- An exact retry may recover the original receipt even if a case has since
  -- been opened. It never edits the profile or creates another location.
  if location_count=1 and pp.provider_type=p_provider_type and pp.biography is not distinct from biography
     and pp.published_status='draft' and pp.credential_verification_status='pending' then
   select * into loc from public.provider_locations where business_id=p_business for share;
   if loc.is_active and not loc.is_public and loc.country_code='IN' and loc.timezone='Asia/Kolkata'
      and loc.address_line1 is not distinct from address_line and loc.locality is not distinct from area
      and loc.city=city_name and loc.state_region=region_name and loc.postal_code=pin
      and loc.latitude is not distinct from p_latitude and loc.longitude is not distinct from p_longitude then
    return jsonb_build_object('apiVersion',1,'businessId',p_business,'locationId',loc.id,'outcome','reused');
   end if;
  end if;
  raise exception 'Existing provider details require review.' using errcode='21000';
 end if;
 if location_count<>0 then raise exception 'Existing locations require review.' using errcode='21000';end if;
 if exists(select 1 from vetit_moderation.cases c where c.subject_kind='seller' and c.subject_id=p_business and c.is_current and c.state not in ('rejected','corrections')) then
  raise exception 'Complete provider setup before verification or request review.' using errcode='42501';
 end if;
 insert into public.provider_profiles(business_id,provider_type,biography,credential_verification_status,published_status)
 values(p_business,p_provider_type,biography,'pending','draft');
 insert into public.provider_locations(business_id,address_line1,locality,city,state_region,postal_code,country_code,latitude,longitude,timezone,is_public,is_active)
 values(p_business,address_line,area,city_name,region_name,pin,'IN',p_latitude,p_longitude,'Asia/Kolkata',false,true) returning id into location_id;
 return jsonb_build_object('apiVersion',1,'businessId',p_business,'locationId',location_id,'outcome','created');
end;$$;
revoke all on function vetit_provider_setup.create_initial_profile(uuid,text,text,text,text,text,text,text,double precision,double precision) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_setup.create_initial_profile(uuid,text,text,text,text,text,text,text,double precision,double precision) to authenticated;

create or replace function public.create_provider_setup_v1(
 p_business uuid,p_provider_type text,p_biography text,p_address_line1 text,p_locality text,
 p_city text,p_state_region text,p_postal_code text,p_latitude double precision,p_longitude double precision
) returns jsonb language sql security invoker set search_path='' as $$
 select vetit_provider_setup.create_initial_profile(p_business,p_provider_type,p_biography,p_address_line1,p_locality,p_city,p_state_region,p_postal_code,p_latitude,p_longitude)
$$;
revoke all on function public.create_provider_setup_v1(uuid,text,text,text,text,text,text,text,double precision,double precision) from public,anon,authenticated,service_role;
grant execute on function public.create_provider_setup_v1(uuid,text,text,text,text,text,text,text,double precision,double precision) to authenticated;
commit;
