-- Disposable-only contact directory publication. Not a hosted migration.
begin;
do $guard$ begin
 if current_database()<>'vetit_directory_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback directory database required';end if;
end $guard$;
create schema vetit_directory_publication;
revoke all on schema vetit_directory_publication from public,anon,authenticated;
create role vetit_directory_release_writer nologin noinherit nobypassrls;
create role vetit_directory_public_reader nologin noinherit nobypassrls;
grant usage on schema vetit_directory_publication,vetit_directory_intake,auth to vetit_directory_release_writer;
grant usage on schema vetit_directory_publication to vetit_directory_public_reader;
grant execute on function auth.uid(),auth.jwt(),vetit_directory_intake.is_admin() to vetit_directory_release_writer;
grant select(request_id,actor_id,candidate) on vetit_directory_intake.records to vetit_directory_release_writer;
create policy directory_release_source_read on vetit_directory_intake.records for select to vetit_directory_release_writer
 using(vetit_directory_intake.is_admin());

-- Public data is an explicit snapshot in a separate table. The public reader
-- has no access to intake, claim, business, moderation or appointment tables.
create table vetit_directory_publication.entries(
 public_id uuid primary key default gen_random_uuid(),
 request_id uuid unique not null,
 intake_id uuid unique not null references vetit_directory_intake.records(request_id),
 reviewer_id uuid not null,
 evidence_ref uuid not null,
 checked_on date not null,
 name text not null,
 category text not null check(category in ('veterinary-clinic','animal-hospital','grooming','daycare','boarding','dog-walking','pet-training','livestock-veterinary')),
 city text not null,
 state_region text not null,
 country_code text not null check(country_code='IN'),
 business_phone text,
 website text,
 released_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 check(business_phone is not null or website is not null),
 check(business_phone is null or business_phone ~ '^\+91[1-9][0-9]{9}$'),
 check(expires_at>released_at)
);
-- Conservative cross-batch duplicate gate, not an automatic identity merge.
create unique index contact_directory_identity on vetit_directory_publication.entries(lower(name),lower(city),lower(state_region),category);
create index contact_directory_location on vetit_directory_publication.entries(lower(state_region),lower(city),category,public_id);
create table vetit_directory_publication.withdrawals(
 public_id uuid primary key references vetit_directory_publication.entries(public_id),
 request_id uuid unique not null,
 reviewer_id uuid not null,
 evidence_ref uuid not null,
 reason text not null check(reason in ('owner-request','incorrect-contact','source-rights','privacy','duplicate','stale','other-review')),
 withdrawn_at timestamptz not null default clock_timestamp()
);
alter table vetit_directory_publication.entries enable row level security;
alter table vetit_directory_publication.withdrawals enable row level security;
revoke all on all tables in schema vetit_directory_publication from public,anon,authenticated;
grant select,insert on vetit_directory_publication.entries,vetit_directory_publication.withdrawals to vetit_directory_release_writer;
grant select(public_id,name,category,city,state_region,country_code,business_phone,website,checked_on,expires_at) on vetit_directory_publication.entries to vetit_directory_public_reader;
grant select(public_id) on vetit_directory_publication.withdrawals to vetit_directory_public_reader;
create policy release_staff_read on vetit_directory_publication.entries for select to vetit_directory_release_writer using(vetit_directory_intake.is_admin());
create policy release_staff_insert on vetit_directory_publication.entries for insert to vetit_directory_release_writer with check(vetit_directory_intake.is_admin() and reviewer_id=auth.uid());
create policy withdrawal_staff_read on vetit_directory_publication.withdrawals for select to vetit_directory_release_writer using(vetit_directory_intake.is_admin());
create policy withdrawal_staff_insert on vetit_directory_publication.withdrawals for insert to vetit_directory_release_writer with check(vetit_directory_intake.is_admin() and reviewer_id=auth.uid());
create policy withdrawal_reader on vetit_directory_publication.withdrawals for select to vetit_directory_public_reader using(true);
create policy contact_public_read on vetit_directory_publication.entries for select to vetit_directory_public_reader
 using(expires_at>statement_timestamp() and not exists(select 1 from vetit_directory_publication.withdrawals w where w.public_id=entries.public_id));

