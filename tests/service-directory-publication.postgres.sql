\set ON_ERROR_STOP on
-- The preceding disposable intake/claim rehearsals initialize auth and fixtures.
\ir ../supabase/test-project/service-directory-publication.proposal.sql
begin;
set local role authenticated;
do $$
declare
 intake_actor uuid:='20000000-0000-4000-8000-000000000001'; reviewer uuid:='20000000-0000-4000-8000-000000000002';
 intake1 uuid:='10000000-0000-4000-8000-000000000001'; intake2 uuid:='10000000-0000-4000-8000-000000000002';
 intake3 uuid:='10000000-0000-4000-8000-000000000003'; intake4 uuid:='10000000-0000-4000-8000-000000000004'; intake5 uuid:='10000000-0000-4000-8000-000000000005';
 req1 uuid:='70000000-0000-4000-8000-000000000001'; req2 uuid:='70000000-0000-4000-8000-000000000002'; req3 uuid:='70000000-0000-4000-8000-000000000003'; req4 uuid:='70000000-0000-4000-8000-000000000004'; req5 uuid:='70000000-0000-4000-8000-000000000005';
 proof uuid:='60000000-0000-4000-8000-000000000001';
 candidate jsonb:=jsonb_build_object('name','Synthetic clinic','category','veterinary-clinic','city','Chennai','state','Tamil Nadu','countryCode','IN','businessPhone','+911111111111','website',null,'sourceUrl','https://example.invalid/contact','sourceType','business-website','checkedOn',to_char(current_date,'YYYY-MM-DD'),'reuseBasis','business-authorised');
 first jsonb; second jsonb; expired jsonb; result jsonb; public1 uuid; public2 uuid;
