-- Run only on a freshly created disposable local database whose name begins
-- vetit_category_species_test. Requires existing anon and authenticated roles.
\set ON_ERROR_STOP on
do $$ begin
 if left(current_database(),length('vetit_category_species_test')) <> 'vetit_category_species_test' then
   raise exception 'Disposable category species test database required';
 end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
 select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
 select nullif(current_setting('request.jwt.claims',true),'')::jsonb
$$;
grant usage on schema auth to anon,authenticated;
create table public.categories(id uuid primary key,kind text not null,moderation_status text not null,updated_at timestamptz not null);
create table public.animal_species(id uuid primary key,is_active boolean not null);
create table public.category_species(category_id uuid references public.categories(id),species_id uuid references public.animal_species(id),primary key(category_id,species_id));
insert into public.categories values
 ('10000000-0000-4000-8000-000000000001','product','draft','2026-01-01T00:00:00Z'),
 ('10000000-0000-4000-8000-000000000002','product','active','2026-01-01T00:00:00Z');
insert into public.animal_species values
 ('20000000-0000-4000-8000-000000000001',true),
 ('20000000-0000-4000-8000-000000000002',false);
alter table public.categories enable row level security;
alter table public.animal_species enable row level security;
alter table public.category_species enable row level security;
create policy categories_admin_manage on public.categories for all to authenticated using (auth.jwt()->'app_metadata'->>'vetit_admin'='true') with check (auth.jwt()->'app_metadata'->>'vetit_admin'='true');
create policy species_admin_manage on public.animal_species for all to authenticated using (auth.jwt()->'app_metadata'->>'vetit_admin'='true') with check (auth.jwt()->'app_metadata'->>'vetit_admin'='true');
create policy category_species_admin_manage on public.category_species for all to authenticated using (auth.jwt()->'app_metadata'->>'vetit_admin'='true') with check (auth.jwt()->'app_metadata'->>'vetit_admin'='true');
grant select,insert,update,delete on public.categories,public.animal_species,public.category_species to authenticated;
\ir ../../supabase/test-project/development/admin-category-species.proposal.sql
set role anon;
do $$ begin
 perform public.admin_add_draft_category_species('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','2026-01-01T00:00:00Z');
 raise exception 'Anonymous mapping allowed';
exception when insufficient_privilege then null; end $$;
reset role;
set role authenticated;
set request.jwt.claims='{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","user_metadata":{"vetit_admin":true},"app_metadata":{}}';
do $$ begin
 perform public.admin_add_draft_category_species('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','2026-01-01T00:00:00Z');
 raise exception 'Untrusted metadata allowed';
exception when insufficient_privilege then null; end $$;
set request.jwt.claims='{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","app_metadata":{"vetit_admin":true}}';
do $$
declare
 r timestamptz;
begin
 begin
  perform public.admin_add_draft_category_species('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','2026-01-01T00:00:00Z');
  raise exception 'Active category was changed';
 exception when sqlstate 'PT409' then null; end;
 begin
  perform public.admin_add_draft_category_species('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','2026-01-01T00:00:00Z');
  raise exception 'Inactive species was linked';
 exception when sqlstate 'PT422' then null; end;
 perform public.admin_add_draft_category_species('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','2026-01-01T00:00:00Z');
 select updated_at into r from public.categories where id='10000000-0000-4000-8000-000000000001';
 if r<='2026-01-01T00:00:00Z' then raise exception 'Revision did not advance'; end if;
 begin
  perform public.admin_add_draft_category_species('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','2026-01-01T00:00:00Z');
  raise exception 'Stale mapping accepted';
 exception when sqlstate 'PT409' then null; end;
 perform public.admin_add_draft_category_species('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',r);
 if (select count(*) from public.category_species)<>1 then raise exception 'Duplicate or unexpected link'; end if;
 if (select moderation_status from public.categories where id='10000000-0000-4000-8000-000000000001')<>'draft' then raise exception 'Category was published'; end if;
end $$;
reset role;
