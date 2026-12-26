-- Disposable Test planning proposal only. No active pricing table or charging RPC.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required';end if;
end $guard$;
create schema vetit_pricing_plan;
revoke all on schema vetit_pricing_plan from public,anon,authenticated;
create role vetit_pricing_drafter nologin noinherit nobypassrls;
grant usage on schema public,auth,vetit_pricing_plan to vetit_pricing_drafter;
grant execute on function auth.uid(),auth.jwt() to vetit_pricing_drafter;
-- India-only planning allowlist. No activation/status column, launch date,
-- customer fee, veterinary fee, merchant key, payout account or live price.
create table vetit_pricing_plan.revisions(
 revision integer primary key check(revision between 1 and 2147483646),
 request_id uuid not null unique,
 actor_id uuid not null,
 market_code text not null default 'IN' check(market_code='IN'),
 currency_code text not null default 'INR' check(currency_code='INR'),
 proposed_launch_days integer not null check(proposed_launch_days between 1 and 365),
 essentials_bps integer check(essentials_bps between 0 and 2000),
 accessories_bps integer check(accessories_bps between 0 and 2000),
 nonclinical_services_bps integer check(nonclinical_services_bps between 0 and 2000),
 monthly_subscription_minor integer check(monthly_subscription_minor between 0 and 1000000),
 daily_advertising_minor integer check(daily_advertising_minor between 0 and 1000000),
 created_at timestamptz not null default clock_timestamp()
);
alter table vetit_pricing_plan.revisions enable row level security;
revoke all on vetit_pricing_plan.revisions from public,anon,authenticated;
grant select on vetit_pricing_plan.revisions to vetit_pricing_drafter;
grant insert(revision,request_id,actor_id,proposed_launch_days,essentials_bps,accessories_bps,nonclinical_services_bps,monthly_subscription_minor,daily_advertising_minor) on vetit_pricing_plan.revisions to vetit_pricing_drafter;
create policy pricing_draft_staff_read on vetit_pricing_plan.revisions for select to vetit_pricing_drafter
 using(auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false));
create policy pricing_draft_staff_insert on vetit_pricing_plan.revisions for insert to vetit_pricing_drafter
 with check(actor_id=auth.uid() and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false));
create function vetit_pricing_plan.is_admin() returns boolean
 language sql stable security invoker set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
$$;
create function vetit_pricing_plan.project(r vetit_pricing_plan.revisions) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('scope','draft_only','market','IN','currency','INR',
  'requestId',r.request_id,'revision',r.revision,'savedBy',r.actor_id,'savedAt',r.created_at,
  'launchDays',r.proposed_launch_days,'essentialsBps',r.essentials_bps,'accessoriesBps',r.accessories_bps,
  'nonclinicalServicesBps',r.nonclinical_services_bps,'subscriptionMinor',r.monthly_subscription_minor,'advertisingMinor',r.daily_advertising_minor)