begin
 perform set_config('request.jwt.claim.sub',intake_actor::text,true);perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_record_directory_intake(intake_actor,intake1,repeat('a',64),1,repeat('b',64),candidate,true)->>'state' is distinct from 'recorded'
 or public.vetit_admin_record_directory_intake(intake_actor,intake2,repeat('a',64),2,repeat('c',64),candidate||'{"name":"Synthetic second clinic","businessPhone":"+912222222222"}',true)->>'state' is distinct from 'recorded'
 or public.vetit_admin_record_directory_intake(intake_actor,intake3,repeat('a',64),3,repeat('d',64),candidate||'{"name":"Synthetic private clinic"}',true)->>'state' is distinct from 'recorded'
 or public.vetit_admin_record_directory_intake(intake_actor,intake4,repeat('a',64),4,repeat('e',64),candidate||'{"sourceUrl":"https://second.invalid/contact"}',true)->>'state' is distinct from 'recorded'
 or public.vetit_admin_record_directory_intake(intake_actor,intake5,repeat('a',64),5,repeat('f',64),candidate||'{"name":"Synthetic expired clinic"}',true)->>'state' is distinct from 'recorded' then raise exception 'Intake fixture failure';end if;
 if public.vetit_admin_release_directory_contact(intake_actor,req1,intake1,proof,current_date,true,true,true,true,true)->>'state' is distinct from 'restricted' then raise exception 'Intake actor self-published';end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 if public.vetit_admin_release_directory_contact(intake_actor,req1,intake1,proof,current_date,true,true,true,true,true)->>'state' is distinct from 'restricted' then raise exception 'Mismatched actor';end if;
 if public.vetit_admin_release_directory_contact(reviewer,req1,intake1,proof,current_date,true,true,false,true,true)->>'state' is distinct from 'invalid_request' then raise exception 'Missing public-contact approval';end if;
 if public.vetit_admin_release_directory_contact(reviewer,req1,intake1,proof,current_date,true,true,true,false,true)->>'state' is distinct from 'invalid_request' then raise exception 'Missing removal readiness';end if;
 if public.vetit_admin_release_directory_contact(reviewer,req1,intake1,proof,current_date-8,true,true,true,true,true)->>'state' is distinct from 'invalid_request' then raise exception 'Stale review accepted';end if;
 if public.vetit_admin_release_directory_contact(reviewer,req1,intake1,proof,current_date+1,true,true,true,true,true)->>'state' is distinct from 'invalid_request' then raise exception 'Future review accepted';end if;
 first:=public.vetit_admin_release_directory_contact(reviewer,req1,intake1,proof,current_date,true,true,true,true,true);
 if first->'item'->>'status' is distinct from 'released' or first->'item'->'providerVerified' is distinct from 'false'::jsonb or first->'item'->'bookingEnabled' is distinct from 'false'::jsonb or first->'item'->'feesActivated' is distinct from 'false'::jsonb then raise exception 'Unsafe release: %',first;end if;
 public1:=(first->'item'->>'publicId')::uuid;
 if public1 in (intake1,req1,proof) then raise exception 'Private ID reused';end if;
 if public.vetit_admin_release_directory_contact(reviewer,req1,intake1,proof,current_date,true,true,true,true,true) is distinct from first then raise exception 'Replay changed release';end if;
 if public.vetit_admin_release_directory_contact(reviewer,req1,intake2,proof,current_date,true,true,true,true,true)->>'state' is distinct from 'conflict' then raise exception 'Request reassigned';end if;
 if public.vetit_admin_release_directory_contact(reviewer,req4,intake4,proof,current_date,true,true,true,true,true)->>'state' is distinct from 'conflict' then raise exception 'Cross-batch duplicate released';end if;
 second:=public.vetit_admin_release_directory_contact(reviewer,req2,intake2,proof,current_date,true,true,true,true,true);
 public2:=(second->'item'->>'publicId')::uuid;
 expired:=public.vetit_admin_release_directory_contact(reviewer,req5,intake5,proof,current_date,true,true,true,true,true);
 if second->'item'->>'status' is distinct from 'released' or expired->'item'->>'status' is distinct from 'released' then raise exception 'Fixture release failure';end if;
 perform set_config('vetit_publication.first',public1::text,true);perform set_config('vetit_publication.second',public2::text,true);
 perform set_config('vetit_publication.expired',expired->'item'->>'publicId',true);
 if public.vetit_admin_directory_contact_release(public1) is distinct from first then raise exception 'Release readback mismatch';end if;
 perform set_config('request.jwt.claims','{"user_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_directory_contact_release(public1)->>'state' is distinct from 'restricted' then raise exception 'Untrusted metadata admitted';end if;
 if public.vetit_admin_withdraw_directory_contact(reviewer,req3,public1,'privacy',proof,true)->>'state' is distinct from 'restricted' then raise exception 'Untrusted withdrawal';end if;
 begin perform 1 from vetit_directory_publication.entries;raise exception 'Direct contact table access';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- Superuser-only fixture simulates passage of time; operational roles cannot edit.
update vetit_directory_publication.entries set released_at=clock_timestamp()-interval '91 days',expires_at=clock_timestamp()-interval '1 day' where public_id=current_setting('vetit_publication.expired')::uuid;
set local role anon;
do $$
declare result jsonb; next_page jsonb; first uuid; row jsonb;
begin
 result:=public.vetit_directory_contact_search('Tamil Nadu','Chennai','veterinary-clinic',null,20);
 if result->>'state' is distinct from 'available' or jsonb_array_length(result->'items')<>2 or result->'hasMore' is distinct from 'false'::jsonb then raise exception 'Public visibility incorrect: %',result;end if;
 if result::text like '%Synthetic private clinic%' or result::text like '%Synthetic expired clinic%' or result::text like '%example.invalid%' or result::text like '%intakeId%' or result::text like '%evidence%' or result::text like '%businessId%' then raise exception 'Private or expired data leaked';end if;
 for row in select value from jsonb_array_elements(result->'items') loop
  if row->>'kind' is distinct from 'contact-only' or row->'providerVerified' is distinct from 'false'::jsonb or row->'bookingEnabled' is distinct from 'false'::jsonb or (select count(*) from jsonb_object_keys(row))<>12 then raise exception 'Unsafe public shape: %',row;end if;
 end loop;
 result:=public.vetit_directory_contact_search(' tamil nadu ','CHENNAI',null,null,1);
 if jsonb_array_length(result->'items')<>1 or result->'hasMore' is distinct from 'true'::jsonb then raise exception 'Cursor first page';end if;
 first:=(result->'items'->0->>'directoryId')::uuid;
 next_page:=public.vetit_directory_contact_search('Tamil Nadu','Chennai',null,first,1);
 if jsonb_array_length(next_page->'items')<>1 or next_page->'hasMore' is distinct from 'false'::jsonb or next_page->'items'->0->>'directoryId'=first::text then raise exception 'Cursor second page';end if;
 if jsonb_array_length(public.vetit_directory_contact_search('Tamil Nadu','Delhi',null,null,20)->'items')<>0 or jsonb_array_length(public.vetit_directory_contact_search('Tamil Nadu','Chennai','grooming',null,20)->'items')<>0 then raise exception 'Wrong location or category';end if;
 if public.vetit_directory_contact_search(null,'Chennai',null,null,20)->>'state' is distinct from 'invalid_request' or public.vetit_directory_contact_search('Tamil Nadu','Chennai',null,null,21)->>'state' is distinct from 'invalid_request'
 or public.vetit_directory_contact_search('Tamil Nadu','Chennai','fake',null,20)->>'state' is distinct from 'invalid_request' then raise exception 'Unbounded search accepted';end if;
 begin perform public.vetit_admin_directory_contact_release(first);raise exception 'Anon staff read allowed';exception when insufficient_privilege then null;end;
 begin perform 1 from vetit_directory_publication.entries;raise exception 'Anon direct table access';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true),set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
