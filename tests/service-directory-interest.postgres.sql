\set ON_ERROR_STOP on
\ir ../supabase/test-project/service-directory-interest.proposal.sql
begin;
set local role anon;
do $$ begin
 begin perform public.vetit_submit_directory_interest(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),true);raise exception 'Anonymous interest';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
do $test$
declare
 issuer uuid:='20000000-0000-4000-8000-000000000001'; staff uuid:='20000000-0000-4000-8000-000000000002';
 owner1 uuid:='20000000-0000-4000-8000-000000000003'; owner2 uuid:='20000000-0000-4000-8000-000000000004';
 newcomer uuid:=gen_random_uuid(); business1 uuid:='30000000-0000-4000-8000-000000000001'; business2 uuid:='30000000-0000-4000-8000-000000000002';
 intake uuid:=gen_random_uuid(); intake2 uuid:=gen_random_uuid(); entry uuid; entry2 uuid;
 request1 uuid:=gen_random_uuid(); request2 uuid:=gen_random_uuid(); decision uuid:=gen_random_uuid(); evidence uuid:=gen_random_uuid();
 claim1 uuid:=gen_random_uuid(); claim2 uuid:=gen_random_uuid(); wrong_contact_claim uuid:=gen_random_uuid(); extra uuid; i integer;
 candidate jsonb:=jsonb_build_object('name','Synthetic interest clinic','category','veterinary-clinic','city','Chennai','state','Tamil Nadu','countryCode','IN','businessPhone','+911111111111','website',null,'sourceUrl','https://example.invalid/contact','sourceType','business-website','checkedOn',to_char(current_date,'YYYY-MM-DD'),'reuseBasis','business-authorised');
 r jsonb; original jsonb;
