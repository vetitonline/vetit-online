-- UNAPPROVED scoped-v2 compatibility proposal. Use only after scoped service-review v2 in an isolated rehearsal.
-- Per-business reviewer authorization; never restore the deprecated global admin fallback.
-- TEST ONLY, after provider-service-review-v1. Does not activate any existing
-- row, install a verifier, grant direct table writes, or publish a service.
begin;
-- Refuse any unexpected predecessor or unreviewed security drift. Exact body
-- comparisons normalize line endings only; this is not hosted authorization.
do $scope_preflight$
begin
 if exists (select 1 from (values
  ('vetit_moderation.has_scope(uuid,text)','d14b6bd55e8b8f446a6299f9dc4192febcbd8f1389f23b8f12c7b4bff6d03eec'),
  ('vetit_moderation.has_any_scope()','5b0d7de448c7f2b1e0793aae534799d46b49c06a7d5470dee2e7a6966ef48ac3'),
  ('vetit_moderation.require_scope(uuid,text)','2b044e1baa43b21301644dff72d95045e157ddafe45900d6a3a006e6136bf8d5'),
  ('vetit_moderation.is_admin()','8fbbcf75597584a77e4867b774ad6e2f5177333866af67aa5d9b62a6e7864c37'),
  ('vetit_moderation.reviewer_eligible()','3381a752602f1f9dbf32a84534eb28be467301a65b00b83391960c1c8dbbb6e2'),
  ('public.guard_seller_catalog_mutations()','ef62d5ef1ad9def57def2ec065e2ad70e6b8d8bfdcb586f219d9dad009b563f0')
 ) e(signature,body_sha256) left join pg_catalog.pg_proc p on p.oid=pg_catalog.to_regprocedure(e.signature)
 where p.oid is null or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(p.prosrc,E'\r\n',E'\n'),'UTF8')),'hex') is distinct from e.body_sha256) then
  raise exception 'Expected reviewed business-scoped moderation predecessor; stop before provider activation.';
 end if;
end;$scope_preflight$;

create schema vetit_provider_activation;
revoke all on schema vetit_provider_activation from public,anon,authenticated,service_role;
grant usage on schema vetit_provider_activation to authenticated,service_role;

create table vetit_provider_activation.requests(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 location_id uuid not null,
 owner_id uuid not null references public.profiles(id),
 revision text not null check(revision ~ '^[a-f0-9]{64}$'),
 details jsonb not null,
 state text not null default 'pending' check(state in ('pending','approved','rejected')),
 requested_at timestamptz not null default clock_timestamp(),
 decided_at timestamptz,
 reviewer_id uuid references public.profiles(id),
 reason text not null default '' check(length(reason)<=1000),
 foreign key(location_id,business_id) references public.provider_locations(id,business_id),
 check((state='pending' and decided_at is null and reviewer_id is null and reason='') or
       (state in ('approved','rejected') and decided_at is not null and reviewer_id is not null)),
 check(state<>'rejected' or length(trim(reason))>0)
);
create unique index provider_activation_one_pending on vetit_provider_activation.requests(business_id) where state='pending';
create index provider_activation_queue on vetit_provider_activation.requests(state,requested_at,id);
create table vetit_provider_activation.evidence(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references vetit_provider_activation.requests(id),
 revision text not null check(revision ~ '^[a-f0-9]{64}$'),
 check_code text not null check(check_code in ('credentials','location','profile')),
 status text not null check(status in ('passed','failed','uncertain','unavailable')),
 issuer text not null check(issuer ~ '^[a-z0-9_-]{1,80}$'),
 expires_at timestamptz not null,
 recorded_at timestamptz not null default clock_timestamp()
);
create index provider_activation_evidence_latest on vetit_provider_activation.evidence(request_id,check_code,recorded_at desc,id desc);
alter table vetit_provider_activation.requests enable row level security;
alter table vetit_provider_activation.evidence enable row level security;
revoke all on all tables in schema vetit_provider_activation from public,anon,authenticated,service_role;
create trigger activation_evidence_immutable before update or delete on vetit_provider_activation.evidence for each row execute function vetit_moderation.immutable_record();
create function vetit_provider_activation.guard_request() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Provider activation audit is immutable.' using errcode='42501';end if;
 if old.state<>'pending' or new.state not in ('approved','rejected') or (to_jsonb(new)-array['state','decided_at','reviewer_id','reason']) is distinct from (to_jsonb(old)-array['state','decided_at','reviewer_id','reason']) then
  raise exception 'Provider activation audit is immutable.' using errcode='42501';
 end if;
 return new;
