-- Disposable-only voluntary provider interest, separate from ownership review.
begin;
do $guard$ begin
 if current_database()<>'vetit_directory_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback directory database required';end if;
end $guard$;
create schema vetit_directory_interest;
revoke all on schema vetit_directory_interest from public,anon,authenticated;
create role vetit_directory_interest_writer nologin noinherit nobypassrls;
grant usage on schema auth,vetit_directory_intake,vetit_directory_publication,vetit_directory_claims,vetit_directory_interest to vetit_directory_interest_writer;
grant execute on function auth.uid(),auth.jwt(),vetit_directory_intake.is_admin() to vetit_directory_interest_writer;
grant select(public_id,intake_id,expires_at) on vetit_directory_publication.entries to vetit_directory_interest_writer;
grant select(public_id) on vetit_directory_publication.withdrawals to vetit_directory_interest_writer;
grant select(claim_id,intake_id,claimant_id,business_id,expires_at) on vetit_directory_claims.offers to vetit_directory_interest_writer;
grant select(claim_id) on vetit_directory_claims.decisions to vetit_directory_interest_writer;
create policy interest_public_reference on vetit_directory_publication.entries for select to vetit_directory_interest_writer using(auth.uid() is not null);
create policy interest_withdrawal_lookup on vetit_directory_publication.withdrawals for select to vetit_directory_interest_writer using(auth.uid() is not null);
create policy interest_staff_offer_lookup on vetit_directory_claims.offers for select to vetit_directory_interest_writer using(vetit_directory_intake.is_admin());
create policy interest_staff_decision_lookup on vetit_directory_claims.decisions for select to vetit_directory_interest_writer using(vetit_directory_intake.is_admin());

create table vetit_directory_interest.requests(
 request_id uuid primary key,
 public_id uuid not null references vetit_directory_publication.entries(public_id),
 requester_id uuid not null,
 submitted_at timestamptz not null default clock_timestamp()
);
create index interest_requester_recent on vetit_directory_interest.requests(requester_id,submitted_at);
create index interest_queue_order on vetit_directory_interest.requests(submitted_at,request_id);
create table vetit_directory_interest.dispositions(
 request_id uuid primary key references vetit_directory_interest.requests(request_id),
 decision_id uuid unique not null,
 reviewer_id uuid not null,
 evidence_ref uuid,
 outcome text not null check(outcome in ('claim-linked','closed')),
 reason text not null check(reason in ('claim-coordinated','not-interested','duplicate','unable-to-confirm','withdrawn','not-eligible','requester-withdrew')),
 claim_id uuid unique references vetit_directory_claims.offers(claim_id),
 resolved_at timestamptz not null default clock_timestamp(),
 check((reason='requester-withdrew' and evidence_ref is null) or (reason<>'requester-withdrew' and evidence_ref is not null)),
 check((outcome='claim-linked' and claim_id is not null and reason='claim-coordinated') or (outcome='closed' and claim_id is null and reason<>'claim-coordinated'))
);
alter table vetit_directory_interest.requests enable row level security;
alter table vetit_directory_interest.dispositions enable row level security;
revoke all on all tables in schema vetit_directory_interest from public,anon,authenticated;
grant select,insert on vetit_directory_interest.requests,vetit_directory_interest.dispositions to vetit_directory_interest_writer;
create policy interest_request_read on vetit_directory_interest.requests for select to vetit_directory_interest_writer using(requester_id=auth.uid() or vetit_directory_intake.is_admin());
create policy interest_request_insert on vetit_directory_interest.requests for insert to vetit_directory_interest_writer with check(requester_id=auth.uid());
create policy interest_disposition_read on vetit_directory_interest.dispositions for select to vetit_directory_interest_writer
 using(vetit_directory_intake.is_admin() or exists(select 1 from vetit_directory_interest.requests r where r.request_id=dispositions.request_id and r.requester_id=auth.uid()));
