\set ON_ERROR_STOP on
do $guard$ begin
 if current_database() <> 'vetit_directory_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback directory database required';end if;
end $guard$;
create role anon nologin noinherit nobypassrls;
create role authenticated nologin noinherit nobypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable set search_path='' as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable set search_path='' as
$$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
revoke all on function auth.uid(),auth.jwt() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid(),auth.jwt() to authenticated;
create table public.provider_profiles(id integer primary key,verified boolean);
create table public.bookings(id integer primary key);
create table public.payments(id integer primary key);
insert into public.provider_profiles values(1,true);
insert into public.bookings values(1);
insert into public.payments values(1);
revoke all on public.provider_profiles,public.bookings,public.payments from public,anon,authenticated;
\ir ../supabase/test-project/service-directory-intake.proposal.sql
begin;
set local role anon;
do $$ begin
 begin perform public.vetit_admin_directory_intake('10000000-0000-4000-8000-000000000001');raise exception 'Anonymous unexpectedly read';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true),set_config('request.jwt.claims','{"user_metadata":{"vetit_admin":true}}',true);
do $$ declare result jsonb; begin
 result:=public.vetit_admin_directory_intake('10000000-0000-4000-8000-000000000001');
 if result->>'state' is distinct from 'restricted' then raise exception 'Untrusted metadata accepted';end if;
 begin perform 1 from vetit_directory_intake.records;raise exception 'Direct SELECT unexpectedly allowed';
 exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
do $$
declare
 actor uuid:='20000000-0000-4000-8000-000000000001'; other uuid:='20000000-0000-4000-8000-000000000002';
 request_id uuid:='10000000-0000-4000-8000-000000000001'; next_id uuid:='10000000-0000-4000-8000-000000000002';
 candidate jsonb:=jsonb_build_object('name','Synthetic clinic','category','veterinary-clinic','city','Chennai','state','Tamil Nadu','countryCode','IN','businessPhone','+911111111111','website',null,'sourceUrl','https://example.invalid/contact','sourceType','business-website','checkedOn',to_char(current_date,'YYYY-MM-DD'),'reuseBasis','business-authorised');
 result jsonb; original jsonb; bad jsonb;
begin
 if public.vetit_admin_record_directory_intake(other,request_id,repeat('a',64),1,repeat('b',64),candidate,true)->>'state' is distinct from 'restricted' then raise exception 'Wrong actor accepted';end if;
 foreach bad in array array[candidate||'{"published":true}'::jsonb,candidate||'{"price":100}'::jsonb,candidate||'{"sourceType":"directory-discovery"}'::jsonb,candidate||'{"reuseBasis":"not-reviewed"}'::jsonb,candidate||'{"checkedOn":"2026-02-30"}'::jsonb,candidate||'{"sourceUrl":"https://user:pass@example.invalid/"}'::jsonb,candidate||'{"sourceUrl":123}'::jsonb,candidate||'{"businessPhone":"+441234567890"}'::jsonb] loop
  if public.vetit_admin_record_directory_intake(actor,request_id,repeat('a',64),1,repeat('b',64),bad,true)->>'state' is distinct from 'invalid_request' then raise exception 'Invalid candidate accepted';end if;
 end loop;
 if public.vetit_admin_record_directory_intake(actor,request_id,repeat('a',64),1,repeat('b',64),candidate,false)->>'state' is distinct from 'invalid_request' then raise exception 'Missing confirmation accepted';end if;
 original:=public.vetit_admin_record_directory_intake(actor,request_id,repeat('a',64),1,repeat('b',64),candidate,true);
 if original->>'state' is distinct from 'recorded' or original->'item'->>'scope' is distinct from 'private-intake-only' or original->'item'->'candidate' is distinct from candidate
 or original->'item'->'published' is distinct from 'false'::jsonb or original->'item'->'ownershipVerified' is distinct from 'false'::jsonb or original->'item'->'bookingEnabled' is distinct from 'false'::jsonb then raise exception 'Invalid receipt';end if;
 result:=public.vetit_admin_record_directory_intake(actor,request_id,repeat('a',64),1,repeat('b',64),candidate,true);
 if result is distinct from original then raise exception 'Replay changed durable record';end if;
 if public.vetit_admin_record_directory_intake(actor,request_id,repeat('a',64),1,repeat('b',64),candidate||'{"name":"Changed"}'::jsonb,true)->>'state' is distinct from 'conflict' then raise exception 'Conflicting replay accepted';end if;
 if public.vetit_admin_record_directory_intake(actor,next_id,repeat('a',64),1,repeat('c',64),candidate,true)->>'state' is distinct from 'conflict' then raise exception 'Duplicate batch row accepted';end if;
 if public.vetit_admin_record_directory_intake(actor,next_id,repeat('c',64),2,repeat('b',64),candidate,true)->>'state' is distinct from 'conflict' then raise exception 'Duplicate fingerprint accepted';end if;
 if public.vetit_admin_directory_intake(request_id)->'item' is distinct from original->'item' then raise exception 'Readback mismatch';end if;
 begin perform 1 from vetit_directory_intake.records;raise exception 'Admin can bypass RPC';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',other::text,true);
 if public.vetit_admin_record_directory_intake(other,request_id,repeat('a',64),1,repeat('b',64),candidate,true)->>'state' is distinct from 'conflict' then raise exception 'Second actor replay accepted';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims','{}',true);
 if public.vetit_admin_directory_intake(request_id)->>'state' is distinct from 'restricted' then raise exception 'Non-admin read accepted';end if;
end $$;
reset role;
set local role vetit_directory_writer;
select set_config('request.jwt.claims','{"app_metadata":{"vetit_admin":true}}',true);
do $$ begin
 begin update vetit_directory_intake.records set candidate='{}';raise exception 'Mutable record';
 exception when insufficient_privilege then null;end;
 begin perform 1 from public.provider_profiles;raise exception 'Directory role can read providers';
 exception when insufficient_privilege then null;end;
 begin delete from public.payments;raise exception 'Directory role can change payments';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from vetit_directory_intake.records)<>1 or (select count(*) from public.provider_profiles where verified)<>1 or (select count(*) from public.bookings)<>1 or (select count(*) from public.payments)<>1 then raise exception 'Unexpected side effect';end if;
 if pg_has_role('authenticated','vetit_directory_writer','MEMBER') then raise exception 'Writer role membership leaked';end if;
end $$;
rollback;