end;$$;
create trigger activation_request_immutable before update or delete on vetit_provider_activation.requests for each row execute function vetit_provider_activation.guard_request();

-- Only explicitly consented business-facing fields enter this review.
-- Operational publication flags and timestamps are excluded from this
-- independent revision, so activating the approved snapshot is not an edit.
create function vetit_provider_activation.details(b uuid,l uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('businessId',b,'businessName',bu.display_name,'businessType',bu.business_type,'providerType',p.provider_type,
 'biography',coalesce(p.biography,''),'contactEmail',coalesce(p.contact_email,''),'contactPhone',coalesce(p.contact_phone,''),
 'locationId',loc.id,'addressLine1',coalesce(loc.address_line1,''),'addressLine2',coalesce(loc.address_line2,''),'locality',coalesce(loc.locality,''),
 'city',coalesce(loc.city,''),'stateRegion',coalesce(loc.state_region,''),'postalCode',coalesce(loc.postal_code,''),'countryCode',loc.country_code,
 'latitude',loc.latitude,'longitude',loc.longitude,'timezone',coalesce(loc.timezone,''))
 from public.businesses bu join public.provider_profiles p on p.business_id=bu.id
 join public.provider_locations loc on loc.business_id=bu.id and loc.id=l
 where bu.id=b
$$;
create function vetit_provider_activation.fingerprint(b uuid,l uuid) returns text language sql stable set search_path='' as $$
 select encode(sha256(convert_to(vetit_provider_activation.details(b,l)::text,'UTF8')),'hex')
$$;
create function vetit_provider_activation.owner_ok(b uuid) returns boolean language sql stable set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from auth.users where id=auth.uid())
 and (select count(*) from public.business_memberships where profile_id=auth.uid() and member_role='owner')=1
 and (select count(*) from public.business_memberships where business_id=b and member_role='owner' and membership_status='active')=1
 and exists(select 1 from public.business_memberships where business_id=b and profile_id=auth.uid() and member_role='owner' and membership_status='active')
 and exists(select 1 from public.businesses where id=b and is_active and archived_at is null and country_code='IN')
$$;
create function vetit_provider_activation.blockers(b uuid,l uuid) returns text[] language plpgsql stable set search_path='' as $$
declare reasons text[]:='{}';
begin
 if not exists(select 1 from public.businesses where id=b and is_active and archived_at is null and country_code='IN' and verification_status='verified') then reasons:=array_append(reasons,'BUSINESS_NOT_VERIFIED');end if;
 if not exists(select 1 from public.markets where country_code='IN' and market_status='active' and currency_code='INR') then reasons:=array_append(reasons,'MARKET_UNAVAILABLE');end if;
 if not exists(select 1 from public.provider_profiles where business_id=b and published_status='draft' and credential_verification_status in ('pending','rejected')) then reasons:=array_append(reasons,'PROFILE_REVIEW_REQUIRED');end if;
 if (select count(*) from public.provider_locations where business_id=b)<>1 or not exists(select 1 from public.provider_locations where id=l and business_id=b and is_active and not is_public and country_code='IN' and timezone='Asia/Kolkata' and length(trim(coalesce(city,''))) between 2 and 100 and length(trim(coalesce(state_region,''))) between 2 and 100 and coalesce(postal_code,'') ~ '^[1-9][0-9]{5}$' and (latitude is null)=(longitude is null)) then reasons:=array_append(reasons,'LOCATION_REVIEW_REQUIRED');end if;
 -- Do not silently invalidate an existing service approval or review by
 -- changing the provider's moderation fingerprint underneath it.
 if exists(select 1 from public.listings where business_id=b and kind='service' and archived_at is null and moderation_status in ('submitted','published')) then reasons:=array_append(reasons,'EXISTING_SERVICE_REVIEW_REQUIRED');end if;
 return reasons;
