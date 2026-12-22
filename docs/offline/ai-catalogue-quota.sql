-- Disposable Test proposal, never a hosted migration or paid AI activation.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable scratch database required'; end if; end; $guard$;
create role vetit_ai_quota_owner nologin noinherit nobypassrls;
create role vetit_ai_quota_executor nologin noinherit nobypassrls;
create schema vetit_ai authorization vetit_ai_quota_owner;
revoke all on schema vetit_ai from public;
grant usage on schema vetit_ai to vetit_ai_quota_executor;
create table vetit_ai.policy(singleton boolean primary key check(singleton),enabled boolean not null,
 user_limit integer not null check(user_limit between 1 and 10000),
 total_limit integer not null check(total_limit between 1 and 1000000 and total_limit>=user_limit));
create table vetit_ai.daily_total(day date primary key,used integer not null check(used>=0));
create table vetit_ai.daily_user(day date not null,user_id uuid not null,used integer not null check(used>=0),primary key(day,user_id));
alter table vetit_ai.policy owner to vetit_ai_quota_owner;
alter table vetit_ai.daily_total owner to vetit_ai_quota_owner;
alter table vetit_ai.daily_user owner to vetit_ai_quota_owner;
revoke all on all tables in schema vetit_ai from public,vetit_ai_quota_executor;
-- Disabled, synthetic placeholder limits only. No pricing or live quota decision.
insert into vetit_ai.policy values(true,false,1,1);
create function vetit_ai.reserve_catalogue_request(p_user uuid) returns boolean
language plpgsql security definer set search_path='' as $body$
declare cfg record; utc_day date; all_used integer; personal_used integer;
begin
 if current_database()<>'vetit_payment_inbox_scratch' or p_user is null then return false; end if;
 -- All admissions share the policy lock; a denied user spends no global quota.
 select enabled,user_limit,total_limit into cfg from vetit_ai.policy where singleton for update;
 if not found or not cfg.enabled then return false; end if;
 utc_day := (clock_timestamp() at time zone 'UTC')::date;
 select used into all_used from vetit_ai.daily_total where day=utc_day;
 select used into personal_used from vetit_ai.daily_user where day=utc_day and user_id=p_user;
 if coalesce(all_used,0)>=cfg.total_limit or coalesce(personal_used,0)>=cfg.user_limit then return false; end if;
 insert into vetit_ai.daily_total values(utc_day,1)
 on conflict(day) do update set used=vetit_ai.daily_total.used+1;
 insert into vetit_ai.daily_user values(utc_day,p_user,1)
 on conflict(day,user_id) do update set used=vetit_ai.daily_user.used+1;
 -- An admitted request is never refunded, even when a provider times out.
 return true;
end; $body$;
alter function vetit_ai.reserve_catalogue_request(uuid) owner to vetit_ai_quota_owner;
revoke all on function vetit_ai.reserve_catalogue_request(uuid) from public;
grant execute on function vetit_ai.reserve_catalogue_request(uuid) to vetit_ai_quota_executor;
commit;
