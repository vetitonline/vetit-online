-- Disposable marketplace proposal only. An evidence handoff is not a
-- return-policy decision, payment authorization, refund or stock operation.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;
create role vetit_evidence_release_runtime nologin noinherit nobypassrls;
create role vetit_evidence_export_runtime nologin noinherit nobypassrls;
create role vetit_evidence_export_reader nologin noinherit nobypassrls;
grant usage on schema vetit_return_intake,public,auth to vetit_evidence_release_runtime;
grant usage on schema vetit_return_intake to vetit_evidence_export_runtime,vetit_evidence_export_reader;
grant execute on function auth.uid(),auth.jwt(),vetit_return_intake.member(),vetit_return_intake.staff() to vetit_evidence_release_runtime;
create function vetit_return_intake.release_staff() returns boolean language sql stable set search_path='' as $$
 select vetit_return_intake.staff() and coalesce(auth.jwt()->'app_metadata'->'vetit_return_evidence_release'='true'::jsonb,false)
$$;
revoke all on function vetit_return_intake.release_staff() from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.release_staff() to vetit_evidence_release_runtime;

create table vetit_return_intake.evidence_source_instance(
 singleton boolean primary key default true check(singleton),
 instance_id uuid not null unique default gen_random_uuid()
);
insert into vetit_return_intake.evidence_source_instance default values;
create table vetit_return_intake.evidence_handoff_authorizations(
 request_id uuid primary key references vetit_return_intake.evidence_reviews(request_id) on delete restrict,
 evidence_id uuid not null unique references vetit_return_intake.evidence_reviews(evidence_id) on delete restrict,
 authorization_id uuid not null unique default gen_random_uuid(),
 authorizer_id uuid not null references public.profiles(id) on delete restrict,
 reference text not null check(reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 receipt_fingerprint text not null check(receipt_fingerprint ~ '^[0-9a-f]{64}$'),
 authorized_at timestamptz not null default clock_timestamp(),
 check(authorization_id<>evidence_id and authorization_id<>request_id)
);
create table vetit_return_intake.evidence_handoff_withdrawals(
 authorization_id uuid primary key references vetit_return_intake.evidence_handoff_authorizations(authorization_id) on delete restrict,
 withdrawn_by uuid not null references public.profiles(id) on delete restrict,
 reference text not null check(reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 withdrawn_at timestamptz not null default clock_timestamp()
);
alter table vetit_return_intake.evidence_source_instance enable row level security;
alter table vetit_return_intake.evidence_handoff_authorizations enable row level security;
alter table vetit_return_intake.evidence_handoff_withdrawals enable row level security;
revoke all on vetit_return_intake.evidence_source_instance,vetit_return_intake.evidence_handoff_authorizations,vetit_return_intake.evidence_handoff_withdrawals
 from public,anon,authenticated,service_role,vetit_return_intake_runtime,vetit_return_evidence_runtime,vetit_evidence_export_reader;
-- No actor identities or base-table privileges are granted to the reader.
grant select(instance_id) on vetit_return_intake.evidence_source_instance to vetit_evidence_export_runtime;
create policy source_instance_read on vetit_return_intake.evidence_source_instance for select to vetit_evidence_export_runtime using(true);
grant select on vetit_return_intake.evidence_handoff_authorizations,vetit_return_intake.evidence_handoff_withdrawals to vetit_evidence_release_runtime;
grant select(request_id,evidence_id,authorization_id,reference,receipt_fingerprint,authorized_at) on vetit_return_intake.evidence_handoff_authorizations to vetit_evidence_export_runtime;
grant select(authorization_id) on vetit_return_intake.evidence_handoff_withdrawals to vetit_evidence_export_runtime;
grant insert(request_id,evidence_id,authorizer_id,reference,receipt_fingerprint) on vetit_return_intake.evidence_handoff_authorizations to vetit_evidence_release_runtime;
grant insert(authorization_id,withdrawn_by,reference) on vetit_return_intake.evidence_handoff_withdrawals to vetit_evidence_release_runtime;
grant select(request_id,order_id,order_item_id,customer_profile_id) on vetit_return_intake.requests to vetit_evidence_release_runtime;
grant select(request_id,decision_actor_id) on vetit_return_intake.decisions to vetit_evidence_release_runtime;
grant select(request_id,staff_actor_id) on vetit_return_intake.inspections to vetit_evidence_release_runtime;
grant select on vetit_return_intake.evidence_reviews to vetit_evidence_release_runtime;
grant select(request_id,order_id,order_item_id) on vetit_return_intake.requests to vetit_evidence_export_runtime;
grant select(request_id,evidence_id,reported_reason,quantity_received,inspection_reference,inspection_policy_reference,inspection_disposition,inspected_at,decision_policy_reference,outcome,reviewed_at)
 on vetit_return_intake.evidence_reviews to vetit_evidence_export_runtime;
grant execute on function vetit_return_intake.evidence_json(uuid) to vetit_evidence_release_runtime,vetit_evidence_export_runtime;
create policy handoff_staff_request on vetit_return_intake.requests for select to vetit_evidence_release_runtime
 using(vetit_return_intake.release_staff() and customer_profile_id<>auth.uid());
create policy handoff_staff_decision on vetit_return_intake.decisions for select to vetit_evidence_release_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=decisions.request_id));
create policy handoff_staff_inspection on vetit_return_intake.inspections for select to vetit_evidence_release_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=inspections.request_id));
create policy handoff_staff_evidence on vetit_return_intake.evidence_reviews for select to vetit_evidence_release_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=evidence_reviews.request_id));
create policy handoff_staff_authorization on vetit_return_intake.evidence_handoff_authorizations for select to vetit_evidence_release_runtime
 using(exists(select 1 from vetit_return_intake.requests r where r.request_id=evidence_handoff_authorizations.request_id));
