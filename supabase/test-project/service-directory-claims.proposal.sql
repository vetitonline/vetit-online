-- Disposable rehearsal only. Assisted claim coordination, not provider verification.
begin;
do $guard$ begin
 if current_database()<>'vetit_directory_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback directory database required';end if;
end $guard$;
create schema vetit_directory_claims;
revoke all on schema vetit_directory_claims from public,anon,authenticated;
create role vetit_directory_claim_writer nologin noinherit nobypassrls;
grant usage on schema auth,vetit_directory_intake,vetit_directory_claims to vetit_directory_claim_writer;
grant execute on function auth.uid(),auth.jwt(),vetit_directory_intake.is_admin() to vetit_directory_claim_writer;
grant select(request_id) on vetit_directory_intake.records to vetit_directory_claim_writer;
create policy directory_claim_staff_reference on vetit_directory_intake.records for select to vetit_directory_claim_writer
 using(vetit_directory_intake.is_admin());
-- Existing seller owner membership is the account gate, not evidence of
-- ownership of an unrelated directory business. No permission to mutate it.
grant select(id,is_active,archived_at,country_code) on public.businesses to vetit_directory_claim_writer;
grant select(business_id,profile_id,member_role,membership_status) on public.business_memberships to vetit_directory_claim_writer;
create policy directory_claim_business_lookup on public.businesses for select to vetit_directory_claim_writer
 using(auth.uid() is not null and (vetit_directory_intake.is_admin() or exists(
 select 1 from public.business_memberships m where m.business_id=businesses.id and m.profile_id=auth.uid() and m.member_role='owner' and m.membership_status='active')));
create policy directory_claim_membership_lookup on public.business_memberships for select to vetit_directory_claim_writer
 using(auth.uid() is not null and (vetit_directory_intake.is_admin() or profile_id=auth.uid()));

create table vetit_directory_claims.offers(
 claim_id uuid primary key,
 intake_id uuid not null references vetit_directory_intake.records(request_id),
 business_id uuid not null,
 claimant_id uuid not null,
 issuer_id uuid not null check(issuer_id<>claimant_id),
 issued_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 unique(intake_id,business_id,claimant_id),
 unique(claim_id,intake_id)
);
create table vetit_directory_claims.acceptances(
 claim_id uuid primary key references vetit_directory_claims.offers(claim_id),
 claimant_id uuid not null,
 accepted_at timestamptz not null default clock_timestamp()
);
create table vetit_directory_claims.decisions(
 claim_id uuid primary key,
 intake_id uuid not null,
 decision_id uuid unique not null,
 reviewer_id uuid not null,
 outcome text not null check(outcome in ('associated','rejected')),
 evidence_ref uuid not null,
 reason text not null check(reason in ('ownership-confirmed','ownership-not-established','duplicate-or-conflict','withdrawn','account-ineligible')),
 ownership_checked boolean not null,
 identity_checked boolean not null,
 conflicts_checked boolean not null,
 decided_at timestamptz not null default clock_timestamp(),
 foreign key(claim_id,intake_id) references vetit_directory_claims.offers(claim_id,intake_id),
 check((outcome='associated' and reason='ownership-confirmed' and ownership_checked and identity_checked and conflicts_checked)
    or (outcome='rejected' and reason<>'ownership-confirmed'))
);
create unique index one_directory_association on vetit_directory_claims.decisions(intake_id) where outcome='associated';
alter table vetit_directory_claims.offers enable row level security;
alter table vetit_directory_claims.acceptances enable row level security;
alter table vetit_directory_claims.decisions enable row level security;
revoke all on all tables in schema vetit_directory_claims from public,anon,authenticated;
grant select,insert on vetit_directory_claims.offers,vetit_directory_claims.acceptances,vetit_directory_claims.decisions to vetit_directory_claim_writer;
create policy offer_read on vetit_directory_claims.offers for select to vetit_directory_claim_writer
 using(vetit_directory_intake.is_admin() or claimant_id=auth.uid());
