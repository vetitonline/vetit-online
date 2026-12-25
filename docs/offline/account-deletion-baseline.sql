-- Synthetic, isolated authorization baseline, never hosted.
begin;
do $guard$ begin if current_database()<>'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1' then raise exception 'Disposable loopback database required'; end if; end $guard$;
create role anon nologin noinherit nobypassrls;
create role authenticated nologin noinherit nobypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable set search_path='' as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable set search_path='' as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
revoke all on function auth.uid(),auth.jwt() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid(),auth.jwt() to authenticated;
create table auth.users(id uuid primary key,email text not null);
create table public.synthetic_transactions(id uuid primary key,customer uuid not null references auth.users(id),state text not null);
revoke all on auth.users,public.synthetic_transactions from public,anon,authenticated;
commit;