create policy handoff_staff_withdrawal on vetit_return_intake.evidence_handoff_withdrawals for select to vetit_evidence_release_runtime
 using(exists(select 1 from vetit_return_intake.evidence_handoff_authorizations a where a.authorization_id=evidence_handoff_withdrawals.authorization_id));
-- Exact UTC JSONB receipt fingerprint, specific to the source database. It
-- is not the separate payment-side canonical digest or a signature.
create function vetit_return_intake.source_receipt_fingerprint(p_receipt jsonb) returns text
 language sql immutable strict set search_path='' as $$
 select encode(sha256(convert_to(p_receipt::text,'UTF8')),'hex')
$$;
revoke all on function vetit_return_intake.source_receipt_fingerprint(jsonb) from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.source_receipt_fingerprint(jsonb) to vetit_evidence_release_runtime,vetit_evidence_export_runtime;
create policy handoff_staff_authorize on vetit_return_intake.evidence_handoff_authorizations for insert to vetit_evidence_release_runtime with check(
 vetit_return_intake.release_staff() and authorizer_id=auth.uid() and exists(
  select 1 from vetit_return_intake.requests r join vetit_return_intake.decisions d using(request_id)
  join vetit_return_intake.inspections i using(request_id) join vetit_return_intake.evidence_reviews e using(request_id)
  where r.request_id=evidence_handoff_authorizations.request_id and e.evidence_id=evidence_handoff_authorizations.evidence_id
   and r.customer_profile_id<>auth.uid() and d.decision_actor_id<>auth.uid() and i.staff_actor_id<>auth.uid() and e.reviewer_id<>auth.uid()
   and e.outcome='claim_corroborated' and e.reviewed_at<=evidence_handoff_authorizations.authorized_at
   and evidence_handoff_authorizations.receipt_fingerprint=vetit_return_intake.source_receipt_fingerprint(vetit_return_intake.evidence_json(r.request_id))));
create policy handoff_staff_withdraw on vetit_return_intake.evidence_handoff_withdrawals for insert to vetit_evidence_release_runtime with check(
 vetit_return_intake.release_staff() and withdrawn_by=auth.uid() and exists(
  select 1 from vetit_return_intake.evidence_handoff_authorizations a where a.authorization_id=evidence_handoff_withdrawals.authorization_id
   and a.authorized_at<=evidence_handoff_withdrawals.withdrawn_at));
