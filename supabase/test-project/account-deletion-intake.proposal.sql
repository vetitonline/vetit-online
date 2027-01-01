-- Unapplied disposable Test proposal. Request intake only: no Auth deletion,
-- data purge, account suspension, session revocation or finance operations.
-- Staff review events are advisory progress, never approval to erase.
begin;
do $guard$ begin
 if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required'; end if;
end $guard$;
create schema vetit_privacy_intake;
revoke all on schema vetit_privacy_intake from public,anon,authenticated;
create role vetit_privacy_intake_writer nologin noinherit nobypassrls;
grant usage on schema vetit_privacy_intake,public,auth to vetit_privacy_intake_writer;
grant execute on function auth.uid(),auth.jwt() to vetit_privacy_intake_writer;
-- Immutable, serial request chain per verified Auth subject. No
-- contact details, typed text, tokens or other customer records are copied.
-- Retention/erasure of this receipt is a separate approved lifecycle task.
create table vetit_privacy_intake.deletion_requests(
 request_id uuid primary key default gen_random_uuid(),
 account_id uuid not null,
 generation integer not null check(generation>=1),
 previous_request_id uuid unique,
 previous_generation integer generated always as (generation-1) stored,
 requested_at timestamptz not null default clock_timestamp(),
 unique(account_id,request_id),unique(account_id,generation),unique(account_id,request_id,generation),
 foreign key(account_id,previous_request_id,previous_generation) references vetit_privacy_intake.deletion_requests(account_id,request_id,generation),
 check((generation=1)=(previous_request_id is null))
);
alter table vetit_privacy_intake.deletion_requests enable row level security;
revoke all on vetit_privacy_intake.deletion_requests from public,anon,authenticated;
grant select on vetit_privacy_intake.deletion_requests to vetit_privacy_intake_writer;
grant insert(account_id,generation,previous_request_id) on vetit_privacy_intake.deletion_requests to vetit_privacy_intake_writer;
create policy privacy_intake_read on vetit_privacy_intake.deletion_requests for select to vetit_privacy_intake_writer
 using(account_id=(select auth.uid()) or coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create policy privacy_intake_write on vetit_privacy_intake.deletion_requests for insert to vetit_privacy_intake_writer
 with check(account_id=(select auth.uid()));
create index privacy_intake_queue_idx on vetit_privacy_intake.deletion_requests(requested_at,request_id);
-- Separate append-only withdrawal evidence. No deletion or update of the
-- request is needed; each new request must follow its exact withdrawn predecessor.
create table vetit_privacy_intake.deletion_withdrawals(
 request_id uuid primary key,
 account_id uuid not null,
 withdrawn_at timestamptz not null default clock_timestamp(),
 unique(account_id,request_id),
 foreign key(account_id,request_id) references vetit_privacy_intake.deletion_requests(account_id,request_id)
);
alter table vetit_privacy_intake.deletion_requests add constraint privacy_predecessor_withdrawn
 foreign key(account_id,previous_request_id) references vetit_privacy_intake.deletion_withdrawals(account_id,request_id);
alter table vetit_privacy_intake.deletion_withdrawals enable row level security;
revoke all on vetit_privacy_intake.deletion_withdrawals from public,anon,authenticated;
grant select on vetit_privacy_intake.deletion_withdrawals to vetit_privacy_intake_writer;
grant insert(request_id,account_id) on vetit_privacy_intake.deletion_withdrawals to vetit_privacy_intake_writer;
create policy privacy_withdrawal_read on vetit_privacy_intake.deletion_withdrawals for select to vetit_privacy_intake_writer
 using(account_id=(select auth.uid()) or coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create policy privacy_withdrawal_write on vetit_privacy_intake.deletion_withdrawals for insert to vetit_privacy_intake_writer
 with check(account_id=(select auth.uid()));
-- Append-only exact-generation staff progress. Do not copy contact, order,
-- support evidence, free text, or execution eligibility into this ledger.
create table vetit_privacy_intake.deletion_reviews(
 request_id uuid not null,
 account_id uuid not null,
 revision integer not null check(revision between 1 and 20),
 reviewer_id uuid not null,
 stage text not null check(stage in ('in_review','followup_required')),
 reason text not null,
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(request_id,revision),
 foreign key(account_id,request_id) references vetit_privacy_intake.deletion_requests(account_id,request_id),
 check(reviewer_id<>account_id),
 check((stage='in_review' and reason='none') or (stage='followup_required' and reason in ('identity_verification','active_commitments','retention_review','other_review')))
);
alter table vetit_privacy_intake.deletion_reviews enable row level security;
revoke all on vetit_privacy_intake.deletion_reviews from public,anon,authenticated;
grant select on vetit_privacy_intake.deletion_reviews to vetit_privacy_intake_writer;
grant insert(request_id,account_id,revision,reviewer_id,stage,reason) on vetit_privacy_intake.deletion_reviews to vetit_privacy_intake_writer;
create policy privacy_review_read on vetit_privacy_intake.deletion_reviews for select to vetit_privacy_intake_writer
 using(account_id=(select auth.uid()) or coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false));
create policy privacy_review_insert on vetit_privacy_intake.deletion_reviews for insert to vetit_privacy_intake_writer
 with check(reviewer_id=(select auth.uid()) and account_id<>reviewer_id
 and coalesce((select auth.jwt()->'app_metadata'->>'vetit_admin')='true',false)
 and coalesce((select auth.jwt()->'app_metadata'->>'vetit_privacy_reviewer')='true',false)
 and not coalesce((select auth.jwt()->>'is_anonymous')='true',false));
create function vetit_privacy_intake.review_json(r vetit_privacy_intake.deletion_reviews) returns jsonb
language sql stable security invoker set search_path='' as $$
 select case when r.request_id is null then null else jsonb_build_object('revision',r.revision,'stage',r.stage,'reason',r.reason,'recordedAt',r.recorded_at) end
$$;
revoke all on function vetit_privacy_intake.review_json(vetit_privacy_intake.deletion_reviews) from public,anon,authenticated;
grant execute on function vetit_privacy_intake.review_json(vetit_privacy_intake.deletion_reviews) to vetit_privacy_intake_writer;
create function public.vetit_my_deletion_request_status() returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare r vetit_privacy_intake.deletion_requests%rowtype; withdrawn timestamptz; latest vetit_privacy_intake.deletion_reviews%rowtype;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous'='true',false) then return jsonb_build_object('state','restricted'); end if;
 select * into r from vetit_privacy_intake.deletion_requests d where d.account_id=auth.uid() order by d.generation desc limit 1;
 if not found then return jsonb_build_object('state','not_requested','accountId',auth.uid()); end if;
 select w.withdrawn_at into withdrawn from vetit_privacy_intake.deletion_withdrawals w where w.request_id=r.request_id and w.account_id=auth.uid();
 if withdrawn is null then
  select * into latest from vetit_privacy_intake.deletion_reviews v where v.request_id=r.request_id order by v.revision desc limit 1;
 end if;
 return jsonb_strip_nulls(jsonb_build_object('state',case when withdrawn is null then 'requested' else 'withdrawn' end,
   'accountId',r.account_id,'requestId',r.request_id,'requestedAt',r.requested_at,'withdrawnAt',withdrawn,'review',vetit_privacy_intake.review_json(latest)));
end $$;
-- Serialize the two actions for the same subject. A future executor must
-- share this lock and verify the exact current unwithdrawn request.
-- The prior receipt is a compare-and-append token: an old initial submit
-- cannot create a fresh request after withdrawal, and retries of an active
-- generation return only the same receipt.
create function public.vetit_request_account_deletion(p_confirmation text,p_previous_request_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_privacy_intake.deletion_requests%rowtype; withdrawn boolean; next_generation integer;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous'='true',false) then return jsonb_build_object('state','restricted'); end if;
 if p_confirmation is distinct from 'REQUEST DELETION' then return jsonb_build_object('state','invalid_request'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,65463017));
 select * into r from vetit_privacy_intake.deletion_requests d where d.account_id=auth.uid() order by d.generation desc limit 1;
 if not found then
  if p_previous_request_id is not null then return jsonb_build_object('state','stale'); end if;
  next_generation:=1;
 else
  select exists(select 1 from vetit_privacy_intake.deletion_withdrawals w where w.request_id=r.request_id and w.account_id=auth.uid()) into withdrawn;
  if not withdrawn then
   if r.previous_request_id is not distinct from p_previous_request_id then return public.vetit_my_deletion_request_status(); end if;
   return jsonb_build_object('state','stale');
  end if;
  if r.request_id is distinct from p_previous_request_id then return jsonb_build_object('state','stale'); end if;
  next_generation:=r.generation+1;
 end if;
 insert into vetit_privacy_intake.deletion_requests(account_id,generation,previous_request_id)
 values(auth.uid(),next_generation,p_previous_request_id);
 return public.vetit_my_deletion_request_status();
end $$;
create function public.vetit_withdraw_account_deletion(p_request_id uuid,p_confirmation text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare r vetit_privacy_intake.deletion_requests%rowtype;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous'='true',false) then return jsonb_build_object('state','restricted'); end if;
 if p_request_id is null or p_confirmation is distinct from 'WITHDRAW REQUEST' then return jsonb_build_object('state','invalid_request'); end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,65463017));
 select * into r from vetit_privacy_intake.deletion_requests d where d.account_id=auth.uid() order by d.generation desc limit 1;
 if not found or r.request_id is distinct from p_request_id then return jsonb_build_object('state','stale'); end if;
 insert into vetit_privacy_intake.deletion_withdrawals(request_id,account_id)
 values(r.request_id,auth.uid()) on conflict(request_id) do nothing;
 return public.vetit_my_deletion_request_status();