create policy interest_disposition_insert on vetit_directory_interest.dispositions for insert to vetit_directory_interest_writer
 with check(reviewer_id=auth.uid() and (
 (reason='requester-withdrew' and outcome='closed' and evidence_ref is null and exists(select 1 from vetit_directory_interest.requests r where r.request_id=dispositions.request_id and r.requester_id=auth.uid()))
 or (reason<>'requester-withdrew' and vetit_directory_intake.is_admin() and exists(select 1 from vetit_directory_interest.requests r where r.request_id=dispositions.request_id and r.requester_id<>auth.uid()))));
create function vetit_directory_interest.receipt(p_request uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('scope','private-provider-interest','requestId',r.request_id,'directoryId',r.public_id,
 'status',coalesce(d.outcome,'pending'),'reason',d.reason,'claimId',d.claim_id,'submittedAt',r.submitted_at,'resolvedAt',d.resolved_at,
 'ownershipVerified',false,'providerVerified',false,'bookingEnabled',false,'feesActivated',false)
 from vetit_directory_interest.requests r left join vetit_directory_interest.dispositions d using(request_id) where r.request_id=p_request
$$;
-- Authentication is enough to ask for help. Seller registration and legitimate
-- ownership must be established separately before an actual claim can be offered.
create function vetit_directory_interest.submit(p_expected_actor uuid,p_request uuid,p_public uuid,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare actor uuid:=auth.uid(); r vetit_directory_interest.requests%rowtype;
begin
 if actor is null or p_expected_actor is distinct from actor then return jsonb_build_object('state','restricted');end if;
 if p_request is null or p_public is null or p_confirmed is distinct from true then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-interest:'||actor::text,0));
 select * into r from vetit_directory_interest.requests where request_id=p_request;
 if found then
  if r.requester_id is distinct from actor or r.public_id is distinct from p_public then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_interest.receipt(p_request));
 end if;
 if not exists(select 1 from vetit_directory_publication.entries e where e.public_id=p_public and e.expires_at>clock_timestamp()
  and not exists(select 1 from vetit_directory_publication.withdrawals w where w.public_id=e.public_id)) then return jsonb_build_object('state','restricted');end if;
 if exists(select 1 from vetit_directory_interest.requests q left join vetit_directory_interest.dispositions d using(request_id)
  where q.requester_id=actor and q.public_id=p_public and (d.request_id is null or d.outcome='claim-linked')) then return jsonb_build_object('state','duplicate_pending');end if;
 if (select count(*) from vetit_directory_interest.requests q where q.requester_id=actor and q.submitted_at>=clock_timestamp()-interval '24 hours')>=5
 then return jsonb_build_object('state','rate_limited');end if;
 insert into vetit_directory_interest.requests(request_id,public_id,requester_id) values(p_request,p_public,actor) on conflict do nothing returning * into r;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_interest.receipt(p_request));
end $$;
create function vetit_directory_interest.read_request(p_request uuid) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare item jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 item:=vetit_directory_interest.receipt(p_request);
 if item is null then return jsonb_build_object('state','restricted');end if;
 return jsonb_build_object('state','available','item',item);
end $$;
-- Requester may opt out of pending interest without staff or evidence; a
-- linked claim has its own separate process and cannot be revoked here.
create function vetit_directory_interest.withdraw(p_expected_actor uuid,p_request uuid,p_decision uuid,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_directory_interest.requests%rowtype; d vetit_directory_interest.dispositions%rowtype;
begin
 if auth.uid() is null or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_request is null or p_decision is null or p_confirmed is distinct from true then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-interest-decision:'||p_request::text,0));
 select * into r from vetit_directory_interest.requests where request_id=p_request;
 if not found or r.requester_id<>auth.uid() then return jsonb_build_object('state','restricted');end if;
 select * into d from vetit_directory_interest.dispositions where request_id=p_request;
 if found then
  if d.decision_id is distinct from p_decision or d.reviewer_id is distinct from auth.uid() or d.reason<>'requester-withdrew' then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_interest.receipt(p_request));
 end if;
 insert into vetit_directory_interest.dispositions(request_id,decision_id,reviewer_id,evidence_ref,outcome,reason,claim_id)
 values(p_request,p_decision,auth.uid(),null,'closed','requester-withdrew',null) on conflict do nothing returning * into d;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_interest.receipt(p_request));