create function vetit_directory_publication.staff_receipt(p_public uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('scope','contact-only-release','publicId',e.public_id,'intakeId',e.intake_id,
 'releaseRequestId',e.request_id,'status',case when w.public_id is not null then 'withdrawn' when e.expires_at<=statement_timestamp() then 'expired' else 'released' end,
 'checkedOn',e.checked_on,'expiresAt',e.expires_at,'withdrawnAt',w.withdrawn_at,
 'withdrawalRequestId',w.request_id,'providerVerified',false,'bookingEnabled',false,'feesActivated',false)
 from vetit_directory_publication.entries e left join vetit_directory_publication.withdrawals w using(public_id) where e.public_id=p_public
$$;
create function vetit_directory_publication.release_contact(p_expected_actor uuid,p_request uuid,p_intake uuid,p_evidence uuid,p_checked_on date,p_source_rights boolean,p_contact_current boolean,p_public_contact boolean,p_removal_ready boolean,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare e vetit_directory_publication.entries%rowtype; c jsonb; source_actor uuid;
begin
 if not vetit_directory_intake.is_admin() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_request is null or p_intake is null or p_evidence is null or p_checked_on is null or p_source_rights is distinct from true or p_contact_current is distinct from true
 or p_public_contact is distinct from true or p_removal_ready is distinct from true or p_confirmed is distinct from true then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-release:'||p_intake::text,0));
 select * into e from vetit_directory_publication.entries where request_id=p_request;
 if found then
  if e.intake_id is distinct from p_intake or e.reviewer_id is distinct from auth.uid() or e.evidence_ref is distinct from p_evidence or e.checked_on is distinct from p_checked_on then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_publication.staff_receipt(e.public_id));
 end if;
 if p_checked_on>current_date or p_checked_on<current_date-7 then return jsonb_build_object('state','invalid_request');end if;
 select actor_id,candidate into source_actor,c from vetit_directory_intake.records where request_id=p_intake;
 if not found or source_actor=auth.uid() then return jsonb_build_object('state','restricted');end if;
 if c->>'sourceType' not in ('business-website','business-provided','licensed-feed') or c->>'reuseBasis' not in ('business-authorised','license-reviewed')
 or (c->>'businessPhone' is null and c->>'website' is null) or p_checked_on<(c->>'checkedOn')::date then return jsonb_build_object('state','invalid_request');end if;
 insert into vetit_directory_publication.entries(request_id,intake_id,reviewer_id,evidence_ref,checked_on,name,category,city,state_region,country_code,business_phone,website,expires_at)
 values(p_request,p_intake,auth.uid(),p_evidence,p_checked_on,c->>'name',c->>'category',c->>'city',c->>'state',c->>'countryCode',c->>'businessPhone',c->>'website',clock_timestamp()+interval '90 days')
 on conflict do nothing returning * into e;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_publication.staff_receipt(e.public_id));
end $$;
-- Any authorized staff member can immediately suppress an entry on a documented
-- correction/takedown request. No update/delete or silent restoration.
create function vetit_directory_publication.withdraw_contact(p_expected_actor uuid,p_request uuid,p_public uuid,p_reason text,p_evidence uuid,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare w vetit_directory_publication.withdrawals%rowtype; intake uuid;
begin
 if not vetit_directory_intake.is_admin() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_request is null or p_public is null or p_evidence is null or p_reason is null or p_reason not in ('owner-request','incorrect-contact','source-rights','privacy','duplicate','stale','other-review')
 or p_confirmed is distinct from true then return jsonb_build_object('state','invalid_request');end if;
 select intake_id into intake from vetit_directory_publication.entries where public_id=p_public;
 if not found then return jsonb_build_object('state','restricted');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-release:'||intake::text,0));
 select * into w from vetit_directory_publication.withdrawals where public_id=p_public;
 if found then
  if w.request_id is distinct from p_request or w.reviewer_id is distinct from auth.uid() or w.reason is distinct from p_reason or w.evidence_ref is distinct from p_evidence then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_publication.staff_receipt(p_public));
 end if;
 insert into vetit_directory_publication.withdrawals(public_id,request_id,reviewer_id,reason,evidence_ref)
 values(p_public,p_request,auth.uid(),p_reason,p_evidence) on conflict do nothing returning * into w;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_publication.staff_receipt(p_public));
end $$;
create function vetit_directory_publication.read_release(p_public uuid) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare item jsonb;
begin
 if not vetit_directory_intake.is_admin() then return jsonb_build_object('state','restricted');end if;
 item:=vetit_directory_publication.staff_receipt(p_public);
 if item is null then return jsonb_build_object('state','not_found');end if;
 return jsonb_build_object('state','available','item',item);