end;$$;
create function vetit_provider_activation.checks(r vetit_provider_activation.requests) returns jsonb language sql stable set search_path='' as $$
 select jsonb_object_agg(code,jsonb_build_object('status',case when e.id is null then 'missing' when e.expires_at<=statement_timestamp() then 'expired' else e.status end,'id',e.id,'expiresAt',e.expires_at))
 from unnest(array['credentials','location','profile']) as t(code)
 left join lateral(select id,status,expires_at from vetit_provider_activation.evidence where request_id=r.id and revision=r.revision and check_code=code order by recorded_at desc,id desc limit 1) e on true
$$;
create function vetit_provider_activation.evidence_passed(r vetit_provider_activation.requests) returns boolean language sql stable set search_path='' as $$
 select not exists(select 1 from jsonb_each(vetit_provider_activation.checks(r)) as e(key,value) where value->>'status'<>'passed')
$$;
create function vetit_provider_activation.case_view(r vetit_provider_activation.requests) returns jsonb language plpgsql stable set search_path='' as $$
declare checks jsonb; current_revision text; reasons text[]; decision_revision text;
begin
 checks:=vetit_provider_activation.checks(r);
 current_revision:=vetit_provider_activation.fingerprint(r.business_id,r.location_id);
 reasons:=case when r.state='pending' then vetit_provider_activation.blockers(r.business_id,r.location_id) else '{}'::text[] end;
 if current_revision is distinct from r.revision then reasons:=array_append(reasons,'DETAILS_CHANGED');end if;
 decision_revision:=encode(sha256(convert_to(jsonb_build_array(r.id,r.state,r.revision,current_revision,reasons,checks)::text,'UTF8')),'hex');
 return jsonb_build_object('requestId',r.id,'state',r.state,'requestedAt',r.requested_at,'decidedAt',r.decided_at,'reason',r.reason,'details',r.details,
 'revision',r.revision,'decisionRevision',decision_revision,'checks',checks,'blockers',to_jsonb(reasons),
 'canApprove',r.state='pending' and cardinality(reasons)=0 and vetit_provider_activation.evidence_passed(r));