end $$;
-- Staff queue includes only internal requester/intake references needed to
-- issue an independent existing claim, never contact data or private research.
create function vetit_directory_interest.pending_queue(p_after_at timestamptz,p_after_id uuid,p_limit integer) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare items jsonb; more boolean;
begin
 if not vetit_directory_intake.is_admin() then return jsonb_build_object('state','restricted');end if;
 if p_limit is null or p_limit not between 1 and 20 or (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request');end if;
 with page as (
  select r.request_id,r.submitted_at,r.requester_id,e.intake_id from vetit_directory_interest.requests r
  join vetit_directory_publication.entries e on e.public_id=r.public_id
  where not exists(select 1 from vetit_directory_interest.dispositions d where d.request_id=r.request_id)
  and (p_after_at is null or (r.submitted_at,r.request_id)>(p_after_at,p_after_id))
  order by r.submitted_at,r.request_id limit (p_limit+1)
 ), numbered as (select *,row_number() over(order by submitted_at,request_id) rn from page)
 select coalesce(jsonb_agg(vetit_directory_interest.receipt(request_id)||jsonb_build_object('requesterId',requester_id,'intakeId',intake_id) order by submitted_at,request_id)
  filter(where rn<=p_limit),'[]'::jsonb),count(*)>p_limit into items,more from numbered;
 return jsonb_build_object('state','available','items',items,'hasMore',more);
end $$;
create function vetit_directory_interest.resolve(p_expected_actor uuid,p_request uuid,p_decision uuid,p_evidence uuid,p_outcome text,p_reason text,p_claim uuid,p_reviewed boolean,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_directory_interest.requests%rowtype; d vetit_directory_interest.dispositions%rowtype; intake uuid;
begin
 if not vetit_directory_intake.is_admin() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_request is null or p_decision is null or p_evidence is null or p_reviewed is distinct from true or p_confirmed is distinct from true
 or p_outcome is null or p_reason is null or not ((p_outcome='claim-linked' and p_reason='claim-coordinated' and p_claim is not null)
 or (p_outcome='closed' and p_claim is null and p_reason in ('not-interested','duplicate','unable-to-confirm','withdrawn','not-eligible'))) then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-interest-decision:'||p_request::text,0));
 select * into r from vetit_directory_interest.requests where request_id=p_request;
 if not found or r.requester_id=auth.uid() then return jsonb_build_object('state','restricted');end if;
 select * into d from vetit_directory_interest.dispositions where request_id=p_request;
 if found then
  if d.decision_id is distinct from p_decision or d.reviewer_id is distinct from auth.uid() or d.evidence_ref is distinct from p_evidence
  or d.outcome is distinct from p_outcome or d.reason is distinct from p_reason or d.claim_id is distinct from p_claim then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_interest.receipt(p_request));
 end if;
 if p_outcome='claim-linked' then
  select intake_id into intake from vetit_directory_publication.entries where public_id=r.public_id;
  -- Same requester and same original research record; an already-issued,
  -- unexpired, undecided offer is required. Use the existing claim RPC for
  -- ownership membership and subsequent acceptance/independent review.
  perform pg_advisory_xact_lock(hashtextextended('vetit-directory-claim:'||intake::text,0));
  if not exists(select 1 from vetit_directory_claims.offers o where o.claim_id=p_claim and o.intake_id=intake and o.claimant_id=r.requester_id
   and o.expires_at>clock_timestamp() and not exists(select 1 from vetit_directory_claims.decisions dd where dd.claim_id=o.claim_id))
   then return jsonb_build_object('state','claim_required');end if;
 end if;
 insert into vetit_directory_interest.dispositions(request_id,decision_id,reviewer_id,evidence_ref,outcome,reason,claim_id)
 values(p_request,p_decision,auth.uid(),p_evidence,p_outcome,p_reason,p_claim) on conflict do nothing returning * into d;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_interest.receipt(p_request));