end $$;
-- Staff cannot review their own request, revive a withdrawn generation, or
-- change the receipt. Match the same subject lock as submission/withdrawal.
create function public.vetit_admin_record_deletion_review(p_request_id uuid,p_expected_revision integer,p_stage text,p_reason text) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare target vetit_privacy_intake.deletion_requests%rowtype; current_request uuid; latest vetit_privacy_intake.deletion_reviews%rowtype; rev integer;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous'='true',false) or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
 or not coalesce(auth.jwt()->'app_metadata'->>'vetit_privacy_reviewer'='true',false)
 then return jsonb_build_object('state','restricted');end if;
 if p_request_id is null or p_expected_revision is null or p_expected_revision not between 0 and 19
 or not coalesce((p_stage='in_review' and p_reason='none') or (p_stage='followup_required' and p_reason in ('identity_verification','active_commitments','retention_review','other_review')),false)
 then return jsonb_build_object('state','invalid_request');end if;
 select * into target from vetit_privacy_intake.deletion_requests where request_id=p_request_id;
 if not found then return jsonb_build_object('state','stale');end if;
 if target.account_id=auth.uid() then return jsonb_build_object('state','restricted');end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target.account_id::text,65463017));
 select request_id into current_request from vetit_privacy_intake.deletion_requests where account_id=target.account_id order by generation desc limit 1;
 if current_request is distinct from p_request_id or exists(select 1 from vetit_privacy_intake.deletion_withdrawals where request_id=p_request_id)
 then return jsonb_build_object('state','stale');end if;
 select * into latest from vetit_privacy_intake.deletion_reviews where request_id=p_request_id order by revision desc limit 1;
 rev:=coalesce(latest.revision,0);
 if rev=p_expected_revision+1 and latest.reviewer_id=auth.uid() and latest.stage=p_stage and latest.reason=p_reason
 then return jsonb_build_object('state','already_recorded','requestId',p_request_id,'review',vetit_privacy_intake.review_json(latest));end if;
 if rev<>p_expected_revision then return jsonb_build_object('state','stale');end if;
 if (rev=0 and p_stage<>'in_review') or latest.stage=p_stage then return jsonb_build_object('state','invalid_request');end if;
 insert into vetit_privacy_intake.deletion_reviews(request_id,account_id,revision,reviewer_id,stage,reason)
 values(p_request_id,target.account_id,rev+1,auth.uid(),p_stage,p_reason) returning * into latest;
 return jsonb_build_object('state','recorded','requestId',p_request_id,'review',vetit_privacy_intake.review_json(latest));
