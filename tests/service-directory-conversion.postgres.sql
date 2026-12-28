\set ON_ERROR_STOP on
\ir ../supabase/test-project/service-directory-conversion.proposal.sql
begin;
-- Synthetic historical fixtures seeded by the disposable database owner.
-- Existing release and claim transition tests cover normal write RPCs.
do $fixture$
declare
 intake uuid; public_ref uuid; claim uuid; i integer; j integer;
 issuer uuid:='20000000-0000-4000-8000-000000000001';
 reviewer uuid:='20000000-0000-4000-8000-000000000002';
 owner1 uuid:='20000000-0000-4000-8000-000000000003';
 owner2 uuid:='20000000-0000-4000-8000-000000000004';
 business1 uuid:='30000000-0000-4000-8000-000000000001';
 business2 uuid:='30000000-0000-4000-8000-000000000002';
begin
 for i in 1..6 loop
  intake:=gen_random_uuid();
  insert into vetit_directory_intake.records(request_id,actor_id,batch_fingerprint,row_number,candidate_fingerprint,candidate)
  values(intake,issuer,repeat('a',64),i,lpad(i::text,64,'0'),jsonb_build_object('name','Synthetic private candidate '||i));
  -- 1: visible + associated, two offers. 2: expired + awaiting review.
  -- 3: withdrawn + offered, also expired. 4: visible without claim.
  -- 5: not released, accepted (must not count). 6: visible + accepted/rejected.
  if i<>5 then
   public_ref:=gen_random_uuid();
   insert into vetit_directory_publication.entries(public_id,request_id,intake_id,reviewer_id,evidence_ref,checked_on,name,category,city,state_region,country_code,business_phone,released_at,expires_at)
   values(public_ref,gen_random_uuid(),intake,reviewer,gen_random_uuid(),current_date-100,'Synthetic public contact '||i,'grooming',
    case when i in (1,2,3,6) then 'Chennai' else 'Mumbai' end,case when i in (1,2,3,6) then 'Tamil Nadu' else 'Maharashtra' end,'IN','+911111111111',
    clock_timestamp()-interval '100 days',clock_timestamp()+case when i in (2,3) then interval '-1 day' else interval '1 day' end);
   if i=3 then insert into vetit_directory_publication.withdrawals(public_id,request_id,reviewer_id,evidence_ref,reason) values(public_ref,gen_random_uuid(),reviewer,gen_random_uuid(),'stale');end if;
  end if;
  if i=4 then continue;end if;
  for j in 1..(case when i=1 then 2 else 1 end) loop
   claim:=gen_random_uuid();
   insert into vetit_directory_claims.offers(claim_id,intake_id,business_id,claimant_id,issuer_id,expires_at)
   values(claim,intake,case when j=1 then business1 else business2 end,case when j=1 then owner1 else owner2 end,issuer,clock_timestamp()+interval '14 days');
   if i<>3 then insert into vetit_directory_claims.acceptances(claim_id,claimant_id) values(claim,case when j=1 then owner1 else owner2 end);end if;
   if (i=1 and j=1) or i=6 then
    insert into vetit_directory_claims.decisions(claim_id,intake_id,decision_id,reviewer_id,outcome,evidence_ref,reason,ownership_checked,identity_checked,conflicts_checked)
    values(claim,intake,gen_random_uuid(),reviewer,case when i=1 then 'associated' else 'rejected' end,gen_random_uuid(),case when i=1 then 'ownership-confirmed' else 'ownership-not-established' end,true,true,true);
   end if;
  end loop;
 end loop;
end $fixture$;
set local role anon;
do $$ begin
 begin perform public.vetit_admin_directory_conversion(gen_random_uuid(),null,null);raise exception 'Anonymous aggregate access';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
