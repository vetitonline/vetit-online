\set ON_ERROR_STOP on
-- Run only after the disposable intake rehearsal created its auth and isolation fixtures.
do $guard$ begin
 if current_database()<>'vetit_directory_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback directory database required';end if;
end $guard$;
create table public.businesses(id uuid primary key,is_active boolean not null,archived_at timestamptz,country_code text not null);
create table public.business_memberships(business_id uuid references public.businesses,profile_id uuid,member_role text,membership_status text,primary key(business_id,profile_id));
alter table public.businesses enable row level security;
alter table public.business_memberships enable row level security;
insert into public.businesses values
 ('30000000-0000-4000-8000-000000000001',true,null,'IN'),('30000000-0000-4000-8000-000000000002',true,null,'IN'),
 ('30000000-0000-4000-8000-000000000003',false,null,'IN');
insert into public.business_memberships values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003','owner','active'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000004','owner','active'),
 ('30000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000003','owner','active');
\ir ../supabase/test-project/service-directory-claims.proposal.sql
begin;
set local role anon;
do $$ begin
 begin perform public.vetit_directory_claim('40000000-0000-4000-8000-000000000001');raise exception 'Anonymous claim read';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
do $$
declare
 issuer uuid:='20000000-0000-4000-8000-000000000001'; reviewer uuid:='20000000-0000-4000-8000-000000000002';
 owner1 uuid:='20000000-0000-4000-8000-000000000003'; owner2 uuid:='20000000-0000-4000-8000-000000000004';
 business1 uuid:='30000000-0000-4000-8000-000000000001'; business2 uuid:='30000000-0000-4000-8000-000000000002'; inactive uuid:='30000000-0000-4000-8000-000000000003';
 intake uuid:='10000000-0000-4000-8000-000000000001';
 claim1 uuid:='40000000-0000-4000-8000-000000000001'; claim2 uuid:='40000000-0000-4000-8000-000000000002'; claim3 uuid:='40000000-0000-4000-8000-000000000003';
 dec1 uuid:='50000000-0000-4000-8000-000000000001'; dec2 uuid:='50000000-0000-4000-8000-000000000002'; proof uuid:='60000000-0000-4000-8000-000000000001';
 candidate jsonb:=jsonb_build_object('name','Synthetic clinic','category','veterinary-clinic','city','Chennai','state','Tamil Nadu','countryCode','IN','businessPhone','+911111111111','website',null,'sourceUrl','https://example.invalid/contact','sourceType','business-website','checkedOn',to_char(current_date,'YYYY-MM-DD'),'reuseBasis','business-authorised');
 original jsonb; result jsonb; accepted jsonb; decided jsonb;
