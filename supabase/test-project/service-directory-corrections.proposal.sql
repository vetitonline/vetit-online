-- Disposable-only directory correction requests. Not a hosted migration.
begin;
do $guard$ begin
 if current_database()<>'vetit_directory_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback directory database required';end if;
end $guard$;
create schema vetit_directory_corrections;
revoke all on schema vetit_directory_corrections from public,anon,authenticated;
create role vetit_directory_correction_writer nologin noinherit nobypassrls;
grant usage on schema auth,vetit_directory_intake,vetit_directory_publication,vetit_directory_corrections to vetit_directory_correction_writer;
grant execute on function auth.uid(),auth.jwt(),vetit_directory_intake.is_admin() to vetit_directory_correction_writer;
grant select(public_id) on vetit_directory_publication.entries,vetit_directory_publication.withdrawals to vetit_directory_correction_writer;
create policy correction_entry_id_read on vetit_directory_publication.entries for select to vetit_directory_correction_writer using(auth.uid() is not null);
create policy correction_withdrawal_id_read on vetit_directory_publication.withdrawals for select to vetit_directory_correction_writer using(vetit_directory_intake.is_admin());

create table vetit_directory_corrections.requests(
 request_id uuid primary key, public_id uuid not null references vetit_directory_publication.entries(public_id),
 requester_id uuid not null, request_type text not null check(request_type in ('correct','remove')),
 reason text not null check(reason in ('incorrect-contact','incorrect-details','privacy','owner-request','source-rights','duplicate','stale')),
 submitted_at timestamptz not null default clock_timestamp()
);
create index correction_requester_recent on vetit_directory_corrections.requests(requester_id,submitted_at);
create index correction_queue on vetit_directory_corrections.requests(submitted_at,request_id);
create table vetit_directory_corrections.resolutions(
 request_id uuid primary key references vetit_directory_corrections.requests(request_id),
 decision_id uuid unique not null, reviewer_id uuid not null, evidence_ref uuid not null,
 outcome text not null check(outcome in ('withdrawn','no-change')),
 resolved_at timestamptz not null default clock_timestamp()
);
alter table vetit_directory_corrections.requests enable row level security;
alter table vetit_directory_corrections.resolutions enable row level security;
revoke all on all tables in schema vetit_directory_corrections from public,anon,authenticated;
grant select,insert on vetit_directory_corrections.requests,vetit_directory_corrections.resolutions to vetit_directory_correction_writer;
create policy correction_request_read on vetit_directory_corrections.requests for select to vetit_directory_correction_writer using(requester_id=auth.uid() or vetit_directory_intake.is_admin());
create policy correction_request_insert on vetit_directory_corrections.requests for insert to vetit_directory_correction_writer with check(requester_id=auth.uid());
create policy correction_resolution_read on vetit_directory_corrections.resolutions for select to vetit_directory_correction_writer
 using(vetit_directory_intake.is_admin() or exists(select 1 from vetit_directory_corrections.requests r where r.request_id=resolutions.request_id and r.requester_id=auth.uid()));
create policy correction_resolution_insert on vetit_directory_corrections.resolutions for insert to vetit_directory_correction_writer
 with check(vetit_directory_intake.is_admin() and reviewer_id=auth.uid() and exists(select 1 from vetit_directory_corrections.requests r where r.request_id=resolutions.request_id and r.requester_id<>auth.uid()));

create function vetit_directory_corrections.receipt(p_request uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('scope','private-directory-correction','requestId',r.request_id,'directoryId',r.public_id,
 'requestType',r.request_type,'reason',r.reason,'status',coalesce(d.outcome,'pending'),
 'submittedAt',r.submitted_at,'resolvedAt',d.resolved_at,'publicationChangedByRequest',false,'providerVerified',false,'bookingEnabled',false)
 from vetit_directory_corrections.requests r left join vetit_directory_corrections.resolutions d using(request_id) where r.request_id=p_request
$$;
create function vetit_directory_corrections.submit_request(p_expected_actor uuid,p_request uuid,p_public uuid,p_type text,p_reason text,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare actor uuid:=auth.uid(); r vetit_directory_corrections.requests%rowtype;
begin
 if actor is null or p_expected_actor is distinct from actor then return jsonb_build_object('state','restricted');end if;
 if p_request is null or p_public is null or p_type is null or p_type not in ('correct','remove') or p_reason is null
 or p_reason not in ('incorrect-contact','incorrect-details','privacy','owner-request','source-rights','duplicate','stale')
 or p_confirmed is distinct from true then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-correction:'||actor::text,0));
 select * into r from vetit_directory_corrections.requests where request_id=p_request;
 if found then
  if r.requester_id is distinct from actor or r.public_id is distinct from p_public or r.request_type is distinct from p_type or r.reason is distinct from p_reason then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_corrections.receipt(p_request));
 end if;
 if not exists(select 1 from vetit_directory_publication.entries where public_id=p_public) then return jsonb_build_object('state','restricted');end if;
 if exists(select 1 from vetit_directory_corrections.requests q where q.requester_id=actor and q.public_id=p_public and not exists(select 1 from vetit_directory_corrections.resolutions d where d.request_id=q.request_id))
 then return jsonb_build_object('state','duplicate_pending');end if;
 if (select count(*) from vetit_directory_corrections.requests q where q.requester_id=actor and q.submitted_at>=clock_timestamp()-interval '24 hours')>=5
 then return jsonb_build_object('state','rate_limited');end if;
 insert into vetit_directory_corrections.requests(request_id,public_id,requester_id,request_type,reason) values(p_request,p_public,actor,p_type,p_reason)
 on conflict do nothing returning * into r;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_corrections.receipt(p_request));