create policy offer_insert on vetit_directory_claims.offers for insert to vetit_directory_claim_writer
 with check(vetit_directory_intake.is_admin() and issuer_id=auth.uid());
create policy acceptance_read on vetit_directory_claims.acceptances for select to vetit_directory_claim_writer
 using(vetit_directory_intake.is_admin() or claimant_id=auth.uid());
create policy acceptance_insert on vetit_directory_claims.acceptances for insert to vetit_directory_claim_writer
 with check(claimant_id=auth.uid() and exists(select 1 from vetit_directory_claims.offers o where o.claim_id=acceptances.claim_id and o.claimant_id=auth.uid()));
create policy decision_read on vetit_directory_claims.decisions for select to vetit_directory_claim_writer
 using(vetit_directory_intake.is_admin() or exists(select 1 from vetit_directory_claims.offers o where o.claim_id=decisions.claim_id and o.claimant_id=auth.uid()));
create policy decision_insert on vetit_directory_claims.decisions for insert to vetit_directory_claim_writer
 with check(vetit_directory_intake.is_admin() and reviewer_id=auth.uid());

create function vetit_directory_claims.active_owner(p_business uuid,p_actor uuid) returns boolean
 language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.businesses b join public.business_memberships m on m.business_id=b.id
 where b.id=p_business and b.is_active and b.archived_at is null and b.country_code='IN'
 and m.profile_id=p_actor and m.member_role='owner' and m.membership_status='active')
$$;
create function vetit_directory_claims.claim_receipt(p_claim uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('scope','private-claim-coordination','claimId',o.claim_id,'businessId',o.business_id,
 'status',coalesce(d.outcome,case when a.claim_id is not null then 'awaiting-review' when o.expires_at<=clock_timestamp() then 'expired' else 'offered' end),
 'expiresAt',o.expires_at,'acceptedAt',a.accepted_at,'decidedAt',d.decided_at,
 'published',false,'providerVerified',false,'bookingEnabled',false,'feesActivated',false)
 from vetit_directory_claims.offers o left join vetit_directory_claims.acceptances a using(claim_id)
 left join vetit_directory_claims.decisions d using(claim_id) where o.claim_id=p_claim
$$;
-- Staff prepares a private reference bound to one existing active owner account.
-- This does not contact the business or make the reference a bearer credential.
create function vetit_directory_claims.issue(p_expected_actor uuid,p_claim uuid,p_intake uuid,p_business uuid,p_claimant uuid,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare o vetit_directory_claims.offers%rowtype;
begin
 if not vetit_directory_intake.is_admin() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_claim is null or p_intake is null or p_business is null or p_claimant is null or p_confirmed is distinct from true or p_claimant=auth.uid() then return jsonb_build_object('state','invalid_request');end if;
 if not exists(select 1 from vetit_directory_intake.records where request_id=p_intake) or not vetit_directory_claims.active_owner(p_business,p_claimant) then return jsonb_build_object('state','restricted');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-claim:'||p_intake::text,0));
 select * into o from vetit_directory_claims.offers where claim_id=p_claim;
 if found then
  if o.intake_id is distinct from p_intake or o.business_id is distinct from p_business or o.claimant_id is distinct from p_claimant or o.issuer_id is distinct from auth.uid() then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_claims.claim_receipt(p_claim));
 end if;
 if exists(select 1 from vetit_directory_claims.decisions where intake_id=p_intake and outcome='associated') then return jsonb_build_object('state','conflict');end if;
 insert into vetit_directory_claims.offers(claim_id,intake_id,business_id,claimant_id,issuer_id,expires_at)
 values(p_claim,p_intake,p_business,p_claimant,auth.uid(),clock_timestamp()+interval '14 days')
 on conflict do nothing returning * into o;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_claims.claim_receipt(p_claim));