create policy handoff_export_authorization on vetit_return_intake.evidence_handoff_authorizations for select to vetit_evidence_export_runtime using(true);
create policy handoff_export_withdrawal on vetit_return_intake.evidence_handoff_withdrawals for select to vetit_evidence_export_runtime using(true);
create policy handoff_export_request on vetit_return_intake.requests for select to vetit_evidence_export_runtime using(exists(
 select 1 from vetit_return_intake.evidence_handoff_authorizations a where a.request_id=requests.request_id
 and not exists(select 1 from vetit_return_intake.evidence_handoff_withdrawals w where w.authorization_id=a.authorization_id)));
create policy handoff_export_evidence on vetit_return_intake.evidence_reviews for select to vetit_evidence_export_runtime using(exists(
 select 1 from vetit_return_intake.evidence_handoff_authorizations a where a.request_id=evidence_reviews.request_id and a.evidence_id=evidence_reviews.evidence_id
 and not exists(select 1 from vetit_return_intake.evidence_handoff_withdrawals w where w.authorization_id=a.authorization_id)));

create function vetit_return_intake.handoff_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Evidence handoff records are immutable';end $$;
create trigger handoff_instance_immutable before update or delete on vetit_return_intake.evidence_source_instance for each row execute function vetit_return_intake.handoff_immutable();
create trigger handoff_authorization_immutable before update or delete on vetit_return_intake.evidence_handoff_authorizations for each row execute function vetit_return_intake.handoff_immutable();
create trigger handoff_withdrawal_immutable before update or delete on vetit_return_intake.evidence_handoff_withdrawals for each row execute function vetit_return_intake.handoff_immutable();
revoke all on function vetit_return_intake.handoff_immutable() from public,anon,authenticated,service_role;