end $$;
create function vetit_directory_corrections.read_request(p_request uuid) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare item jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 item:=vetit_directory_corrections.receipt(p_request);
 if item is null then return jsonb_build_object('state','restricted');end if;
 return jsonb_build_object('state','available','item',item);
end $$;
create function vetit_directory_corrections.resolve_request(p_expected_actor uuid,p_request uuid,p_decision uuid,p_evidence uuid,p_outcome text,p_reviewed boolean,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_directory_corrections.requests%rowtype; d vetit_directory_corrections.resolutions%rowtype;
begin
 if not vetit_directory_intake.is_admin() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_request is null or p_decision is null or p_evidence is null or p_outcome is null or p_outcome not in ('withdrawn','no-change') or p_reviewed is distinct from true or p_confirmed is distinct from true then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-correction-decision:'||p_request::text,0));
 select * into r from vetit_directory_corrections.requests where request_id=p_request;
 if not found or r.requester_id=auth.uid() then return jsonb_build_object('state','restricted');end if;
 select * into d from vetit_directory_corrections.resolutions where request_id=p_request;
 if found then
  if d.decision_id is distinct from p_decision or d.reviewer_id is distinct from auth.uid() or d.evidence_ref is distinct from p_evidence or d.outcome is distinct from p_outcome then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_corrections.receipt(p_request));
 end if;
 if p_outcome='withdrawn' and not exists(select 1 from vetit_directory_publication.withdrawals where public_id=r.public_id) then return jsonb_build_object('state','withdrawal_required');end if;
 insert into vetit_directory_corrections.resolutions(request_id,decision_id,reviewer_id,evidence_ref,outcome) values(p_request,p_decision,auth.uid(),p_evidence,p_outcome)
 on conflict do nothing returning * into d;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_corrections.receipt(p_request));
end $$;
create function vetit_directory_corrections.pending_queue(p_after_at timestamptz,p_after_id uuid,p_limit integer) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare items jsonb; more boolean;
begin
 if not vetit_directory_intake.is_admin() then return jsonb_build_object('state','restricted');end if;
 if p_limit is null or p_limit not between 1 and 20 or (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with page as (
  select r.request_id,r.submitted_at from vetit_directory_corrections.requests r
  where not exists(select 1 from vetit_directory_corrections.resolutions d where d.request_id=r.request_id)
  and (p_after_at is null or (r.submitted_at,r.request_id)>(p_after_at,p_after_id))
  order by r.submitted_at,r.request_id limit (p_limit+1)
 ), numbered as (select *,row_number() over(order by submitted_at,request_id) rn from page)
 select coalesce(jsonb_agg(vetit_directory_corrections.receipt(request_id) order by submitted_at,request_id) filter(where rn<=p_limit),'[]'::jsonb),count(*)>p_limit into items,more from numbered;
 return jsonb_build_object('state','available','items',items,'hasMore',more);
end $$;
revoke all on all functions in schema vetit_directory_corrections from public,anon,authenticated;
grant execute on function vetit_directory_corrections.receipt(uuid) to vetit_directory_correction_writer;
grant create on schema vetit_directory_corrections to vetit_directory_correction_writer;
alter function vetit_directory_corrections.submit_request(uuid,uuid,uuid,text,text,boolean) owner to vetit_directory_correction_writer;
alter function vetit_directory_corrections.read_request(uuid) owner to vetit_directory_correction_writer;
alter function vetit_directory_corrections.resolve_request(uuid,uuid,uuid,uuid,text,boolean,boolean) owner to vetit_directory_correction_writer;
alter function vetit_directory_corrections.pending_queue(timestamptz,uuid,integer) owner to vetit_directory_correction_writer;
revoke create on schema vetit_directory_corrections from vetit_directory_correction_writer;
grant usage on schema vetit_directory_corrections to authenticated;
grant execute on function vetit_directory_corrections.submit_request(uuid,uuid,uuid,text,text,boolean),vetit_directory_corrections.read_request(uuid),vetit_directory_corrections.resolve_request(uuid,uuid,uuid,uuid,text,boolean,boolean),vetit_directory_corrections.pending_queue(timestamptz,uuid,integer) to authenticated;
create function public.vetit_submit_directory_correction(p_expected_actor uuid,p_request uuid,p_public uuid,p_type text,p_reason text,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_corrections.submit_request(p_expected_actor,p_request,p_public,p_type,p_reason,p_confirmed)$$;
create function public.vetit_directory_correction(p_request uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$select vetit_directory_corrections.read_request(p_request)$$;
create function public.vetit_admin_resolve_directory_correction(p_expected_actor uuid,p_request uuid,p_decision uuid,p_evidence uuid,p_outcome text,p_reviewed boolean,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_corrections.resolve_request(p_expected_actor,p_request,p_decision,p_evidence,p_outcome,p_reviewed,p_confirmed)$$;
create function public.vetit_admin_pending_directory_corrections(p_after_at timestamptz,p_after_id uuid,p_limit integer) returns jsonb
 language sql stable security invoker set search_path='' as $$select vetit_directory_corrections.pending_queue(p_after_at,p_after_id,p_limit)$$;
revoke all on function public.vetit_submit_directory_correction(uuid,uuid,uuid,text,text,boolean),public.vetit_directory_correction(uuid),public.vetit_admin_resolve_directory_correction(uuid,uuid,uuid,uuid,text,boolean,boolean),public.vetit_admin_pending_directory_corrections(timestamptz,uuid,integer) from public,anon,authenticated;
grant execute on function public.vetit_submit_directory_correction(uuid,uuid,uuid,text,text,boolean),public.vetit_directory_correction(uuid),public.vetit_admin_resolve_directory_correction(uuid,uuid,uuid,uuid,text,boolean,boolean),public.vetit_admin_pending_directory_corrections(timestamptz,uuid,integer) to authenticated;
commit;
