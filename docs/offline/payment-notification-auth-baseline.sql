-- Local identity only, after the combined payment fixtures. No hosted SQL.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable loopback database required';end if;
end $guard$;
create role anon nologin noinherit nobypassrls;
create role authenticated nologin noinherit nobypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable set search_path='' as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
revoke all on function auth.uid() from public;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
alter table public.orders enable row level security;
revoke all on public.orders from anon,authenticated;
commit;