end $$;
-- Minimal staff-only bounded intake queue. This does not certify the
-- account is eligible for execution or permit staff to erase any record.
create function public.vetit_admin_deletion_request_queue(p_after_at timestamptz default null,p_after_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare results jsonb; more boolean;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous'='true',false) or not coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
 then return jsonb_build_object('state','restricted'); end if;
 if (p_after_at is null)<>(p_after_id is null) then return jsonb_build_object('state','invalid_request'); end if;
 with page as (
 select d.request_id,d.account_id,d.requested_at,vetit_privacy_intake.review_json(v) review from vetit_privacy_intake.deletion_requests d
 left join lateral (select r.* from vetit_privacy_intake.deletion_reviews r where r.request_id=d.request_id order by r.revision desc limit 1) v on true
 where not exists(select 1 from vetit_privacy_intake.deletion_withdrawals w where w.request_id=d.request_id)
 and (p_after_at is null or (d.requested_at,d.request_id)>(p_after_at,p_after_id))
 order by requested_at,request_id limit 26
 ), numbered as (select *,row_number() over(order by requested_at,request_id) n from page)
 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('requestId',request_id,'accountId',account_id,'requestedAt',requested_at,'review',review))
  order by requested_at,request_id) filter(where n<=25),'[]'::jsonb),count(*)>25 into results,more from numbered;
 return jsonb_build_object('state','available','rows',results,'more',more);
end $$;
grant create on schema public to vetit_privacy_intake_writer;
alter function public.vetit_my_deletion_request_status() owner to vetit_privacy_intake_writer;
alter function public.vetit_request_account_deletion(text,uuid) owner to vetit_privacy_intake_writer;
alter function public.vetit_withdraw_account_deletion(uuid,text) owner to vetit_privacy_intake_writer;
alter function public.vetit_admin_record_deletion_review(uuid,integer,text,text) owner to vetit_privacy_intake_writer;
alter function public.vetit_admin_deletion_request_queue(timestamptz,uuid) owner to vetit_privacy_intake_writer;
revoke create on schema public from vetit_privacy_intake_writer;
revoke all on function public.vetit_my_deletion_request_status(),public.vetit_request_account_deletion(text,uuid),public.vetit_withdraw_account_deletion(uuid,text),public.vetit_admin_record_deletion_review(uuid,integer,text,text),public.vetit_admin_deletion_request_queue(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.vetit_my_deletion_request_status(),public.vetit_request_account_deletion(text,uuid),public.vetit_withdraw_account_deletion(uuid,text),public.vetit_admin_record_deletion_review(uuid,integer,text,text),public.vetit_admin_deletion_request_queue(timestamptz,uuid) to authenticated;
commit;