do $test$
declare actor uuid:='20000000-0000-4000-8000-000000000002'; r jsonb; expected jsonb;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims','{"user_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_directory_conversion(actor,null,null)->>'state' is distinct from 'restricted' then raise exception 'Untrusted metadata';end if;
 perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":"true"}}',true);
 if public.vetit_admin_directory_conversion(actor,null,null)->>'state' is distinct from 'restricted' then raise exception 'String admin accepted';end if;
 perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_directory_conversion(gen_random_uuid(),null,null)->>'state' is distinct from 'restricted' then raise exception 'Wrong actor';end if;
 if public.vetit_admin_directory_conversion(actor,null,'Chennai')->>'state' is distinct from 'invalid_request' then raise exception 'City without state';end if;
 if public.vetit_admin_directory_conversion(actor,repeat('a',101),null)->>'state' is distinct from 'invalid_request' then raise exception 'Overlong region';end if;
 r:=public.vetit_admin_directory_conversion(actor,null,null);
 expected:='{"released":5,"visible":3,"expired":1,"withdrawn":1,"claimOffered":4,"claimAccepted":3,"ownershipAssociated":1,"awaitingReview":1,"associatedVisible":1}'::jsonb;
 if r->>'state' is distinct from 'available' or r->'counts' is distinct from expected then raise exception 'National counts incorrect: %',r;end if;
 if r->'contactEventsMeasured' is distinct from 'false'::jsonb or r->'bookingsMeasured' is distinct from 'false'::jsonb or r->'feesActivated' is distinct from 'false'::jsonb then raise exception 'Mislabelled commerce or contact metrics';end if;
 if r::text like '%Synthetic%' or r::text like '%911111111111%' or r::text like '%20000000-%' then raise exception 'Private individual data leaked';end if;
 r:=public.vetit_admin_directory_conversion(actor,' tamil nadu ','chennai');
 expected:='{"released":4,"visible":2,"expired":1,"withdrawn":1,"claimOffered":4,"claimAccepted":3,"ownershipAssociated":1,"awaitingReview":1,"associatedVisible":1}'::jsonb;
 if r->'counts' is distinct from expected then raise exception 'City count incorrect: %',r;end if;
 r:=public.vetit_admin_directory_conversion(actor,'Maharashtra',null);
 if r->'counts'->>'released' is distinct from '1' or r->'counts'->>'claimAccepted' is distinct from '0' then raise exception 'State or private research leaked';end if;
 r:=public.vetit_admin_directory_conversion(actor,'Maharashtra','Nagpur');
 if r->'counts' is distinct from '{"released":0,"visible":0,"expired":0,"withdrawn":0,"claimOffered":0,"claimAccepted":0,"ownershipAssociated":0,"awaitingReview":0,"associatedVisible":0}'::jsonb then raise exception 'Empty cohort incorrect';end if;
 begin perform 1 from vetit_directory_publication.entries;raise exception 'Staff direct row access';exception when insufficient_privilege then null;end;
end $test$;
reset role;
set local role vetit_directory_conversion_reader;
do $$ begin
 begin perform business_phone from vetit_directory_publication.entries;raise exception 'Contact access';exception when insufficient_privilege then null;end;
 begin perform claimant_id from vetit_directory_claims.offers;raise exception 'Claimant access';exception when insufficient_privilege then null;end;
 begin perform evidence_ref from vetit_directory_claims.decisions;raise exception 'Evidence access';exception when insufficient_privilege then null;end;
 begin perform 1 from vetit_directory_intake.records;raise exception 'Research access';exception when insufficient_privilege then null;end;
 begin perform 1 from public.bookings;raise exception 'Booking access';exception when insufficient_privilege then null;end;
 begin update vetit_directory_publication.entries set expires_at=clock_timestamp();raise exception 'Publication write';exception when insufficient_privilege then null;end;
 begin delete from public.payments;raise exception 'Payment write';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from vetit_directory_publication.entries)<>5 or (select count(*) from public.bookings)<>1 or (select count(*) from public.payments)<>1 or (select count(*) from public.provider_profiles where verified)<>1 then raise exception 'Unexpected side effects';end if;
 if pg_has_role('authenticated','vetit_directory_conversion_reader','MEMBER') then raise exception 'Reader membership leaked';end if;
end $$;
rollback;
