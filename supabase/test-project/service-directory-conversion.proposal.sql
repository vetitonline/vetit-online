-- Disposable, read-only acquisition summary. No analytics events or charges.
begin;
do $guard$ begin
 if current_database()<>'vetit_directory_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback directory database required';end if;
end $guard$;
create schema vetit_directory_conversion;
revoke all on schema vetit_directory_conversion from public,anon,authenticated;
create role vetit_directory_conversion_reader nologin noinherit nobypassrls;
grant usage on schema auth,vetit_directory_intake,vetit_directory_publication,vetit_directory_claims,vetit_directory_conversion to vetit_directory_conversion_reader;
grant execute on function auth.uid(),auth.jwt(),vetit_directory_intake.is_admin() to vetit_directory_conversion_reader;
-- The aggregate role cannot read names, contact details, claimant IDs, evidence,
-- private research, businesses, provider profiles, bookings or payments.
grant select(public_id,intake_id,state_region,city,expires_at,country_code) on vetit_directory_publication.entries to vetit_directory_conversion_reader;
grant select(public_id) on vetit_directory_publication.withdrawals to vetit_directory_conversion_reader;
grant select(claim_id,intake_id) on vetit_directory_claims.offers to vetit_directory_conversion_reader;
grant select(claim_id) on vetit_directory_claims.acceptances to vetit_directory_conversion_reader;
grant select(claim_id,intake_id,outcome) on vetit_directory_claims.decisions to vetit_directory_conversion_reader;
create policy conversion_entries_read on vetit_directory_publication.entries for select to vetit_directory_conversion_reader using(vetit_directory_intake.is_admin());
create policy conversion_withdrawals_read on vetit_directory_publication.withdrawals for select to vetit_directory_conversion_reader using(vetit_directory_intake.is_admin());
create policy conversion_offers_read on vetit_directory_claims.offers for select to vetit_directory_conversion_reader using(vetit_directory_intake.is_admin());
create policy conversion_acceptance_read on vetit_directory_claims.acceptances for select to vetit_directory_conversion_reader using(vetit_directory_intake.is_admin());
create policy conversion_decision_read on vetit_directory_claims.decisions for select to vetit_directory_conversion_reader using(vetit_directory_intake.is_admin());

-- Lifetime cohort of contacts ever released, with current visibility and
-- historical claim milestones. Count each directory entry once, not each claim.
-- Never report this as qualified providers, customers, calls or bookings.
create function vetit_directory_conversion.summary(p_expected_actor uuid,p_state text,p_city text) returns jsonb
 language plpgsql stable security definer set search_path='' set row_security=on as $$
declare counts jsonb;
begin
 if not vetit_directory_intake.is_admin() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if (p_city is not null and p_state is null) or (p_state is not null and (length(btrim(p_state)) not between 1 and 100 or p_state ~ '[[:cntrl:]]'))
 or (p_city is not null and (length(btrim(p_city)) not between 1 and 100 or p_city ~ '[[:cntrl:]]')) then return jsonb_build_object('state','invalid_request');end if;
 with cohort as (
  select e.public_id,e.intake_id,
   exists(select 1 from vetit_directory_publication.withdrawals w where w.public_id=e.public_id) as withdrawn,
   e.expires_at<=statement_timestamp() as past_expiry
  from vetit_directory_publication.entries e
  where e.country_code='IN' and (p_state is null or lower(e.state_region)=lower(btrim(p_state))) and (p_city is null or lower(e.city)=lower(btrim(p_city)))
 ), claim_flags as (
  select o.intake_id,true as offered,
   bool_or(a.claim_id is not null) as accepted,
   bool_or(a.claim_id is not null and d.claim_id is null) as open_review,
   bool_or(a.claim_id is not null and d.outcome is not distinct from 'associated') as associated
  from vetit_directory_claims.offers o
  join cohort c on c.intake_id=o.intake_id
  left join vetit_directory_claims.acceptances a on a.claim_id=o.claim_id
  left join vetit_directory_claims.decisions d on d.claim_id=o.claim_id and d.intake_id=o.intake_id
  group by o.intake_id
 )
 select jsonb_build_object(
  'released',count(*),
  'visible',count(*) filter(where not c.withdrawn and not c.past_expiry),
  'expired',count(*) filter(where not c.withdrawn and c.past_expiry),
  'withdrawn',count(*) filter(where c.withdrawn),
  'claimOffered',count(*) filter(where f.offered),
  'claimAccepted',count(*) filter(where f.accepted),
  'ownershipAssociated',count(*) filter(where f.associated),
  'awaitingReview',count(*) filter(where f.open_review and not f.associated),
  'associatedVisible',count(*) filter(where f.associated and not c.withdrawn and not c.past_expiry)
 ) into counts from cohort c left join claim_flags f on c.intake_id=f.intake_id;
 return jsonb_build_object('state','available','scope','private-directory-conversion','market','IN','cohort','ever-released',
 'region',case when p_state is null then null else btrim(p_state) end,'city',case when p_city is null then null else btrim(p_city) end,
 'snapshotAt',statement_timestamp(),'counts',counts,'contactEventsMeasured',false,'bookingsMeasured',false,'feesActivated',false);
end $$;
revoke all on function vetit_directory_conversion.summary(uuid,text,text) from public,anon,authenticated;
grant create on schema vetit_directory_conversion to vetit_directory_conversion_reader;
alter function vetit_directory_conversion.summary(uuid,text,text) owner to vetit_directory_conversion_reader;
revoke create on schema vetit_directory_conversion from vetit_directory_conversion_reader;
grant usage on schema vetit_directory_conversion to authenticated;
grant execute on function vetit_directory_conversion.summary(uuid,text,text) to authenticated;
create function public.vetit_admin_directory_conversion(p_expected_actor uuid,p_state text,p_city text) returns jsonb
 language sql stable security invoker set search_path='' as $$select vetit_directory_conversion.summary(p_expected_actor,p_state,p_city)$$;
revoke all on function public.vetit_admin_directory_conversion(uuid,text,text) from public,anon,authenticated;
grant execute on function public.vetit_admin_directory_conversion(uuid,text,text) to authenticated;
commit;
