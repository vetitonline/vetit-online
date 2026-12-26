-- Disposable Test proposal only. No hosted migration or production enablement.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
create schema vetit_saved;
revoke all on schema vetit_saved from public,anon,authenticated,service_role;
create role vetit_saved_runtime nologin noinherit nobypassrls;
grant usage on schema vetit_saved,public,auth to vetit_saved_runtime;
grant execute on function auth.uid(),auth.jwt() to vetit_saved_runtime;
create function vetit_saved.member() returns boolean language sql stable security invoker set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true'
$$;
create table vetit_saved.providers(
 profile_id uuid not null references public.profiles(id) on delete cascade,
 business_id uuid not null references public.businesses(id) on delete cascade,
 created_at timestamptz not null default clock_timestamp(),
 primary key(profile_id,business_id)
);
alter table vetit_saved.providers enable row level security;
revoke all on public.favourites,vetit_saved.providers from public,anon,authenticated,service_role;
grant select(profile_id,listing_id,created_at),insert(profile_id,listing_id),delete on public.favourites to vetit_saved_runtime;
grant select(profile_id,business_id,created_at),insert(profile_id,business_id),delete on vetit_saved.providers to vetit_saved_runtime;
grant select(id,business_id,category_id,kind,title,slug,moderation_status,archived_at) on public.listings to vetit_saved_runtime;
grant select(id,display_name,is_active,archived_at,verification_status) on public.businesses to vetit_saved_runtime;
grant select(id,kind,moderation_status) on public.categories to vetit_saved_runtime;
grant select(country_code,currency_code,market_status) on public.markets to vetit_saved_runtime;
grant select(listing_id,market_code,availability_status,compliance_status) on public.listing_markets to vetit_saved_runtime;
grant select(business_id,published_status,credential_verification_status) on public.provider_profiles to vetit_saved_runtime;
create policy saved_public_listing on public.listings for select to vetit_saved_runtime using (kind='product' and moderation_status='published' and archived_at is null);
create policy saved_public_business on public.businesses for select to vetit_saved_runtime using (is_active and archived_at is null and verification_status='verified');
create policy saved_public_category on public.categories for select to vetit_saved_runtime using (moderation_status='active' and kind in ('product','both'));
create policy saved_public_market on public.markets for select to vetit_saved_runtime using (country_code='IN' and currency_code='INR' and market_status='active');
create policy saved_public_listing_market on public.listing_markets for select to vetit_saved_runtime using (market_code='IN' and availability_status='available' and compliance_status='approved');
create policy saved_public_provider on public.provider_profiles for select to vetit_saved_runtime using (published_status='published' and credential_verification_status='verified');
create function vetit_saved.public_target(k text,i uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select case k when 'product' then (
  select jsonb_build_object('title',l.title,'slug',case when char_length(l.slug)<=150 then l.slug end)
  from public.listings l join public.businesses b on b.id=l.business_id
  join public.categories c on c.id=l.category_id
  join public.listing_markets lm on lm.listing_id=l.id join public.markets m on m.country_code=lm.market_code
  where l.id=i and l.kind='product' and l.moderation_status='published' and l.archived_at is null
  and b.is_active and b.archived_at is null and b.verification_status='verified'
  and c.moderation_status='active' and c.kind in ('product','both')
  and lm.market_code='IN' and lm.availability_status='available' and lm.compliance_status='approved' and m.market_status='active' and m.currency_code='INR'
 ) when 'provider' then (
  select jsonb_build_object('title',b.display_name,'slug',null)
  from public.provider_profiles pp join public.businesses b on b.id=pp.business_id
  where pp.business_id=i and pp.published_status='published' and pp.credential_verification_status='verified'
  and b.is_active and b.archived_at is null and b.verification_status='verified'
  and exists(select 1 from public.markets m where m.country_code='IN' and m.currency_code='INR' and m.market_status='active')
 ) end
$$;
create policy saved_product_read on public.favourites for select to vetit_saved_runtime using (vetit_saved.member() and profile_id=auth.uid());
create policy saved_product_remove on public.favourites for delete to vetit_saved_runtime using (vetit_saved.member() and profile_id=auth.uid());
create policy saved_product_add on public.favourites for insert to vetit_saved_runtime with check (vetit_saved.member() and profile_id=auth.uid() and vetit_saved.public_target('product',listing_id) is not null);
create policy saved_provider_read on vetit_saved.providers for select to vetit_saved_runtime using (vetit_saved.member() and profile_id=auth.uid());
create policy saved_provider_remove on vetit_saved.providers for delete to vetit_saved_runtime using (vetit_saved.member() and profile_id=auth.uid());
create policy saved_provider_add on vetit_saved.providers for insert to vetit_saved_runtime with check (vetit_saved.member() and profile_id=auth.uid() and vetit_saved.public_target('provider',business_id) is not null);
create index saved_product_page_idx on public.favourites(profile_id,created_at desc,listing_id desc);
create index saved_provider_page_idx on vetit_saved.providers(profile_id,created_at desc,business_id desc);
create function vetit_saved.saved_at(k text,i uuid) returns timestamptz language sql stable security invoker set search_path='' as $$
 select case k when 'product' then (select created_at from public.favourites where profile_id=auth.uid() and listing_id=i)
 when 'provider' then (select created_at from vetit_saved.providers where profile_id=auth.uid() and business_id=i) end
$$;
create function vetit_saved.entry(k text,i uuid,a timestamptz) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('kind',k,'targetId',i,'saved',a is not null,'available',p is not null,'title',p->>'title','slug',p->>'slug','savedAt',a)
 from (select vetit_saved.public_target(k,i) p) q
$$;
create function public.vetit_my_favourites(p_query jsonb) returns jsonb language plpgsql stable security definer set search_path='' set row_security=on as $$
declare k text:=p_query->>'kind'; v text:=p_query->>'view'; i uuid; a timestamptz; ckind text; cid uuid; ca timestamptz; e jsonb; rows jsonb; more boolean;
begin
 if not vetit_saved.member() then return jsonb_build_object('state','restricted');end if;
 if jsonb_typeof(p_query) is distinct from 'object' then return jsonb_build_object('state','invalid_request');end if;
 if v='target' and k in ('product','provider') and p_query ? 'targetId' and p_query-'view'-'kind'-'targetId'='{}'::jsonb then
  i:=(p_query->>'targetId')::uuid;if i is null then return jsonb_build_object('state','invalid_request');end if;
  a:=vetit_saved.saved_at(k,i);e:=vetit_saved.entry(k,i,a);
  if a is null and e->>'available'='false' then return jsonb_build_object('state','not_found');end if;
  return jsonb_build_object('state','available','actorId',auth.uid(),'view','target','entry',e);
 elsif v='list' and k in ('all','product','provider') and p_query-'view'-'kind'-'beforeAt'-'beforeKind'-'beforeId'='{}'::jsonb then
  if p_query ?| array['beforeAt','beforeKind','beforeId'] then
   ca:=(p_query->>'beforeAt')::timestamptz;ckind:=p_query->>'beforeKind';cid:=(p_query->>'beforeId')::uuid;
   if ca is null or cid is null or ckind is null or ckind not in ('product','provider') or (k<>'all' and ckind<>k) then return jsonb_build_object('state','invalid_request');end if;
  end if;
  with candidates as (
   select 'product'::text kind,listing_id target_id,created_at from public.favourites where profile_id=auth.uid() and k in ('all','product')
   union all select 'provider',business_id,created_at from vetit_saved.providers where profile_id=auth.uid() and k in ('all','provider')
  ), page as (select * from candidates where ca is null or (created_at,kind,target_id)<(ca,ckind,cid) order by created_at desc,kind desc,target_id desc limit 26),
  first_page as (select * from page order by created_at desc,kind desc,target_id desc limit 25)
  select coalesce((select jsonb_agg(vetit_saved.entry(kind,target_id,created_at) order by created_at desc,kind desc,target_id desc) from first_page),'[]'::jsonb),(select count(*)>25 from page) into rows,more;
  return jsonb_build_object('state','available','actorId',auth.uid(),'view','list','rows',rows,'more',more);
 end if;
 return jsonb_build_object('state','invalid_request');
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then return jsonb_build_object('state','invalid_request');
end $$;
create function public.vetit_set_favourite(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare k text:=p_command->>'kind'; i uuid; s boolean; actor uuid:=auth.uid();
begin
 if not vetit_saved.member() then return jsonb_build_object('state','restricted');end if;
 if jsonb_typeof(p_command) is distinct from 'object' or k is null or k not in ('product','provider') or jsonb_typeof(p_command->'saved') is distinct from 'boolean' or p_command-'kind'-'targetId'-'saved'<>'{}'::jsonb then return jsonb_build_object('state','invalid_request');end if;
 i:=(p_command->>'targetId')::uuid;s:=(p_command->>'saved')::boolean;
 if i is null then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-favourites:'||actor::text,0));
 if s then
  if vetit_saved.public_target(k,i) is null then return jsonb_build_object('state','not_available');end if;
  if vetit_saved.saved_at(k,i) is null then
   if (select count(*) from public.favourites where profile_id=actor)+(select count(*) from vetit_saved.providers where profile_id=actor)>=100 then return jsonb_build_object('state','quota');end if;
   if k='product' then insert into public.favourites(profile_id,listing_id) values(actor,i) on conflict do nothing;
   else insert into vetit_saved.providers(profile_id,business_id) values(actor,i) on conflict do nothing;end if;
  end if;
 else
  if k='product' then delete from public.favourites where profile_id=actor and listing_id=i;
  else delete from vetit_saved.providers where profile_id=actor and business_id=i;end if;
 end if;
 return jsonb_build_object('state',case when s then 'saved' else 'removed' end,'actorId',actor,'kind',k,'targetId',i,'saved',s);
exception when invalid_text_representation then return jsonb_build_object('state','invalid_request');
end $$;
revoke all on all functions in schema vetit_saved from public,anon,authenticated,service_role;
grant execute on all functions in schema vetit_saved to vetit_saved_runtime;
grant create on schema public to vetit_saved_runtime;
alter function public.vetit_my_favourites(jsonb) owner to vetit_saved_runtime;
alter function public.vetit_set_favourite(jsonb) owner to vetit_saved_runtime;
revoke create on schema public from vetit_saved_runtime;
revoke all on function public.vetit_my_favourites(jsonb),public.vetit_set_favourite(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vetit_my_favourites(jsonb),public.vetit_set_favourite(jsonb) to authenticated;
commit;