-- Private staff workspace. No actor IDs are included. A second qualified
-- staff member can authorize a specific receipt, without a payment decision.
create function public.vetit_return_evidence_handoff(p_order uuid,p_item uuid,p_request uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on set timezone='UTC' as $$
declare x record; receipt jsonb; a record; status jsonb;
begin
 if not vetit_return_intake.release_staff() then return jsonb_build_object('state','restricted');end if;
 if p_order is null or p_item is null or p_request is null then return jsonb_build_object('state','invalid_request');end if;
 if not exists(select 1 from vetit_return_intake.requests r where r.request_id=p_request and r.order_id=p_order and r.order_item_id=p_item)
 then return jsonb_build_object('state','not_found');end if;
 select e.outcome,e.reviewed_at,e.reviewer_id,d.decision_actor_id,i.staff_actor_id into x
 from vetit_return_intake.evidence_reviews e join vetit_return_intake.decisions d using(request_id)
 join vetit_return_intake.inspections i using(request_id) where e.request_id=p_request;
 if not found then return jsonb_build_object('state','not_available');end if;
 if x.outcome<>'claim_corroborated' or x.reviewed_at>clock_timestamp() then return jsonb_build_object('state','manual_review_required');end if;
 receipt:=vetit_return_intake.evidence_json(p_request);
 select h.authorization_id,h.reference,h.authorized_at,w.withdrawn_at into a
 from vetit_return_intake.evidence_handoff_authorizations h left join vetit_return_intake.evidence_handoff_withdrawals w using(authorization_id)
 where h.request_id=p_request;
 if found then
  status:=jsonb_build_object('state',case when a.withdrawn_at is null then 'authorized' else 'withdrawn' end,
   'authorizationId',a.authorization_id,'reference',a.reference,'authorizedAt',a.authorized_at,'withdrawnAt',a.withdrawn_at);
 end if;
 return jsonb_build_object('state','available','corroboration',receipt,'authorization',status,
  'mayAuthorize',status is null and auth.uid() not in(x.reviewer_id,x.decision_actor_id,x.staff_actor_id));
end $$;
create function public.vetit_authorize_return_evidence_handoff(p_order uuid,p_item uuid,p_request uuid,p_evidence uuid,p_expected_actor uuid,
 p_expected_receipt jsonb,p_reference text,p_confirmed boolean) returns jsonb
language plpgsql security definer set search_path='' set row_security=on set timezone='UTC' as $$
declare x record; receipt jsonb; a record;
begin
 if not vetit_return_intake.release_staff() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_order is null or p_item is null or p_request is null or p_evidence is null or p_confirmed is distinct from true
  or p_expected_receipt is null or jsonb_typeof(p_expected_receipt)<>'object' or pg_column_size(p_expected_receipt)>4096
  or p_reference is null or p_reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$' then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-intake:'||p_item::text,0));
 if not exists(select 1 from vetit_return_intake.requests r where r.request_id=p_request and r.order_id=p_order and r.order_item_id=p_item)
 then return jsonb_build_object('state','not_found');end if;
 select e.evidence_id,e.outcome,e.reviewed_at,e.reviewer_id,d.decision_actor_id,i.staff_actor_id into x
 from vetit_return_intake.evidence_reviews e join vetit_return_intake.decisions d using(request_id)
 join vetit_return_intake.inspections i using(request_id) where e.request_id=p_request;
 if not found then return jsonb_build_object('state','not_available');end if;
 if auth.uid() in(x.reviewer_id,x.decision_actor_id,x.staff_actor_id) then return jsonb_build_object('state','restricted');end if;
 if x.outcome<>'claim_corroborated' or x.reviewed_at>clock_timestamp() then return jsonb_build_object('state','manual_review_required');end if;
 receipt:=vetit_return_intake.evidence_json(p_request);
 if x.evidence_id<>p_evidence or receipt is distinct from p_expected_receipt then return jsonb_build_object('state','conflict');end if;
 select h.* into a from vetit_return_intake.evidence_handoff_authorizations h where h.request_id=p_request;
 if not found then
  insert into vetit_return_intake.evidence_handoff_authorizations(request_id,evidence_id,authorizer_id,reference,receipt_fingerprint)
   values(p_request,p_evidence,auth.uid(),p_reference,vetit_return_intake.source_receipt_fingerprint(receipt))
   returning * into a;
 end if;
 if a.authorizer_id<>auth.uid() or a.evidence_id<>p_evidence or a.reference<>p_reference
  or a.receipt_fingerprint<>vetit_return_intake.source_receipt_fingerprint(receipt)
  or exists(select 1 from vetit_return_intake.evidence_handoff_withdrawals w where w.authorization_id=a.authorization_id)
 then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','authorized','authorizationId',a.authorization_id,'evidenceId',a.evidence_id,'requestId',a.request_id,'authorizedAt',a.authorized_at,'reference',a.reference);
end $$;
-- Withdrawal is append-only, never re-authorizes a previously released case.
create function public.vetit_withdraw_return_evidence_handoff(p_order uuid,p_item uuid,p_request uuid,p_authorization uuid,p_expected_actor uuid,p_reference text,p_confirmed boolean) returns jsonb
language plpgsql security definer set search_path='' set row_security=on set timezone='UTC' as $$
declare a record; w record;
begin
 if not vetit_return_intake.release_staff() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_order is null or p_item is null or p_request is null or p_authorization is null or p_confirmed is distinct from true
  or p_reference is null or p_reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$' then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-intake:'||p_item::text,0));
 select h.authorization_id into a from vetit_return_intake.evidence_handoff_authorizations h join vetit_return_intake.requests r using(request_id)
 where r.request_id=p_request and r.order_id=p_order and r.order_item_id=p_item and h.authorization_id=p_authorization;
 if not found then return jsonb_build_object('state','not_found');end if;
 select * into w from vetit_return_intake.evidence_handoff_withdrawals where authorization_id=a.authorization_id;
 if not found then
  insert into vetit_return_intake.evidence_handoff_withdrawals(authorization_id,withdrawn_by,reference)
  values(a.authorization_id,auth.uid(),p_reference) returning * into w;
 end if;
 if w.withdrawn_by<>auth.uid() or w.reference<>p_reference then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','withdrawn','authorizationId',a.authorization_id,'withdrawnAt',w.withdrawn_at,'reference',w.reference);