do $$
declare actor uuid:=auth.uid(); public1 uuid:=current_setting('vetit_publication.first')::uuid; req uuid:='80000000-0000-4000-8000-000000000001'; proof uuid:='60000000-0000-4000-8000-000000000001'; result jsonb;
begin
 result:=public.vetit_admin_withdraw_directory_contact(actor,req,public1,'incorrect-contact',proof,true);
 if result->'item'->>'status' is distinct from 'withdrawn' then raise exception 'Withdrawal failed: %',result;end if;
 if public.vetit_admin_withdraw_directory_contact(actor,req,public1,'incorrect-contact',proof,true) is distinct from result then raise exception 'Withdrawal replay changed';end if;
 if public.vetit_admin_withdraw_directory_contact(actor,req,public1,'privacy',proof,true)->>'state' is distinct from 'conflict' then raise exception 'Withdrawal overwritten';end if;
 if public.vetit_admin_directory_contact_release(public1) is distinct from result then raise exception 'Withdrawal readback';end if;
end $$;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
do $$ begin
 if public.vetit_admin_release_directory_contact(auth.uid(),'70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001',current_date,true,true,true,true,true)->'item'->>'status' is distinct from 'withdrawn' then raise exception 'Replayed release restored withdrawn contact';end if;
end $$;
reset role;
set local role anon;
do $$ declare r jsonb;begin
 r:=public.vetit_directory_contact_search('Tamil Nadu','Chennai',null,null,20);
 if jsonb_array_length(r->'items')<>1 or r->'items'->0->>'directoryId' is distinct from current_setting('vetit_publication.second') then raise exception 'Withdrawn contact still visible';end if;
end $$;
reset role;
set local role vetit_directory_public_reader;
do $$ begin
 begin perform intake_id from vetit_directory_publication.entries;raise exception 'Public reader private reference access';exception when insufficient_privilege then null;end;
 begin perform 1 from vetit_directory_intake.records;raise exception 'Public reader private intake access';exception when insufficient_privilege then null;end;
 begin perform 1 from public.provider_profiles;raise exception 'Public reader provider access';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role vetit_directory_release_writer;
do $$ begin
 begin update vetit_directory_publication.entries set name='Changed';raise exception 'Mutable release';exception when insufficient_privilege then null;end;
 begin delete from vetit_directory_publication.withdrawals;raise exception 'Mutable withdrawal';exception when insufficient_privilege then null;end;
 begin delete from public.payments;raise exception 'Release writer payment access';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from vetit_directory_publication.entries)<>3 or (select count(*) from vetit_directory_publication.withdrawals)<>1 or (select count(*) from public.provider_profiles where verified)<>1 or (select count(*) from public.bookings)<>1 or (select count(*) from public.payments)<>1 then raise exception 'Unexpected side effects';end if;
 if pg_has_role('authenticated','vetit_directory_release_writer','MEMBER') or pg_has_role('anon','vetit_directory_public_reader','MEMBER') then raise exception 'Role membership leaked';end if;
end $$;
rollback;