begin
 perform set_config('request.jwt.claim.sub',issuer::text,true);perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_record_directory_intake(issuer,intake,repeat('a',64),1,repeat('b',64),candidate,true)->>'state' is distinct from 'recorded' then raise exception 'Fixture failed';end if;
 if public.vetit_admin_offer_directory_claim(reviewer,claim1,intake,business1,owner1,true)->>'state' is distinct from 'restricted' then raise exception 'Actor mismatch';end if;
 if public.vetit_admin_offer_directory_claim(issuer,claim1,intake,business1,owner2,true)->>'state' is distinct from 'restricted' then raise exception 'Wrong membership';end if;
 if public.vetit_admin_offer_directory_claim(issuer,claim1,intake,inactive,owner1,true)->>'state' is distinct from 'restricted' then raise exception 'Inactive business';end if;
 if public.vetit_admin_offer_directory_claim(issuer,claim1,intake,business1,owner1,false)->>'state' is distinct from 'invalid_request' then raise exception 'Missing confirmation';end if;
 original:=public.vetit_admin_offer_directory_claim(issuer,claim1,intake,business1,owner1,true);
 if original->'item'->>'status' is distinct from 'offered' then raise exception 'Offer failed: %',original;end if;
 if public.vetit_admin_offer_directory_claim(issuer,claim1,intake,business1,owner1,true) is distinct from original then raise exception 'Offer replay changed';end if;
 if public.vetit_admin_offer_directory_claim(issuer,claim3,intake,business1,owner1,true)->>'state' is distinct from 'conflict' then raise exception 'Duplicate offer';end if;
 if public.vetit_admin_offer_directory_claim(issuer,claim2,intake,business2,owner2,true)->'item'->>'status' is distinct from 'offered' then raise exception 'Second claimant offer failed';end if;
 if public.vetit_admin_decide_directory_claim(issuer,claim1,dec1,'associated','ownership-confirmed',proof,true,true,true,true)->>'state' is distinct from 'restricted' then raise exception 'Issuer self-reviewed';end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 if public.vetit_admin_decide_directory_claim(reviewer,claim1,dec1,'associated','ownership-confirmed',proof,true,true,true,true)->>'state' is distinct from 'conflict' then raise exception 'Approval without claimant acceptance';end if;
 perform set_config('request.jwt.claim.sub',owner1::text,true);perform set_config('request.jwt.claims','{"user_metadata":{"vetit_admin":true}}',true);
 if public.vetit_directory_claim(claim2)->>'state' is distinct from 'restricted' or public.vetit_accept_directory_claim(owner1,claim2,business2,true)->>'state' is distinct from 'restricted' then raise exception 'Cross-owner access';end if;
 if public.vetit_admin_offer_directory_claim(owner1,claim3,intake,business1,owner1,true)->>'state' is distinct from 'restricted' then raise exception 'Owner issued claim';end if;
 if public.vetit_accept_directory_claim(owner1,claim1,business1,false)->>'state' is distinct from 'invalid_request' then raise exception 'Missing owner confirmation';end if;
 accepted:=public.vetit_accept_directory_claim(owner1,claim1,business1,true);
 if accepted->'item'->>'status' is distinct from 'awaiting-review' then raise exception 'Acceptance failed: %',accepted;end if;
 if public.vetit_accept_directory_claim(owner1,claim1,business1,true) is distinct from accepted then raise exception 'Acceptance replay changed';end if;
 if public.vetit_directory_claim(claim1) is distinct from accepted then raise exception 'Claim readback mismatch';end if;
 if accepted::text like '%Synthetic clinic%' or accepted::text like '%example.invalid%' or accepted::text like '%'||intake::text||'%' then raise exception 'Private research leaked';end if;
 begin perform 1 from vetit_directory_claims.offers;raise exception 'Direct claim read';exception when insufficient_privilege then null;end;
 begin perform vetit_directory_claims.active_owner(business2,owner2);raise exception 'Internal membership enumeration';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner2::text,true);
 if public.vetit_accept_directory_claim(owner2,claim2,business2,true)->'item'->>'status' is distinct from 'awaiting-review' then raise exception 'Second acceptance failed';end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_decide_directory_claim(reviewer,claim1,dec1,'associated','ownership-confirmed',proof,true,false,true,true)->>'state' is distinct from 'invalid_request' then raise exception 'Incomplete evidence accepted';end if;
 if public.vetit_admin_decide_directory_claim(reviewer,claim1,dec1,'associated','ownership-confirmed',proof,true,true,true,true)->>'state' is distinct from 'conflict' then raise exception 'Competing accepted claim not blocked';end if;
 if public.vetit_admin_decide_directory_claim(reviewer,claim2,dec2,'rejected','duplicate-or-conflict',proof,false,false,false,true)->'item'->>'status' is distinct from 'rejected' then raise exception 'Conflict disposition failed';end if;
 decided:=public.vetit_admin_decide_directory_claim(reviewer,claim1,dec1,'associated','ownership-confirmed',proof,true,true,true,true);
 if decided->'item'->>'status' is distinct from 'associated' or decided->'item'->'published' is distinct from 'false'::jsonb or decided->'item'->'providerVerified' is distinct from 'false'::jsonb
 or decided->'item'->'bookingEnabled' is distinct from 'false'::jsonb or decided->'item'->'feesActivated' is distinct from 'false'::jsonb then raise exception 'Unsafe decision: %',decided;end if;
 if public.vetit_admin_decide_directory_claim(reviewer,claim1,dec1,'associated','ownership-confirmed',proof,true,true,true,true) is distinct from decided then raise exception 'Decision replay changed';end if;
 if public.vetit_admin_decide_directory_claim(reviewer,claim2,dec2,'associated','ownership-confirmed',proof,true,true,true,true)->>'state' is distinct from 'conflict' then raise exception 'Rejected claim overwritten';end if;
 if public.vetit_admin_offer_directory_claim(reviewer,claim3,intake,business2,owner2,true)->>'state' is distinct from 'conflict' then raise exception 'Claim issued after association';end if;
 perform set_config('request.jwt.claim.sub',owner1::text,true);perform set_config('request.jwt.claims','{}',true);
 if public.vetit_directory_claim(claim1) is distinct from decided then raise exception 'Owner final readback mismatch';end if;
end $$;
reset role;
-- Membership revocation blocks subsequent account-scoped reads/acceptance.
update public.business_memberships set membership_status='inactive' where profile_id='20000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000003',true),set_config('request.jwt.claims','{}',true);
do $$ begin
 if public.vetit_directory_claim('40000000-0000-4000-8000-000000000001')->>'state' is distinct from 'restricted' then raise exception 'Revoked owner read';end if;
 if public.vetit_accept_directory_claim('20000000-0000-4000-8000-000000000003','40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',true)->>'state' is distinct from 'restricted' then raise exception 'Revoked owner accepted';end if;
end $$;
reset role;
set local role vetit_directory_claim_writer;
do $$ begin
 begin update vetit_directory_claims.decisions set outcome='rejected';raise exception 'Mutable claim decision';exception when insufficient_privilege then null;end;
 begin delete from public.business_memberships;raise exception 'Claim writer changes members';exception when insufficient_privilege then null;end;
 begin perform 1 from public.provider_profiles;raise exception 'Claim writer reads provider';exception when insufficient_privilege then null;end;
 begin delete from public.payments;raise exception 'Claim writer changes payments';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from vetit_directory_claims.offers)<>2 or (select count(*) from vetit_directory_claims.acceptances)<>2 or (select count(*) from vetit_directory_claims.decisions where outcome='associated')<>1
 or (select count(*) from public.provider_profiles where verified)<>1 or (select count(*) from public.bookings)<>1 or (select count(*) from public.payments)<>1 then raise exception 'Unexpected side effects';end if;
 if pg_has_role('authenticated','vetit_directory_claim_writer','MEMBER') then raise exception 'Writer membership leaked';end if;
end $$;
rollback;