end $$;
-- The private reader needs every exact identity, including the pinned
-- source instance and released authorization. No list/enumeration endpoint.
create function vetit_return_intake.read_authorized_evidence(p_instance uuid,p_order uuid,p_item uuid,p_request uuid,p_evidence uuid,p_authorization uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on set timezone='UTC' as $$
declare a record; receipt jsonb;
begin
 if p_instance is null or p_order is null or p_item is null or p_request is null or p_evidence is null or p_authorization is null then return null;end if;
 if not exists(select 1 from vetit_return_intake.evidence_source_instance s where s.instance_id=p_instance) then return null;end if;
 select h.authorization_id,h.reference,h.authorized_at,h.receipt_fingerprint,e.reviewed_at into a
 from vetit_return_intake.evidence_handoff_authorizations h join vetit_return_intake.requests r using(request_id)
 join vetit_return_intake.evidence_reviews e using(request_id)
 where r.request_id=p_request and r.order_id=p_order and r.order_item_id=p_item and h.authorization_id=p_authorization
  and h.evidence_id=p_evidence and e.evidence_id=p_evidence and e.outcome='claim_corroborated' and e.reviewed_at<=h.authorized_at
  and h.authorized_at<=clock_timestamp()
  and not exists(select 1 from vetit_return_intake.evidence_handoff_withdrawals w where w.authorization_id=h.authorization_id);
 if not found then return null;end if;
 receipt:=vetit_return_intake.evidence_json(p_request);
 if receipt is null or vetit_return_intake.source_receipt_fingerprint(receipt)<>a.receipt_fingerprint then return null;end if;
 return jsonb_build_object('state','authorized','sourceInstanceId',p_instance,'authorizationId',a.authorization_id,
  'authorizationReference',a.reference,'authorizedAt',a.authorized_at,'sourceReceiptFingerprint',a.receipt_fingerprint,'corroboration',receipt);
end $$;
grant create on schema public to vetit_evidence_release_runtime;
alter function public.vetit_return_evidence_handoff(uuid,uuid,uuid) owner to vetit_evidence_release_runtime;
alter function public.vetit_authorize_return_evidence_handoff(uuid,uuid,uuid,uuid,uuid,jsonb,text,boolean) owner to vetit_evidence_release_runtime;
alter function public.vetit_withdraw_return_evidence_handoff(uuid,uuid,uuid,uuid,uuid,text,boolean) owner to vetit_evidence_release_runtime;
revoke create on schema public from vetit_evidence_release_runtime;
grant create on schema vetit_return_intake to vetit_evidence_export_runtime;
alter function vetit_return_intake.read_authorized_evidence(uuid,uuid,uuid,uuid,uuid,uuid) owner to vetit_evidence_export_runtime;
revoke create on schema vetit_return_intake from vetit_evidence_export_runtime;
revoke all on function public.vetit_return_evidence_handoff(uuid,uuid,uuid),public.vetit_authorize_return_evidence_handoff(uuid,uuid,uuid,uuid,uuid,jsonb,text,boolean),
 public.vetit_withdraw_return_evidence_handoff(uuid,uuid,uuid,uuid,uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.vetit_return_evidence_handoff(uuid,uuid,uuid),public.vetit_authorize_return_evidence_handoff(uuid,uuid,uuid,uuid,uuid,jsonb,text,boolean),
 public.vetit_withdraw_return_evidence_handoff(uuid,uuid,uuid,uuid,uuid,text,boolean) to authenticated;
revoke all on function vetit_return_intake.read_authorized_evidence(uuid,uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_return_intake.read_authorized_evidence(uuid,uuid,uuid,uuid,uuid,uuid) to vetit_evidence_export_reader;
commit;