begin
 perform set_config('request.jwt.claim.sub',issuer::text,true);perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_record_directory_intake(issuer,intake,repeat('a',64),1,repeat('b',64),candidate,true)->>'state' is distinct from 'recorded' then raise exception 'Intake fixture';end if;
 if public.vetit_admin_record_directory_intake(issuer,intake2,repeat('a',64),2,repeat('c',64),candidate||'{"name":"Synthetic second clinic"}'::jsonb,true)->>'state' is distinct from 'recorded' then raise exception 'Second intake fixture';end if;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 r:=public.vetit_admin_release_directory_contact(staff,gen_random_uuid(),intake,evidence,current_date,true,true,true,true,true);entry:=(r->'item'->>'publicId')::uuid;
 r:=public.vetit_admin_release_directory_contact(staff,gen_random_uuid(),intake2,evidence,current_date,true,true,true,true,true);entry2:=(r->'item'->>'publicId')::uuid;
 if entry is null or entry2 is null then raise exception 'Release fixtures';end if;
 perform set_config('request.jwt.claim.sub',newcomer::text,true);perform set_config('request.jwt.claims','{"user_metadata":{"vetit_admin":true}}',true);
 if public.vetit_submit_directory_interest(owner1,request1,entry,true)->>'state' is distinct from 'restricted' then raise exception 'Wrong actor';end if;
 if public.vetit_submit_directory_interest(newcomer,request1,entry,false)->>'state' is distinct from 'invalid_request' then raise exception 'Unconfirmed interest';end if;
 if public.vetit_submit_directory_interest(newcomer,request1,intake,true)->>'state' is distinct from 'restricted' then raise exception 'Private research accepted';end if;
 original:=public.vetit_submit_directory_interest(newcomer,request1,entry,true);
 if original->'item'->>'status' is distinct from 'pending' or original->'item'->'feesActivated' is distinct from 'false'::jsonb or original->'item'->'providerVerified' is distinct from 'false'::jsonb then raise exception 'New account without business denied: %',original;end if;
 if original is distinct from public.vetit_submit_directory_interest(newcomer,request1,entry,true) then raise exception 'Replay differs';end if;
 if public.vetit_submit_directory_interest(newcomer,gen_random_uuid(),entry,true)->>'state' is distinct from 'duplicate_pending' then raise exception 'Duplicate open interest';end if;
 if public.vetit_admin_pending_directory_interest(null,null,20)->>'state' is distinct from 'restricted' then raise exception 'Untrusted staff metadata';end if;
 if public.vetit_admin_resolve_directory_interest(newcomer,request1,decision,evidence,'closed','not-interested',null,true,true)->>'state' is distinct from 'restricted' then raise exception 'Reporter staff decision';end if;
 if original::text like '%'||newcomer::text||'%' or original::text like '%'||intake::text||'%' then raise exception 'Receipt leaks private refs';end if;
 perform set_config('request.jwt.claim.sub',owner1::text,true);perform set_config('request.jwt.claims','{}',true);
 if public.vetit_directory_interest(request1)->>'state' is distinct from 'restricted' or public.vetit_withdraw_directory_interest(owner1,request1,decision,true)->>'state' is distinct from 'restricted' then raise exception 'Cross-account access';end if;
 if public.vetit_submit_directory_interest(owner1,request2,entry,true)->'item'->>'status' is distinct from 'pending' then raise exception 'Owner request failed';end if;
 perform set_config('request.jwt.claim.sub',staff::text,true);perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 r:=public.vetit_admin_pending_directory_interest(null,null,1);
 if r->'hasMore' is distinct from 'true'::jsonb or jsonb_array_length(r->'items')<>1 or r->'items'->0->>'requesterId' is distinct from newcomer::text or r->'items'->0->>'intakeId' is distinct from intake::text then raise exception 'Queue invalid: %',r;end if;
 r:=public.vetit_admin_pending_directory_interest((r->'items'->0->>'submittedAt')::timestamptz,(r->'items'->0->>'requestId')::uuid,1);
 if r->'hasMore' is distinct from 'false'::jsonb or r->'items'->0->>'requestId' is distinct from request2::text then raise exception 'Queue cursor failed';end if;
 if public.vetit_admin_resolve_directory_interest(staff,request2,decision,evidence,'claim-linked','claim-coordinated',claim1,true,true)->>'state' is distinct from 'claim_required' then raise exception 'Nonexistent claim accepted';end if;
 if public.vetit_admin_offer_directory_claim(staff,claim1,intake,business1,owner1,true)->'item'->>'status' is distinct from 'offered' then raise exception 'Claim fixture';end if;
 if public.vetit_admin_offer_directory_claim(staff,claim2,intake,business2,owner2,true)->'item'->>'status' is distinct from 'offered' then raise exception 'Other claimant fixture';end if;
 if public.vetit_admin_offer_directory_claim(staff,wrong_contact_claim,intake2,business1,owner1,true)->'item'->>'status' is distinct from 'offered' then raise exception 'Other contact fixture';end if;
 if public.vetit_admin_resolve_directory_interest(staff,request2,decision,evidence,'claim-linked','claim-coordinated',claim2,true,true)->>'state' is distinct from 'claim_required' then raise exception 'Wrong claimant link';end if;
 if public.vetit_admin_resolve_directory_interest(staff,request2,decision,evidence,'claim-linked','claim-coordinated',wrong_contact_claim,true,true)->>'state' is distinct from 'claim_required' then raise exception 'Wrong intake link';end if;
 r:=public.vetit_admin_resolve_directory_interest(staff,request2,decision,evidence,'claim-linked','claim-coordinated',claim1,true,true);
 if r->'item'->>'status' is distinct from 'claim-linked' or r->'item'->>'claimId' is distinct from claim1::text or r->'item'->'ownershipVerified' is distinct from 'false'::jsonb then raise exception 'Link failed: %',r;end if;
 if r is distinct from public.vetit_admin_resolve_directory_interest(staff,request2,decision,evidence,'claim-linked','claim-coordinated',claim1,true,true) then raise exception 'Link replay differs';end if;
 if public.vetit_admin_resolve_directory_interest(staff,request2,decision,evidence,'closed','not-interested',null,true,true)->>'state' is distinct from 'conflict' then raise exception 'Link mutable';end if;
 perform set_config('request.jwt.claim.sub',owner1::text,true);perform set_config('request.jwt.claims','{}',true);
 if public.vetit_directory_interest(request2)->'item'->>'claimId' is distinct from claim1::text then raise exception 'Owner claim handoff missing';end if;
 if public.vetit_directory_claim(claim1)->'item'->>'status' is distinct from 'offered' then raise exception 'Interest accepted actual claim';end if;
 if public.vetit_withdraw_directory_interest(owner1,request2,gen_random_uuid(),true)->>'state' is distinct from 'conflict' then raise exception 'Interest revoked linked claim';end if;
 perform set_config('request.jwt.claim.sub',newcomer::text,true);
 decision:=gen_random_uuid();r:=public.vetit_withdraw_directory_interest(newcomer,request1,decision,true);
 if r->'item'->>'status' is distinct from 'closed' or r->'item'->>'reason' is distinct from 'requester-withdrew' then raise exception 'Opt-out failed: %',r;end if;
 if r is distinct from public.vetit_withdraw_directory_interest(newcomer,request1,decision,true) then raise exception 'Opt-out replay differs';end if;
 for i in 1..4 loop
  extra:=gen_random_uuid();
  if public.vetit_submit_directory_interest(newcomer,extra,entry,true)->'item'->>'status' is distinct from 'pending' then raise exception 'Quota premature';end if;
  if public.vetit_withdraw_directory_interest(newcomer,extra,gen_random_uuid(),true)->'item'->>'status' is distinct from 'closed' then raise exception 'Opt-out failed';end if;
 end loop;
 if public.vetit_submit_directory_interest(newcomer,gen_random_uuid(),entry,true)->>'state' is distinct from 'rate_limited' then raise exception 'Quota bypass';end if;
 if public.vetit_submit_directory_interest(newcomer,request1,entry,true)->'item'->>'status' is distinct from 'closed' then raise exception 'Quota blocks replay';end if;
 perform set_config('request.jwt.claim.sub',staff::text,true);perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_withdraw_directory_contact(staff,gen_random_uuid(),entry2,'owner-request',evidence,true)->>'state' is distinct from 'available' then raise exception 'Withdrawal fixture';end if;
 perform set_config('request.jwt.claim.sub',owner2::text,true);perform set_config('request.jwt.claims','{}',true);
 if public.vetit_submit_directory_interest(owner2,gen_random_uuid(),entry2,true)->>'state' is distinct from 'restricted' then raise exception 'Withdrawn entry accepted';end if;
end $test$;
reset role;
set local role vetit_directory_interest_writer;
do $$ begin
 begin perform business_phone from vetit_directory_publication.entries;raise exception 'Contact access';exception when insufficient_privilege then null;end;
 begin perform evidence_ref from vetit_directory_claims.decisions;raise exception 'Private proof access';exception when insufficient_privilege then null;end;
 begin update vetit_directory_claims.offers set expires_at=clock_timestamp();raise exception 'Interest can change actual claim';exception when insufficient_privilege then null;end;
 begin delete from vetit_directory_interest.requests;raise exception 'Interest mutable';exception when insufficient_privilege then null;end;
 begin delete from public.payments;raise exception 'Payment access';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from vetit_directory_interest.requests)<>6 or (select count(*) from vetit_directory_interest.dispositions)<>6 or (select count(*) from vetit_directory_claims.acceptances)<>0
 or (select count(*) from public.bookings)<>1 or (select count(*) from public.payments)<>1 or (select count(*) from public.provider_profiles where verified)<>1 then raise exception 'Unexpected side effects';end if;
 if pg_has_role('authenticated','vetit_directory_interest_writer','MEMBER') then raise exception 'Writer membership leaked';end if;
end $$;
rollback;