$$;
revoke all on function vetit_pricing_plan.is_admin(),vetit_pricing_plan.project(vetit_pricing_plan.revisions) from public,anon,authenticated;
grant execute on function vetit_pricing_plan.is_admin(),vetit_pricing_plan.project(vetit_pricing_plan.revisions) to vetit_pricing_drafter;
create function public.vetit_admin_pricing_drafts(p_before_revision integer default null) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare rows jsonb; more boolean; head integer;
begin
 if not vetit_pricing_plan.is_admin() then return jsonb_build_object('state','restricted'); end if;
 if p_before_revision is not null and p_before_revision<1 then return jsonb_build_object('state','invalid_request');end if;
 select coalesce(max(revision),0) into head from vetit_pricing_plan.revisions;
 with page as(select r,revision,row_number() over(order by revision desc) n from vetit_pricing_plan.revisions r
  where p_before_revision is null or revision<p_before_revision order by revision desc limit 21)
 select coalesce(jsonb_agg(vetit_pricing_plan.project(r) order by revision desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into rows,more from page;
 return jsonb_build_object('state','available','scope','draft_only','market','IN','currency','INR','currentRevision',head,'rows',rows,'more',more);
end $$;
create function public.vetit_admin_pricing_draft(p_request_id uuid) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare item jsonb;
begin
 if not vetit_pricing_plan.is_admin() then return jsonb_build_object('state','restricted');end if;
 select vetit_pricing_plan.project(r) into item from vetit_pricing_plan.revisions r where r.request_id=p_request_id;
 if not found then return jsonb_build_object('state','not_found');end if;
 return jsonb_build_object('state','available','item',item);
end $$;
create function public.vetit_admin_save_pricing_draft(p_request_id uuid,p_expected_revision integer,p_launch_days integer,
 p_essentials_bps integer,p_accessories_bps integer,p_nonclinical_services_bps integer,p_subscription_minor integer,p_advertising_minor integer) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare head integer; r vetit_pricing_plan.revisions%rowtype;
begin
 if not vetit_pricing_plan.is_admin() then return jsonb_build_object('state','restricted');end if;
 if p_request_id is null or p_expected_revision is null or p_expected_revision not between 0 and 2147483645
 or p_launch_days is null or p_launch_days not between 1 and 365
 or p_essentials_bps not between 0 and 2000 or p_accessories_bps not between 0 and 2000 or p_nonclinical_services_bps not between 0 and 2000
 or p_subscription_minor not between 0 and 1000000 or p_advertising_minor not between 0 and 1000000 then
  return jsonb_build_object('state','invalid_request');end if;
 -- One serialised revision stream; no mutable current row, no lock on commerce.
 perform pg_advisory_xact_lock(271828,20261226);
 select * into r from vetit_pricing_plan.revisions where request_id=p_request_id;
 if found then
  if r.actor_id is distinct from auth.uid() or r.revision<>p_expected_revision+1 or
   row(r.proposed_launch_days,r.essentials_bps,r.accessories_bps,r.nonclinical_services_bps,r.monthly_subscription_minor,r.daily_advertising_minor)
   is distinct from row(p_launch_days,p_essentials_bps,p_accessories_bps,p_nonclinical_services_bps,p_subscription_minor,p_advertising_minor)
  then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','saved','item',vetit_pricing_plan.project(r));
 end if;
 select coalesce(max(revision),0) into head from vetit_pricing_plan.revisions;
 if head<>p_expected_revision then return jsonb_build_object('state','conflict');end if;
 insert into vetit_pricing_plan.revisions(revision,request_id,actor_id,proposed_launch_days,essentials_bps,accessories_bps,nonclinical_services_bps,monthly_subscription_minor,daily_advertising_minor)
 values(head+1,p_request_id,auth.uid(),p_launch_days,p_essentials_bps,p_accessories_bps,p_nonclinical_services_bps,p_subscription_minor,p_advertising_minor)
 returning * into r;
 return jsonb_build_object('state','saved','item',vetit_pricing_plan.project(r));
end $$;
grant create on schema public to vetit_pricing_drafter;
alter function public.vetit_admin_pricing_drafts(integer) owner to vetit_pricing_drafter;
alter function public.vetit_admin_pricing_draft(uuid) owner to vetit_pricing_drafter;
alter function public.vetit_admin_save_pricing_draft(uuid,integer,integer,integer,integer,integer,integer,integer) owner to vetit_pricing_drafter;
revoke create on schema public from vetit_pricing_drafter;
revoke all on function public.vetit_admin_pricing_drafts(integer),public.vetit_admin_pricing_draft(uuid),public.vetit_admin_save_pricing_draft(uuid,integer,integer,integer,integer,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.vetit_admin_pricing_drafts(integer),public.vetit_admin_pricing_draft(uuid),public.vetit_admin_save_pricing_draft(uuid,integer,integer,integer,integer,integer,integer,integer) to authenticated;
commit;
