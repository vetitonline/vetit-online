\set ON_ERROR_STOP on
\ir ../supabase/test-project/service-directory-corrections.proposal.sql
begin;
set local role anon;
do $$ begin
 begin perform public.vetit_submit_directory_correction(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'remove','privacy',true);raise exception 'Anonymous submission allowed';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
do $test$
declare
 source_actor uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); customer uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 intake uuid:=gen_random_uuid(); entry uuid; req uuid:=gen_random_uuid(); second_req uuid:=gen_random_uuid(); decision uuid:=gen_random_uuid(); evidence uuid:=gen_random_uuid();
 candidate jsonb:=jsonb_build_object('name','Synthetic correction clinic','category','veterinary-clinic','city','Chennai','state','Tamil Nadu','countryCode','IN','businessPhone','+911111111111','website',null,'sourceUrl','https://example.invalid/contact','sourceType','business-website','checkedOn',to_char(current_date,'YYYY-MM-DD'),'reuseBasis','business-authorised');
 receipt jsonb; result jsonb; i integer; extra uuid;
begin
 perform set_config('request.jwt.claim.sub',source_actor::text,true);
 perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 result:=public.vetit_admin_record_directory_intake(source_actor,intake,repeat('a',64),1,repeat('b',64),candidate,true);
 if result->>'state' is distinct from 'recorded' then raise exception 'Fixture intake failed: %',result;end if;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 result:=public.vetit_admin_release_directory_contact(staff,gen_random_uuid(),intake,evidence,current_date,true,true,true,true,true);
 if result->>'state' is distinct from 'available' then raise exception 'Fixture release failed: %',result;end if;
 entry:=(result->'item'->>'publicId')::uuid;
 perform set_config('request.jwt.claim.sub',customer::text,true);
 perform set_config('request.jwt.claims','{"user_metadata":{"vetit_admin":true}}',true);
 if public.vetit_submit_directory_correction(other,req,entry,'remove','privacy',true)->>'state' is distinct from 'restricted' then raise exception 'Wrong actor accepted';end if;
 if public.vetit_submit_directory_correction(customer,req,entry,'remove','privacy',false)->>'state' is distinct from 'invalid_request' then raise exception 'Unconfirmed accepted';end if;
 if public.vetit_submit_directory_correction(customer,req,entry,'remove','personal details',true)->>'state' is distinct from 'invalid_request' then raise exception 'Free text accepted';end if;
 if public.vetit_submit_directory_correction(customer,req,intake,'remove','privacy',true)->>'state' is distinct from 'restricted' then raise exception 'Private intake ID accepted';end if;
 receipt:=public.vetit_submit_directory_correction(customer,req,entry,'remove','privacy',true);
 if receipt->>'state' is distinct from 'available' or receipt->'item'->>'status' is distinct from 'pending' or receipt->'item'->'publicationChangedByRequest' is distinct from 'false'::jsonb then raise exception 'Submission failed: %',receipt;end if;
 if receipt is distinct from public.vetit_submit_directory_correction(customer,req,entry,'remove','privacy',true) then raise exception 'Replay mismatch';end if;
 if public.vetit_submit_directory_correction(customer,req,entry,'correct','privacy',true)->>'state' is distinct from 'conflict' then raise exception 'Changed replay accepted';end if;
 if public.vetit_submit_directory_correction(customer,gen_random_uuid(),entry,'correct','incorrect-contact',true)->>'state' is distinct from 'duplicate_pending' then raise exception 'Duplicate pending';end if;
 if public.vetit_admin_pending_directory_corrections(null,null,20)->>'state' is distinct from 'restricted' then raise exception 'Untrusted staff metadata accepted';end if;
 if public.vetit_admin_resolve_directory_correction(customer,req,decision,evidence,'no-change',true,true)->>'state' is distinct from 'restricted' then raise exception 'Untrusted resolution';end if;
 if jsonb_array_length(public.vetit_directory_contact_search('Tamil Nadu','Chennai',null,null,20)->'items')<>1 then raise exception 'Request unexpectedly hid listing';end if;
 begin perform 1 from vetit_directory_corrections.requests;raise exception 'Direct request read allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',other::text,true);
 if public.vetit_directory_correction(req)->>'state' is distinct from 'restricted' then raise exception 'Cross-account read';end if;
 if public.vetit_submit_directory_correction(other,req,entry,'remove','privacy',true)->>'state' is distinct from 'conflict' then raise exception 'Cross-account replay';end if;
 result:=public.vetit_submit_directory_correction(other,second_req,entry,'correct','incorrect-contact',true);
 if result->>'state' is distinct from 'available' then raise exception 'Other reporter denied';end if;
 perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
 if public.vetit_admin_resolve_directory_correction(other,second_req,decision,evidence,'no-change',true,true)->>'state' is distinct from 'restricted' then raise exception 'Self-resolution';end if;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 result:=public.vetit_admin_pending_directory_corrections(null,null,1);
 if result->>'state' is distinct from 'available' or jsonb_array_length(result->'items')<>1 or result->'hasMore' is distinct from 'true'::jsonb then raise exception 'Staff queue incorrect: %',result;end if;
 result:=public.vetit_admin_pending_directory_corrections((result->'items'->0->>'submittedAt')::timestamptz,(result->'items'->0->>'requestId')::uuid,1);
 if result->'hasMore' is distinct from 'false'::jsonb or jsonb_array_length(result->'items')<>1 then raise exception 'Queue pagination failed';end if;
 if public.vetit_admin_resolve_directory_correction(staff,req,decision,evidence,'withdrawn',true,true)->>'state' is distinct from 'withdrawal_required' then raise exception 'False withdrawal accepted';end if;
 result:=public.vetit_admin_withdraw_directory_contact(staff,gen_random_uuid(),entry,'privacy',evidence,true);
 if result->>'state' is distinct from 'available' then raise exception 'Independent withdrawal failed';end if;
 receipt:=public.vetit_admin_resolve_directory_correction(staff,req,decision,evidence,'withdrawn',true,true);
 if receipt->'item'->>'status' is distinct from 'withdrawn' then raise exception 'Resolution failed';end if;
 if receipt is distinct from public.vetit_admin_resolve_directory_correction(staff,req,decision,evidence,'withdrawn',true,true) then raise exception 'Decision replay mismatch';end if;
 if public.vetit_admin_resolve_directory_correction(staff,req,decision,evidence,'no-change',true,true)->>'state' is distinct from 'conflict' then raise exception 'Mutable decision';end if;
 if jsonb_array_length(public.vetit_directory_contact_search('Tamil Nadu','Chennai',null,null,20)->'items')<>0 then raise exception 'Withdrawn entry still public';end if;
 -- Four more reviewed requests on the previously released ID reach the account quota.
 for i in 1..4 loop
  extra:=gen_random_uuid();
  perform set_config('request.jwt.claim.sub',customer::text,true);
  perform set_config('request.jwt.claims','{}',true);
  result:=public.vetit_submit_directory_correction(customer,extra,entry,'remove','privacy',true);
  if result->>'state' is distinct from 'available' then raise exception 'Quota prematurely reached';end if;
  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
  result:=public.vetit_admin_resolve_directory_correction(staff,extra,gen_random_uuid(),evidence,'withdrawn',true,true);
  if result->'item'->>'status' is distinct from 'withdrawn' then raise exception 'Quota fixture resolution failed';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',customer::text,true);
 perform set_config('request.jwt.claims','{}',true);
 if public.vetit_submit_directory_correction(customer,gen_random_uuid(),entry,'remove','privacy',true)->>'state' is distinct from 'rate_limited' then raise exception 'Quota bypass';end if;
 if public.vetit_submit_directory_correction(customer,req,entry,'remove','privacy',true)->'item'->>'status' is distinct from 'withdrawn' then raise exception 'Replay blocked by quota';end if;
 if public.vetit_directory_correction(req)->'item' ? 'evidenceRef' then raise exception 'Private evidence leaked';end if;
end $test$;
reset role;
set local role vetit_directory_correction_writer;
do $$ begin
 begin update vetit_directory_publication.entries set name='invalid';raise exception 'Publication mutable';exception when insufficient_privilege then null;end;
 begin delete from vetit_directory_corrections.requests;raise exception 'Requests mutable';exception when insufficient_privilege then null;end;
 begin delete from public.payments;raise exception 'Payment access';exception when insufficient_privilege then null;end;
 begin perform 1 from public.provider_profiles;raise exception 'Provider access';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from vetit_directory_corrections.requests)<>6 or (select count(*) from vetit_directory_corrections.resolutions)<>5 then raise exception 'Unexpected request counts';end if;
 if (select count(*) from public.provider_profiles where verified)<>1 or (select count(*) from public.bookings)<>1 or (select count(*) from public.payments)<>1 then raise exception 'Unexpected commercial side effect';end if;
 if pg_has_role('authenticated','vetit_directory_correction_writer','MEMBER') then raise exception 'Writer membership leaked';end if;
end $$;
rollback;