end $$;
revoke all on all functions in schema vetit_directory_interest from public,anon,authenticated;
grant execute on function vetit_directory_interest.receipt(uuid) to vetit_directory_interest_writer;
grant create on schema vetit_directory_interest to vetit_directory_interest_writer;
alter function vetit_directory_interest.submit(uuid,uuid,uuid,boolean) owner to vetit_directory_interest_writer;
alter function vetit_directory_interest.withdraw(uuid,uuid,uuid,boolean) owner to vetit_directory_interest_writer;
alter function vetit_directory_interest.read_request(uuid) owner to vetit_directory_interest_writer;
alter function vetit_directory_interest.pending_queue(timestamptz,uuid,integer) owner to vetit_directory_interest_writer;
alter function vetit_directory_interest.resolve(uuid,uuid,uuid,uuid,text,text,uuid,boolean,boolean) owner to vetit_directory_interest_writer;
revoke create on schema vetit_directory_interest from vetit_directory_interest_writer;
grant usage on schema vetit_directory_interest to authenticated;
grant execute on function vetit_directory_interest.withdraw(uuid,uuid,uuid,boolean),vetit_directory_interest.submit(uuid,uuid,uuid,boolean),vetit_directory_interest.read_request(uuid),vetit_directory_interest.pending_queue(timestamptz,uuid,integer),vetit_directory_interest.resolve(uuid,uuid,uuid,uuid,text,text,uuid,boolean,boolean) to authenticated;
create function public.vetit_submit_directory_interest(p_expected_actor uuid,p_request uuid,p_public uuid,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_interest.submit(p_expected_actor,p_request,p_public,p_confirmed)$$;
create function public.vetit_withdraw_directory_interest(p_expected_actor uuid,p_request uuid,p_decision uuid,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_interest.withdraw(p_expected_actor,p_request,p_decision,p_confirmed)$$;
create function public.vetit_directory_interest(p_request uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$select vetit_directory_interest.read_request(p_request)$$;
create function public.vetit_admin_pending_directory_interest(p_after_at timestamptz,p_after_id uuid,p_limit integer) returns jsonb
 language sql stable security invoker set search_path='' as $$select vetit_directory_interest.pending_queue(p_after_at,p_after_id,p_limit)$$;
create function public.vetit_admin_resolve_directory_interest(p_expected_actor uuid,p_request uuid,p_decision uuid,p_evidence uuid,p_outcome text,p_reason text,p_claim uuid,p_reviewed boolean,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_interest.resolve(p_expected_actor,p_request,p_decision,p_evidence,p_outcome,p_reason,p_claim,p_reviewed,p_confirmed)$$;
revoke all on function public.vetit_withdraw_directory_interest(uuid,uuid,uuid,boolean),public.vetit_submit_directory_interest(uuid,uuid,uuid,boolean),public.vetit_directory_interest(uuid),public.vetit_admin_pending_directory_interest(timestamptz,uuid,integer),public.vetit_admin_resolve_directory_interest(uuid,uuid,uuid,uuid,text,text,uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.vetit_withdraw_directory_interest(uuid,uuid,uuid,boolean),public.vetit_submit_directory_interest(uuid,uuid,uuid,boolean),public.vetit_directory_interest(uuid),public.vetit_admin_pending_directory_interest(timestamptz,uuid,integer),public.vetit_admin_resolve_directory_interest(uuid,uuid,uuid,uuid,text,text,uuid,boolean,boolean) to authenticated;
commit;