end $$;
-- Exact location and optional exact category; bounded, cursor-based public read.
-- This is contact discovery, not a listing ID or appointment availability API.
create function vetit_directory_publication.search_contacts(p_state text,p_city text,p_category text,p_after uuid,p_limit integer) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare items jsonb; more boolean;
begin
 if p_state is null or p_city is null or length(btrim(p_state)) not between 1 and 100 or length(btrim(p_city)) not between 1 and 100
 or p_state ~ '[[:cntrl:]]' or p_city ~ '[[:cntrl:]]' or p_limit is null or p_limit not between 1 and 20
 or (p_category is not null and p_category not in ('veterinary-clinic','animal-hospital','grooming','daycare','boarding','dog-walking','pet-training','livestock-veterinary'))
 then return jsonb_build_object('state','invalid_request');end if;
 with page as (
  select public_id,name,category,city,state_region,country_code,business_phone,website,checked_on
  from vetit_directory_publication.entries
  where lower(state_region)=lower(btrim(p_state)) and lower(city)=lower(btrim(p_city)) and (p_category is null or category=p_category)
   and (p_after is null or public_id>p_after)
  order by public_id limit (p_limit+1)
 ), numbered as (select *,row_number() over(order by public_id) as rn from page)
 select coalesce(jsonb_agg(jsonb_build_object('directoryId',public_id,'name',name,'category',category,'city',city,'state',state_region,'countryCode',country_code,'businessPhone',business_phone,'website',website,'checkedOn',checked_on,'kind','contact-only','providerVerified',false,'bookingEnabled',false) order by public_id) filter(where rn<=p_limit),'[]'::jsonb),count(*)>p_limit
 into items,more from numbered;
 return jsonb_build_object('state','available','items',items,'hasMore',more);
end $$;
revoke all on all functions in schema vetit_directory_publication from public,anon,authenticated;
grant execute on function vetit_directory_publication.staff_receipt(uuid) to vetit_directory_release_writer;
grant create on schema vetit_directory_publication to vetit_directory_release_writer,vetit_directory_public_reader;
alter function vetit_directory_publication.release_contact(uuid,uuid,uuid,uuid,date,boolean,boolean,boolean,boolean,boolean) owner to vetit_directory_release_writer;
alter function vetit_directory_publication.withdraw_contact(uuid,uuid,uuid,text,uuid,boolean) owner to vetit_directory_release_writer;
alter function vetit_directory_publication.read_release(uuid) owner to vetit_directory_release_writer;
alter function vetit_directory_publication.search_contacts(text,text,text,uuid,integer) owner to vetit_directory_public_reader;
revoke create on schema vetit_directory_publication from vetit_directory_release_writer,vetit_directory_public_reader;
grant usage on schema vetit_directory_publication to anon,authenticated;
grant execute on function vetit_directory_publication.release_contact(uuid,uuid,uuid,uuid,date,boolean,boolean,boolean,boolean,boolean),vetit_directory_publication.withdraw_contact(uuid,uuid,uuid,text,uuid,boolean),vetit_directory_publication.read_release(uuid) to authenticated;
grant execute on function vetit_directory_publication.search_contacts(text,text,text,uuid,integer) to anon,authenticated;
create function public.vetit_admin_release_directory_contact(p_expected_actor uuid,p_request uuid,p_intake uuid,p_evidence uuid,p_checked_on date,p_source_rights boolean,p_contact_current boolean,p_public_contact boolean,p_removal_ready boolean,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_publication.release_contact(p_expected_actor,p_request,p_intake,p_evidence,p_checked_on,p_source_rights,p_contact_current,p_public_contact,p_removal_ready,p_confirmed)$$;
create function public.vetit_admin_withdraw_directory_contact(p_expected_actor uuid,p_request uuid,p_public uuid,p_reason text,p_evidence uuid,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_publication.withdraw_contact(p_expected_actor,p_request,p_public,p_reason,p_evidence,p_confirmed)$$;
create function public.vetit_admin_directory_contact_release(p_public uuid) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_publication.read_release(p_public)$$;
create function public.vetit_directory_contact_search(p_state text,p_city text,p_category text,p_after uuid,p_limit integer) returns jsonb
 language sql stable security invoker set search_path='' as $$select vetit_directory_publication.search_contacts(p_state,p_city,p_category,p_after,p_limit)$$;
revoke all on function public.vetit_admin_release_directory_contact(uuid,uuid,uuid,uuid,date,boolean,boolean,boolean,boolean,boolean),public.vetit_admin_withdraw_directory_contact(uuid,uuid,uuid,text,uuid,boolean),public.vetit_admin_directory_contact_release(uuid),public.vetit_directory_contact_search(text,text,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.vetit_admin_release_directory_contact(uuid,uuid,uuid,uuid,date,boolean,boolean,boolean,boolean,boolean),public.vetit_admin_withdraw_directory_contact(uuid,uuid,uuid,text,uuid,boolean),public.vetit_admin_directory_contact_release(uuid) to authenticated;
grant execute on function public.vetit_directory_contact_search(text,text,text,uuid,integer) to anon,authenticated;
commit;