end $$;
create function vetit_directory_claims.accept(p_expected_actor uuid,p_claim uuid,p_business uuid,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare o vetit_directory_claims.offers%rowtype;
begin
 if auth.uid() is null or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_claim is null or p_business is null or p_confirmed is distinct from true then return jsonb_build_object('state','invalid_request');end if;
 select * into o from vetit_directory_claims.offers where claim_id=p_claim and claimant_id=auth.uid() and business_id=p_business;
 if not found or not vetit_directory_claims.active_owner(p_business,auth.uid()) then return jsonb_build_object('state','restricted');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-claim:'||o.intake_id::text,0));
 if exists(select 1 from vetit_directory_claims.acceptances where claim_id=p_claim) then
  return jsonb_build_object('state','available','item',vetit_directory_claims.claim_receipt(p_claim));end if;
 if o.expires_at<=clock_timestamp() or exists(select 1 from vetit_directory_claims.decisions where claim_id=p_claim) then return jsonb_build_object('state','conflict');end if;
 insert into vetit_directory_claims.acceptances(claim_id,claimant_id) values(p_claim,auth.uid());
 return jsonb_build_object('state','available','item',vetit_directory_claims.claim_receipt(p_claim));
end $$;
create function vetit_directory_claims.decide(p_expected_actor uuid,p_claim uuid,p_decision uuid,p_outcome text,p_reason text,p_evidence uuid,p_ownership boolean,p_identity boolean,p_conflicts boolean,p_confirmed boolean) returns jsonb
 language plpgsql security definer set search_path='' set row_security=on as $$
declare o vetit_directory_claims.offers%rowtype; d vetit_directory_claims.decisions%rowtype;
begin
 if not vetit_directory_intake.is_admin() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_claim is null or p_decision is null or p_evidence is null or p_confirmed is distinct from true
 or p_ownership is null or p_identity is null or p_conflicts is null
 or p_outcome is null or p_reason is null
 or not ((p_outcome='associated' and p_reason='ownership-confirmed' and p_ownership and p_identity and p_conflicts)
 or (p_outcome='rejected' and p_reason in ('ownership-not-established','duplicate-or-conflict','withdrawn','account-ineligible'))) then return jsonb_build_object('state','invalid_request');end if;
 select * into o from vetit_directory_claims.offers where claim_id=p_claim;
 if not found or auth.uid() in (o.issuer_id,o.claimant_id) then return jsonb_build_object('state','restricted');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-directory-claim:'||o.intake_id::text,0));
 select * into d from vetit_directory_claims.decisions where claim_id=p_claim;
 if found then
  if d.decision_id is distinct from p_decision or d.reviewer_id is distinct from auth.uid() or d.outcome is distinct from p_outcome or d.reason is distinct from p_reason or d.evidence_ref is distinct from p_evidence
    or d.ownership_checked is distinct from p_ownership or d.identity_checked is distinct from p_identity or d.conflicts_checked is distinct from p_conflicts then return jsonb_build_object('state','conflict');end if;
  return jsonb_build_object('state','available','item',vetit_directory_claims.claim_receipt(p_claim));
 end if;
 if p_outcome='associated' then
  if not exists(select 1 from vetit_directory_claims.acceptances where claim_id=p_claim)
   or not vetit_directory_claims.active_owner(o.business_id,o.claimant_id)
   or exists(select 1 from vetit_directory_claims.decisions where intake_id=o.intake_id and outcome='associated')
   or exists(select 1 from vetit_directory_claims.offers x join vetit_directory_claims.acceptances a on a.claim_id=x.claim_id
      where x.intake_id=o.intake_id and x.claim_id<>p_claim and not exists(select 1 from vetit_directory_claims.decisions z where z.claim_id=x.claim_id))
   then return jsonb_build_object('state','conflict');end if;
 end if;
 insert into vetit_directory_claims.decisions(claim_id,intake_id,decision_id,reviewer_id,outcome,evidence_ref,reason,ownership_checked,identity_checked,conflicts_checked)
 values(p_claim,o.intake_id,p_decision,auth.uid(),p_outcome,p_evidence,p_reason,p_ownership,p_identity,p_conflicts)
 on conflict do nothing returning * into d;
 if not found then return jsonb_build_object('state','conflict');end if;
 return jsonb_build_object('state','available','item',vetit_directory_claims.claim_receipt(p_claim));
end $$;
create function vetit_directory_claims.read_claim(p_claim uuid) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare o vetit_directory_claims.offers%rowtype;
begin
 if auth.uid() is null then return jsonb_build_object('state','restricted');end if;
 select * into o from vetit_directory_claims.offers where claim_id=p_claim;
 if not found or (not vetit_directory_intake.is_admin() and (o.claimant_id is distinct from auth.uid() or not vetit_directory_claims.active_owner(o.business_id,auth.uid()))) then return jsonb_build_object('state','restricted');end if;
 return jsonb_build_object('state','available','item',vetit_directory_claims.claim_receipt(p_claim));
end $$;
-- Claimants cannot invoke internal helpers to enumerate other candidates.
revoke all on all functions in schema vetit_directory_claims from public,anon,authenticated;
grant execute on function vetit_directory_claims.active_owner(uuid,uuid),vetit_directory_claims.claim_receipt(uuid) to vetit_directory_claim_writer;
grant create on schema vetit_directory_claims to vetit_directory_claim_writer;
alter function vetit_directory_claims.issue(uuid,uuid,uuid,uuid,uuid,boolean) owner to vetit_directory_claim_writer;
alter function vetit_directory_claims.accept(uuid,uuid,uuid,boolean) owner to vetit_directory_claim_writer;
alter function vetit_directory_claims.decide(uuid,uuid,uuid,text,text,uuid,boolean,boolean,boolean,boolean) owner to vetit_directory_claim_writer;
alter function vetit_directory_claims.read_claim(uuid) owner to vetit_directory_claim_writer;
revoke create on schema vetit_directory_claims from vetit_directory_claim_writer;
grant usage on schema vetit_directory_claims to authenticated;
grant execute on function vetit_directory_claims.issue(uuid,uuid,uuid,uuid,uuid,boolean),vetit_directory_claims.accept(uuid,uuid,uuid,boolean),vetit_directory_claims.decide(uuid,uuid,uuid,text,text,uuid,boolean,boolean,boolean,boolean),vetit_directory_claims.read_claim(uuid) to authenticated;
create function public.vetit_admin_offer_directory_claim(p_expected_actor uuid,p_claim uuid,p_intake uuid,p_business uuid,p_claimant uuid,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_claims.issue(p_expected_actor,p_claim,p_intake,p_business,p_claimant,p_confirmed)$$;
create function public.vetit_accept_directory_claim(p_expected_actor uuid,p_claim uuid,p_business uuid,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_claims.accept(p_expected_actor,p_claim,p_business,p_confirmed)$$;
create function public.vetit_admin_decide_directory_claim(p_expected_actor uuid,p_claim uuid,p_decision uuid,p_outcome text,p_reason text,p_evidence uuid,p_ownership boolean,p_identity boolean,p_conflicts boolean,p_confirmed boolean) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_claims.decide(p_expected_actor,p_claim,p_decision,p_outcome,p_reason,p_evidence,p_ownership,p_identity,p_conflicts,p_confirmed)$$;
create function public.vetit_directory_claim(p_claim uuid) returns jsonb
 language sql security invoker set search_path='' as $$select vetit_directory_claims.read_claim(p_claim)$$;
revoke all on function public.vetit_admin_offer_directory_claim(uuid,uuid,uuid,uuid,uuid,boolean),public.vetit_accept_directory_claim(uuid,uuid,uuid,boolean),public.vetit_admin_decide_directory_claim(uuid,uuid,uuid,text,text,uuid,boolean,boolean,boolean,boolean),public.vetit_directory_claim(uuid) from public,anon,authenticated;
grant execute on function public.vetit_admin_offer_directory_claim(uuid,uuid,uuid,uuid,uuid,boolean),public.vetit_accept_directory_claim(uuid,uuid,uuid,boolean),public.vetit_admin_decide_directory_claim(uuid,uuid,uuid,text,text,uuid,boolean,boolean,boolean,boolean),public.vetit_directory_claim(uuid) to authenticated;
commit;