end;$$;
create function vetit_provider_activation.owner_view(b uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare p public.provider_profiles%rowtype; l uuid; d jsonb; reasons text[]; rev text; r vetit_provider_activation.requests%rowtype;
begin
 if not vetit_provider_activation.owner_ok(b) then raise exception 'Active sole provider owner required.' using errcode='42501';end if;
 select * into p from public.provider_profiles where business_id=b;
 if not found then return jsonb_build_object('state','setup_required','businessId',b);end if;
 if (select count(*) from public.provider_locations where business_id=b)<>1 then return jsonb_build_object('state','manual_review','businessId',b);end if;
 select id into l from public.provider_locations where business_id=b;
 d:=vetit_provider_activation.details(b,l);rev:=vetit_provider_activation.fingerprint(b,l);
 select * into r from vetit_provider_activation.requests where business_id=b order by requested_at desc,id desc limit 1;
 reasons:=case when p.published_status='published' then '{}'::text[] else vetit_provider_activation.blockers(b,l) end;
 return jsonb_build_object('state','available','businessId',b,'details',d,'revision',rev,'profileStatus',p.published_status,'credentialStatus',p.credential_verification_status,
 'locationPublic',(select is_public from public.provider_locations where id=l),'blockers',to_jsonb(reasons),'canRequest',cardinality(reasons)=0 and p.published_status='draft' and (r.id is null or r.state='rejected'),
 'request',case when r.id is null then null else vetit_provider_activation.case_view(r) end);
end;$$;

create function vetit_provider_activation.read_owner(b uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select vetit_provider_activation.owner_view(b)
$$;
create function vetit_provider_activation.request_activation(b uuid,l uuid,rev text,consent boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snap jsonb; r vetit_provider_activation.requests%rowtype;
begin
 if b is null or l is null or rev is null or rev !~ '^[a-f0-9]{64}$' or consent is distinct from true then raise exception 'Explicit publication consent required.' using errcode='22023';end if;
 if not vetit_provider_activation.owner_ok(b) then raise exception 'Active sole provider owner required.' using errcode='42501';end if;
 perform id from public.profiles where id=auth.uid() for update;
 perform vetit_moderation.lock_subject('seller',b);
 perform profile_id from public.business_memberships where business_id=b and profile_id=auth.uid() and member_role='owner' and membership_status='active' for share;
 if not found then raise exception 'Active sole provider owner required.' using errcode='42501';end if;
 perform id from public.provider_locations where id=l and business_id=b for update;
 snap:=vetit_provider_activation.owner_view(b);
 if snap->>'state'<>'available' or snap#>>'{details,locationId}' is distinct from l::text or snap->>'revision' is distinct from rev then raise exception 'Provider review changed; refresh.' using errcode='40001';end if;
 if not coalesce((snap->>'canRequest')::boolean,false) then raise exception 'Provider activation requirements are incomplete.' using errcode='22023';end if;
 insert into vetit_provider_activation.requests(business_id,location_id,owner_id,revision,details) values(b,l,auth.uid(),rev,snap->'details') returning * into r;
 return vetit_provider_activation.owner_view(b);
end;$$;
create function vetit_provider_activation.require_reviewer() returns void language plpgsql stable set search_path='' as $$
begin if not vetit_moderation.has_any_scope() then raise exception 'Current independent reviewer required.' using errcode='42501';end if;end;$$;
-- Staff projection: display the approval action only if the current business
-- grant includes publication. Owner and evidence-worker projections are unchanged.
create function vetit_provider_activation.reviewer_case_view(r vetit_provider_activation.requests) returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb:=vetit_provider_activation.case_view(r);
begin
 return jsonb_set(result,'{canApprove}',to_jsonb(coalesce((result->>'canApprove')::boolean,false) and vetit_moderation.has_scope(r.business_id,'publish')));
end;$$;
create function vetit_provider_activation.read_queue() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform vetit_provider_activation.require_reviewer();
 select jsonb_build_object('items',coalesce(jsonb_agg(vetit_provider_activation.reviewer_case_view(q.r) order by (q.r).requested_at,(q.r).id) filter(where q.n<=50),'[]'::jsonb),'hasMore',count(*)>50) into result
 from (select r,row_number() over(order by requested_at,id) n from vetit_provider_activation.requests r where state='pending' and vetit_moderation.has_scope(r.business_id,'review') and not exists(select 1 from public.business_memberships m where m.business_id=r.business_id and m.profile_id=auth.uid() and m.membership_status='active') order by requested_at,id limit 51) q;
 return result;
end;$$;
create function vetit_provider_activation.read_case(p_request uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r vetit_provider_activation.requests%rowtype;
begin
 perform vetit_provider_activation.require_reviewer();
 select r0.* into r from vetit_provider_activation.requests r0 where r0.id=p_request and vetit_moderation.has_scope(r0.business_id,'review') and not exists(select 1 from public.business_memberships m where m.business_id=r0.business_id and m.profile_id=auth.uid() and m.membership_status='active');
 if not found then raise exception 'Independent reviewer access required.' using errcode='42501';end if;
 return vetit_provider_activation.reviewer_case_view(r);
end;$$;

-- Only the trusted service role may record checks. No raw credential or
-- identity document, arbitrary client status, or automatic approval.
create function vetit_provider_activation.attest(p_request uuid,p_revision text,p_check text,p_status text,p_issuer text,p_expires timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare r vetit_provider_activation.requests%rowtype;
begin
 if p_check is null or p_check not in ('credentials','location','profile') or p_status is null or p_status not in ('passed','failed','uncertain','unavailable') or p_issuer is null or p_issuer !~ '^[a-z0-9_-]{1,80}$' or p_expires is null or p_expires<=clock_timestamp() or p_expires>clock_timestamp()+interval '24 hours' then raise exception 'Invalid provider evidence.' using errcode='22023';end if;
 select * into r from vetit_provider_activation.requests where id=p_request;
 if not found then raise exception 'Provider request unavailable.' using errcode='42501';end if;
 perform vetit_moderation.lock_subject('seller',r.business_id);
 perform id from public.provider_locations where id=r.location_id and business_id=r.business_id for share;
 select * into r from vetit_provider_activation.requests where id=p_request for update;
 if r.state<>'pending' or r.revision is distinct from p_revision or r.revision is distinct from vetit_provider_activation.fingerprint(r.business_id,r.location_id) then raise exception 'Stale provider evidence.' using errcode='40001';end if;
 insert into vetit_provider_activation.evidence(request_id,revision,check_code,status,issuer,expires_at) values(r.id,r.revision,p_check,p_status,p_issuer,p_expires);
 return vetit_provider_activation.case_view(r);
end;$$;

-- The audit row and current reviewer must exist before public flags can
-- transition. Client-set GUCs alone never authorize release of private data.
create function vetit_provider_activation.approved_transition(b uuid,l uuid) returns boolean language sql stable set search_path='' as $$
 select vetit_moderation.has_scope(b,'publish') and exists(select 1 from vetit_provider_activation.requests r
 where r.business_id=b and (l is null or r.location_id=l) and r.state='approved' and r.reviewer_id=auth.uid()
 and r.decided_at>=statement_timestamp()
 and r.id::text=coalesce(current_setting('vetit.provider_activation_request',true),'')
 and r.revision=vetit_provider_activation.fingerprint(r.business_id,r.location_id)
 and vetit_provider_activation.evidence_passed(r)
 and not exists(select 1 from public.business_memberships m where m.business_id=b and m.profile_id=auth.uid() and m.membership_status='active'))
$$;
create function vetit_provider_activation.publication_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='provider_profiles' then
  -- Safe deactivation is allowed. Public content changes require a new
  -- reviewed snapshot; an old audit or client-set GUC cannot edit it.
  if tg_op='UPDATE' then
   if new.published_status<>'published' and new.credential_verification_status=old.credential_verification_status then return new;end if;
   if new.published_status<>'published' and new.credential_verification_status in ('pending','rejected') then return new;end if;
   if (to_jsonb(old)-'updated_at')=(to_jsonb(new)-'updated_at') then return new;end if;
   if (to_jsonb(old)-array['updated_at','published_status','credential_verification_status']) is distinct from
      (to_jsonb(new)-array['updated_at','published_status','credential_verification_status']) then
    raise exception 'Public provider content requires a new review.' using errcode='42501';
   end if;
  end if;
  if new.published_status='published' or new.credential_verification_status in ('verified','not_required') then
   if tg_op='INSERT' or not vetit_provider_activation.approved_transition(new.business_id,null) then raise exception 'Audited provider activation required.' using errcode='42501';end if;
  end if;
 else
  if new.is_public then
   if tg_op='UPDATE' then
    if to_jsonb(old)=to_jsonb(new) then return new;end if;
    if old.is_public and not new.is_active and (to_jsonb(old)-'is_active')=(to_jsonb(new)-'is_active') then return new;end if;
    if (to_jsonb(old)-'is_public') is distinct from (to_jsonb(new)-'is_public') then raise exception 'Public location content requires a new review.' using errcode='42501';end if;
   end if;
   if tg_op='INSERT' or not vetit_provider_activation.approved_transition(new.business_id,new.id) then raise exception 'Audited location publication required.' using errcode='42501';end if;
  end if;
 end if;
 return new;
end;$$;
create trigger provider_activation_profile_guard before insert or update on public.provider_profiles for each row execute function vetit_provider_activation.publication_guard();
create trigger provider_activation_location_guard before insert or update on public.provider_locations for each row execute function vetit_provider_activation.publication_guard();
-- A suspended or unverified provider must not expose its address, even if
-- the legacy location flag has not yet been cleared. Owners retain access.
alter policy provider_locations_read_public on public.provider_locations using (
 (is_public and is_active and exists(select 1 from public.businesses b where b.id=provider_locations.business_id and b.verification_status='verified' and b.is_active and b.archived_at is null)
  and exists(select 1 from public.provider_profiles p where p.business_id=provider_locations.business_id and p.published_status='published' and p.credential_verification_status in ('verified','not_required')))
 or exists(select 1 from public.business_memberships bm where bm.business_id=provider_locations.business_id and bm.profile_id=(select auth.uid()) and bm.membership_status='active')
);

create function vetit_provider_activation.decide(p_request uuid,p_revision text,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r vetit_provider_activation.requests%rowtype; snap jsonb;
begin
 perform vetit_provider_activation.require_reviewer();
 if p_action is null or p_action not in ('approve','reject') or p_revision is null or p_revision !~ '^[a-f0-9]{64}$' or p_reason is null or length(p_reason)>1000 or (p_action='reject' and length(trim(p_reason))=0) then raise exception 'Invalid provider decision.' using errcode='22023';end if;
 select * into r from vetit_provider_activation.requests where id=p_request;
 if not found then raise exception 'Provider request unavailable.' using errcode='42501';end if;
 perform vetit_moderation.lock_subject('seller',r.business_id);
 -- Lock and recheck the exact business grant, current Auth reviewer metadata,
 -- and reviewer record using the installed moderation scope operation.
 perform vetit_moderation.require_scope(r.business_id,case when p_action='approve' then 'publish' else 'review' end);
 if exists(select 1 from public.business_memberships where business_id=r.business_id and profile_id=auth.uid() and membership_status='active') then raise exception 'Self approval denied.' using errcode='42501';end if;
 perform id from public.provider_locations where id=r.location_id and business_id=r.business_id for update;
 select * into r from vetit_provider_activation.requests where id=p_request for update;
 snap:=vetit_provider_activation.case_view(r);
 if r.state<>'pending' or snap->>'decisionRevision' is distinct from p_revision then raise exception 'Provider review changed; refresh.' using errcode='40001';end if;
 if p_action='approve' and not coalesce((snap->>'canApprove')::boolean,false) then raise exception 'Trusted provider checks have not passed.' using errcode='42501';end if;
 update vetit_provider_activation.requests set state=case when p_action='approve' then 'approved' else 'rejected' end,reviewer_id=auth.uid(),decided_at=clock_timestamp(),reason=trim(p_reason) where id=r.id returning * into r;
 if p_action='approve' then
  perform set_config('vetit.provider_activation_request',r.id::text,true);
  update public.provider_profiles set credential_verification_status='verified',published_status='published',updated_at=now() where business_id=r.business_id;
  update public.provider_locations set is_public=true where id=r.location_id and business_id=r.business_id;
  if not exists(select 1 from public.provider_profiles p join public.provider_locations l on l.business_id=p.business_id where p.business_id=r.business_id and p.published_status='published' and p.credential_verification_status='verified' and l.id=r.location_id and l.is_public and l.is_active) then raise exception 'Provider activation unconfirmed.' using errcode='40001';end if;
 end if;
 return vetit_provider_activation.reviewer_case_view(r);
end;$$;

create function vetit_provider_activation.is_live(b uuid,l uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from vetit_provider_activation.requests r join public.provider_profiles pp on pp.business_id=r.business_id
 join public.provider_locations loc on loc.id=r.location_id and loc.business_id=r.business_id
 join public.businesses bu on bu.id=r.business_id
 where r.business_id=b and r.location_id=l and r.state='approved' and r.revision=vetit_provider_activation.fingerprint(b,l)
 and pp.published_status='published' and pp.credential_verification_status='verified' and loc.is_public and loc.is_active and bu.verification_status='verified' and bu.is_active and bu.archived_at is null)
$$;
create function vetit_provider_activation.service_publication_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='service' and new.moderation_status='published' then
  if tg_op='UPDATE' and old.moderation_status='published' then return new;end if;
  if not vetit_provider_activation.is_live(new.business_id,(select provider_location_id from public.service_offerings where listing_id=new.id)) then raise exception 'Audited provider location activation required.' using errcode='42501';end if;
 end if;
 return new;
end;$$;
create trigger provider_activation_service_guard before insert or update on public.listings for each row execute function vetit_provider_activation.service_publication_guard();

-- Explicit grants only to entry points in the non-exposed schema.
revoke all on all functions in schema vetit_provider_activation from public,anon,authenticated,service_role;
grant execute on function vetit_provider_activation.read_owner(uuid),vetit_provider_activation.request_activation(uuid,uuid,text,boolean),vetit_provider_activation.read_queue(),vetit_provider_activation.read_case(uuid),vetit_provider_activation.decide(uuid,text,text,text) to authenticated;
grant execute on function vetit_provider_activation.attest(uuid,text,text,text,text,timestamptz) to service_role;
create function public.read_provider_activation_v1(p_business uuid) returns jsonb language sql stable security invoker set search_path='' as $$select vetit_provider_activation.read_owner(p_business)$$;
create function public.request_provider_activation_v1(p_business uuid,p_location uuid,p_revision text,p_consent boolean) returns jsonb language sql security invoker set search_path='' as $$select vetit_provider_activation.request_activation(p_business,p_location,p_revision,p_consent)$$;
create function public.read_provider_activation_queue_v1() returns jsonb language sql stable security invoker set search_path='' as $$select vetit_provider_activation.read_queue()$$;
create function public.read_provider_activation_case_v1(p_request uuid) returns jsonb language sql stable security invoker set search_path='' as $$select vetit_provider_activation.read_case(p_request)$$;
create function public.decide_provider_activation_v1(p_request uuid,p_revision text,p_action text,p_reason text) returns jsonb language sql security invoker set search_path='' as $$select vetit_provider_activation.decide(p_request,p_revision,p_action,p_reason)$$;
create function public.attest_provider_activation_v1(p_request uuid,p_revision text,p_check text,p_status text,p_issuer text,p_expires timestamptz) returns jsonb language sql security invoker set search_path='' as $$select vetit_provider_activation.attest(p_request,p_revision,p_check,p_status,p_issuer,p_expires)$$;
revoke all on function public.read_provider_activation_v1(uuid),public.request_provider_activation_v1(uuid,uuid,text,boolean),public.read_provider_activation_queue_v1(),public.read_provider_activation_case_v1(uuid),public.decide_provider_activation_v1(uuid,text,text,text),public.attest_provider_activation_v1(uuid,text,text,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.read_provider_activation_v1(uuid),public.request_provider_activation_v1(uuid,uuid,text,boolean),public.read_provider_activation_queue_v1(),public.read_provider_activation_case_v1(uuid),public.decide_provider_activation_v1(uuid,text,text,text) to authenticated;
grant execute on function public.attest_provider_activation_v1(uuid,text,text,text,text,timestamptz) to service_role;

-- Preserve the earlier service review calculation with one additional gate.
create or replace function vetit_provider_services.review_snapshot(p_business uuid,p_listing uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare l public.listings%rowtype; c vetit_moderation.cases%rowtype; policy uuid; classification text; blockers text[]:='{}'; rev text; can_resume boolean:=false;
begin
 select * into l from public.listings where id=p_listing and business_id=p_business and kind='service' and archived_at is null;
 if not found then return null;end if;
 -- Preserve the last corrections note after the current case has been closed.
 select * into c from vetit_moderation.cases where subject_kind='service' and subject_id=p_listing and business_id=p_business order by is_current desc,created_at desc,id desc limit 1;
 policy:=vetit_moderation.policy_for('service',p_listing);
 select p.classification into classification from vetit_moderation.policies p where id=policy;
 if l.moderation_status='draft' and not coalesce(c.is_current,false) then
  if not exists(select 1 from public.businesses where id=p_business and verification_status='verified') then blockers:=array_append(blockers,'SELLER_NOT_VERIFIED');end if;
  if not vetit_provider_activation.is_live(p_business,(select provider_location_id from public.service_offerings where listing_id=p_listing)) then blockers:=array_append(blockers,'PROVIDER_ACTIVATION_REQUIRED');end if;
  if policy is null then blockers:=array_append(blockers,'POLICY_UNAVAILABLE');elsif classification='prohibited' then blockers:=array_append(blockers,'PROHIBITED');end if;
  if vetit_provider_services.editable_snapshot(p_business,p_listing) is null
     or not exists(select 1 from public.markets where country_code='IN' and market_status='active' and currency_code='INR')
     or not exists(select 1 from public.categories where id=l.category_id and kind in ('service','both') and moderation_status='active')
     or exists(select 1 from public.listing_species s join public.animal_species a on a.id=s.species_id where s.listing_id=l.id and (not a.is_active or (exists(select 1 from public.category_species cs where cs.category_id=l.category_id) and not exists(select 1 from public.category_species cs where cs.category_id=l.category_id and cs.species_id=s.species_id)))) then blockers:=array_append(blockers,'SERVICE_DETAILS_REQUIRED');end if;
  if not exists(select 1 from public.listing_images i join storage.objects o on o.bucket_id='listing-images' and o.name=i.storage_object_path where i.listing_id=l.id and i.visibility_status='visible' and public.seller_image_path_is_canonical(i.storage_object_path,p_business,p_listing))
   or exists(select 1 from public.listing_images i where i.listing_id=l.id and (i.visibility_status<>'visible' or not public.seller_image_path_is_canonical(i.storage_object_path,p_business,p_listing) or not exists(select 1 from storage.objects o where o.bucket_id='listing-images' and o.name=i.storage_object_path))) then blockers:=array_append(blockers,'IMAGES_REQUIRED');end if;
 elsif l.moderation_status='rejected' and c.is_current and c.state='corrections' then
  can_resume:=vetit_provider_services.unscheduled(p_listing);
  if not can_resume then blockers:=array_append(blockers,'SERVICE_DETAILS_REQUIRED');end if;
 end if;
 if (l.moderation_status='draft' and not coalesce(c.is_current,false)) or can_resume then
  rev:=encode(sha256(convert_to(jsonb_build_array(vetit_moderation.fingerprint('service',p_listing),l.moderation_status,policy,c.id,c.version,c.is_current,blockers,can_resume)::text,'UTF8')),'hex');
 end if;
 return jsonb_build_object('listingId',l.id,'title',l.title,'status',l.moderation_status,'revision',rev,'blockers',to_jsonb(blockers),
 'canSubmit',l.moderation_status='draft' and rev is not null and cardinality(blockers)=0,
 'canResume',can_resume,'caseId',c.id,'caseState',c.state,'caseVersion',c.version,'caseCurrent',coalesce(c.is_current,false),'caseReasons',to_jsonb(coalesce(c.reasons,'{}'::text[])),'correction',case when c.state='corrections' then c.correction else '' end);
end;$$;
revoke all on function vetit_provider_services.review_snapshot(uuid,uuid) from public,anon,authenticated,service_role;
commit;
