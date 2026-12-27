-- Disposable Test-only release/withdrawal of exact reviewed disclosure text.
-- Requires product-return-policies.proposal.sql. No checkout acceptance or payment.
begin;
do $guard$ begin
 if (current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' and not (current_database()='vetit_payment_inbox_scratch' and to_regclass('vetit_stock.return_policy_registry_fixture') is not null)) or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;
create function vetit_return_policy.release_staff() returns boolean language sql stable set search_path='' as $$
 select vetit_return_policy.staff() and coalesce(auth.jwt()->'app_metadata'->>'vetit_policy_release'='true',false)
$$;
create table vetit_return_policy.release_drafts(
 release_id uuid primary key, variant_id uuid not null, release_no integer not null check(release_no>0),
 revision_id uuid not null references vetit_return_policy.drafts(revision_id) on delete restrict,
 locale text not null check(locale='en-IN'),
 disclosure_text text not null check(octet_length(disclosure_text) between 1 and 8192 and length(trim(disclosure_text))>0
  and translate(disclosure_text,E'\n\r\t','') !~ '[[:cntrl:]]'),
 disclosure_digest text not null check(disclosure_digest=encode(sha256(convert_to(disclosure_text,'UTF8')),'hex')),
 release_reference text not null check(release_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 author_id uuid not null references public.profiles(id) on delete restrict, recorded_at timestamptz not null default clock_timestamp(),
 unique(variant_id,release_no)
);
create table vetit_return_policy.release_decisions(
 release_id uuid primary key references vetit_return_policy.release_drafts(release_id) on delete restrict,
 reviewer_id uuid not null references public.profiles(id) on delete restrict,
 decision text not null check(decision in ('released','rejected')),
 approval_reference text not null check(approval_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 recorded_at timestamptz not null default clock_timestamp()
);
create table vetit_return_policy.release_withdrawals(
 release_id uuid primary key references vetit_return_policy.release_decisions(release_id) on delete restrict,
 actor_id uuid not null references public.profiles(id) on delete restrict,
 withdrawal_reference text not null check(withdrawal_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table vetit_return_policy.release_drafts enable row level security;
alter table vetit_return_policy.release_decisions enable row level security;
alter table vetit_return_policy.release_withdrawals enable row level security;
revoke all on vetit_return_policy.release_drafts,vetit_return_policy.release_decisions,vetit_return_policy.release_withdrawals from public,anon,authenticated,service_role;
grant select,insert on vetit_return_policy.release_drafts,vetit_return_policy.release_decisions,vetit_return_policy.release_withdrawals to vetit_return_policy_runtime;
create policy return_release_draft_read on vetit_return_policy.release_drafts for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_release_draft_insert on vetit_return_policy.release_drafts for insert to vetit_return_policy_runtime with check(vetit_return_policy.staff() and author_id=auth.uid());
create policy return_release_decision_read on vetit_return_policy.release_decisions for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_release_decision_insert on vetit_return_policy.release_decisions for insert to vetit_return_policy_runtime
 with check(vetit_return_policy.release_staff() and reviewer_id=auth.uid() and exists(select 1 from vetit_return_policy.release_drafts d where d.release_id=release_decisions.release_id and d.author_id<>auth.uid()));
create policy return_release_withdrawal_read on vetit_return_policy.release_withdrawals for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_release_withdrawal_insert on vetit_return_policy.release_withdrawals for insert to vetit_return_policy_runtime
 with check(vetit_return_policy.release_staff() and actor_id=auth.uid() and exists(select 1 from vetit_return_policy.release_decisions d where d.release_id=release_withdrawals.release_id and d.decision='released'));
-- Shared private catalogue projection. RLS still enforces the caller's role.
-- No authenticated/anon execution; the separate reader gets only scoped reads.
create or replace function vetit_return_policy.scope(p_variant uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('variantId',v.id,'listingId',l.id,'businessId',l.business_id,'categoryId',c.id,
  'categorySlug',c.slug,'categoryParent',c.parent_id,'title',l.title,'sku',v.seller_sku,'options',v.option_attributes,
  'variantActive',v.active_status,'listingStatus',l.moderation_status,'categoryStatus',c.moderation_status,
  'variantVersion',v.updated_at,'listingVersion',l.updated_at,'categoryVersion',c.updated_at,
  'availability',m.availability_status,'compliance',m.compliance_status,'marketCode','IN','currencyCode','INR')
 from public.product_variants v join public.listings l on l.id=v.listing_id and l.kind='product' and l.archived_at is null
 join public.categories c on c.id=l.category_id and c.kind in ('product','both')
 left join public.listing_markets m on m.listing_id=l.id and m.market_code='IN'
 where v.id=p_variant
$$;
grant select(id,is_active,archived_at,verification_status) on public.businesses to vetit_return_policy_runtime;
grant select(country_code,currency_code,market_status) on public.markets to vetit_return_policy_runtime;
create policy return_release_staff_businesses on public.businesses for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_release_staff_country on public.markets for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create function vetit_return_policy.release_eligible(s jsonb) returns boolean language sql stable set search_path='' as $$
 select coalesce(s->>'variantActive'='true' and s->>'listingStatus'='published' and s->>'categoryStatus'='active'
  and s->>'availability'='available' and s->>'compliance'='approved'
  and exists(select 1 from public.businesses b where b.id=(s->>'businessId')::uuid and b.is_active and b.archived_at is null and b.verification_status='verified')
  and exists(select 1 from public.markets m where m.country_code='IN' and m.currency_code='INR' and m.market_status='active'),false)
$$;
-- Staff-only workspace includes record history identifiers and exact text.
create function public.vetit_return_release_workspace(p_variant_id uuid) returns jsonb language plpgsql stable security definer set search_path='' set row_security=on as $$
declare s jsonb; d vetit_return_policy.drafts; a vetit_return_policy.release_drafts; b vetit_return_policy.release_decisions; w vetit_return_policy.release_withdrawals;
 candidate boolean;
begin
 if not vetit_return_policy.staff() then return jsonb_build_object('state','restricted');end if;
 s:=vetit_return_policy.scope(p_variant_id);
 select * into d from vetit_return_policy.drafts where variant_id=p_variant_id order by revision_no desc limit 1;
 select * into a from vetit_return_policy.release_drafts where variant_id=p_variant_id order by release_no desc limit 1;
 if s is null and a.release_id is null then return jsonb_build_object('state','not_found');end if;
 candidate:=coalesce(s=d.scope and vetit_return_policy.release_eligible(s) and exists(select 1 from vetit_return_policy.reviews r where r.revision_id=d.revision_id and r.decision='approved_candidate'),false);
 if a.release_id is not null then
  select * into b from vetit_return_policy.release_decisions where release_id=a.release_id;
  select * into w from vetit_return_policy.release_withdrawals where release_id=a.release_id;
 end if;
 return jsonb_build_object('state','available','variantId',p_variant_id,'scope',s,'scopeToken',vetit_return_policy.scope_token(s),
  'revisionId',d.revision_id,'candidateCurrent',candidate,'canRelease',vetit_return_policy.release_staff(),
  'latest',case when a.release_id is null then null else to_jsonb(a) end,
  'decision',case when b.release_id is null then null else to_jsonb(b) end,'withdrawal',case when w.release_id is null then null else to_jsonb(w) end,
  'releaseCurrent',coalesce(candidate and a.revision_id=d.revision_id and b.decision='released' and w.release_id is null,false));
end $$;
create function public.vetit_return_release_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare a vetit_return_policy.release_drafts; d vetit_return_policy.drafts; b vetit_return_policy.release_decisions; w vetit_return_policy.release_withdrawals;
 s jsonb; action text; variant uuid; release uuid; expected uuid; rev uuid; doc text; reference text; token text; text_digest text; n integer; actor uuid:=auth.uid();
begin
 if not vetit_return_policy.staff() then return jsonb_build_object('state','restricted');end if;
 if jsonb_typeof(p_command) is distinct from 'object' or octet_length(p_command::text)>20000
  or p_command->>'expectedActor' is distinct from actor::text then return jsonb_build_object('state','invalid_request');end if;
 action:=p_command->>'action';variant:=(p_command->>'variantId')::uuid;release:=(p_command->>'releaseId')::uuid;
 if variant is null or release is null or action is null or p_command->'confirmed' is distinct from 'true'::jsonb then return jsonb_build_object('state','invalid_request');end if;
 select count(*) into n from jsonb_object_keys(p_command);
 reference:=p_command->>'reference';
 if reference is null or reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$' then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-policy:'||variant::text,0));
 select * into a from vetit_return_policy.release_drafts where variant_id=variant order by release_no desc limit 1;
 if action='withdraw' then
  if not vetit_return_policy.release_staff() then return jsonb_build_object('state','restricted');end if;
  if n<>7 or not (p_command ?& array['action','variantId','releaseId','expectedActor','confirmed','reference','disclosureDigest']) or a.release_id is distinct from release or (p_command->>'disclosureDigest') is distinct from a.disclosure_digest then return jsonb_build_object('state','conflict');end if;
  select * into b from vetit_return_policy.release_decisions where release_id=release;
  if b.decision is distinct from 'released' then return jsonb_build_object('state','conflict');end if;
  select * into w from vetit_return_policy.release_withdrawals where release_id=release;
  if w.release_id is not null then
   if w.actor_id=actor and w.withdrawal_reference=reference then return jsonb_build_object('state','withdrawn','releaseId',release);end if;
   return jsonb_build_object('state','conflict');
  end if;
  insert into vetit_return_policy.release_withdrawals(release_id,actor_id,withdrawal_reference) values(release,actor,reference);
  return jsonb_build_object('state','withdrawn','releaseId',release);
 end if;
 s:=vetit_return_policy.scope(variant);
 select * into d from vetit_return_policy.drafts where variant_id=variant order by revision_no desc limit 1;
 rev:=(p_command->>'revisionId')::uuid;token:=p_command->>'scopeToken';
 if not vetit_return_policy.release_eligible(s) or d.revision_id is distinct from rev or d.scope is distinct from s or token is distinct from vetit_return_policy.scope_token(s)
  or not exists(select 1 from vetit_return_policy.reviews r where r.revision_id=d.revision_id and r.decision='approved_candidate') then return jsonb_build_object('state','conflict');end if;
 if action='stage' then
  expected:=(p_command->>'expectedReleaseId')::uuid;doc:=p_command->>'disclosureText';
  if n<>11 or not (p_command ?& array['action','variantId','releaseId','expectedActor','confirmed','reference','revisionId','scopeToken','expectedReleaseId','locale','disclosureText']) or p_command->>'locale' is distinct from 'en-IN' or doc is null or octet_length(doc) not between 1 and 8192 or length(trim(doc))=0 then return jsonb_build_object('state','invalid_request');end if;
  if a.release_id=release and a.author_id=actor and a.revision_id=rev and a.disclosure_text=doc and a.release_reference=reference then return jsonb_build_object('state','staged','releaseId',release);end if;
  if a.release_id is distinct from expected then return jsonb_build_object('state','conflict');end if;
  insert into vetit_return_policy.release_drafts(release_id,variant_id,release_no,revision_id,locale,disclosure_text,disclosure_digest,release_reference,author_id)
  values(release,variant,coalesce(a.release_no,0)+1,rev,'en-IN',doc,encode(sha256(convert_to(doc,'UTF8')),'hex'),reference,actor);
  return jsonb_build_object('state','staged','releaseId',release);
 elsif action in ('release','reject') then
  if not vetit_return_policy.release_staff() or a.author_id=actor then return jsonb_build_object('state','restricted');end if;
  text_digest:=p_command->>'disclosureDigest';
  if n<>9 or not (p_command ?& array['action','variantId','releaseId','expectedActor','confirmed','reference','revisionId','scopeToken','disclosureDigest']) or a.release_id is distinct from release or a.revision_id is distinct from rev or a.disclosure_digest is distinct from text_digest then return jsonb_build_object('state','conflict');end if;
  select * into b from vetit_return_policy.release_decisions where release_id=release;
  if b.release_id is not null then
   if b.reviewer_id=actor and b.decision=(case when action='release' then 'released' else 'rejected' end) and b.approval_reference=reference then return jsonb_build_object('state',b.decision,'releaseId',release);end if;
   return jsonb_build_object('state','conflict');
  end if;
  insert into vetit_return_policy.release_decisions(release_id,reviewer_id,decision,approval_reference) values(release,actor,case when action='release' then 'released' else 'rejected' end,reference);
  return jsonb_build_object('state',case when action='release' then 'released' else 'rejected' end,'releaseId',release);
 end if;
 return jsonb_build_object('state','invalid_request');
 exception when invalid_text_representation or check_violation or foreign_key_violation or not_null_violation then return jsonb_build_object('state','invalid_request');
 when unique_violation then return jsonb_build_object('state','conflict');
end $$;
-- Separate read-only no-login role; no staff private author/reference/limit fields.
create role vetit_return_policy_preview_runtime nologin noinherit nobypassrls;
grant usage on schema vetit_return_policy,public,auth to vetit_return_policy_preview_runtime;
grant execute on function auth.uid(),auth.jwt() to vetit_return_policy_preview_runtime;
grant select(id,listing_id,seller_sku,active_status,option_attributes,updated_at) on public.product_variants to vetit_return_policy_preview_runtime;
grant select(id,business_id,category_id,kind,title,moderation_status,archived_at,updated_at) on public.listings to vetit_return_policy_preview_runtime;
grant select(id,slug,kind,parent_id,moderation_status,updated_at) on public.categories to vetit_return_policy_preview_runtime;
grant select(listing_id,market_code,availability_status,compliance_status) on public.listing_markets to vetit_return_policy_preview_runtime;
grant select(id,is_active,archived_at,verification_status) on public.businesses to vetit_return_policy_preview_runtime;
grant select(country_code,currency_code,market_status) on public.markets to vetit_return_policy_preview_runtime;
create policy return_release_preview_variants on public.product_variants for select to vetit_return_policy_preview_runtime using(active_status);
create policy return_release_preview_listings on public.listings for select to vetit_return_policy_preview_runtime using(kind='product' and moderation_status='published' and archived_at is null);
create policy return_release_preview_categories on public.categories for select to vetit_return_policy_preview_runtime using(kind in ('product','both') and moderation_status='active');
create policy return_release_preview_markets on public.listing_markets for select to vetit_return_policy_preview_runtime using(market_code='IN' and availability_status='available' and compliance_status='approved');
create policy return_release_preview_businesses on public.businesses for select to vetit_return_policy_preview_runtime using(is_active and archived_at is null and verification_status='verified');
create policy return_release_preview_country on public.markets for select to vetit_return_policy_preview_runtime using(country_code='IN' and currency_code='INR' and market_status='active');
grant select(variant_id,revision_id,revision_no,scope) on vetit_return_policy.drafts to vetit_return_policy_preview_runtime;
grant select(release_id,variant_id,revision_id,release_no,locale,disclosure_text,disclosure_digest) on vetit_return_policy.release_drafts to vetit_return_policy_preview_runtime;
grant select(release_id,decision) on vetit_return_policy.release_decisions to vetit_return_policy_preview_runtime;
grant select(release_id) on vetit_return_policy.release_withdrawals to vetit_return_policy_preview_runtime;
create policy return_release_preview_drafts on vetit_return_policy.drafts for select to vetit_return_policy_preview_runtime using(true);
create policy return_release_preview_text on vetit_return_policy.release_drafts for select to vetit_return_policy_preview_runtime using(true);
create policy return_release_preview_decision on vetit_return_policy.release_decisions for select to vetit_return_policy_preview_runtime using(true);
create policy return_release_preview_withdrawn on vetit_return_policy.release_withdrawals for select to vetit_return_policy_preview_runtime using(true);
create function public.vetit_return_policy_previews(p_lines jsonb) returns jsonb language plpgsql stable security definer set search_path='' set row_security=on as $$
declare x record;s jsonb;out_rows jsonb:='[]'::jsonb;p jsonb;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then return jsonb_build_object('state','restricted');end if;
 if jsonb_typeof(p_lines) is distinct from 'array' then return jsonb_build_object('state','invalid_request');end if;
 if jsonb_array_length(p_lines) not between 1 and 50 then return jsonb_build_object('state','invalid_request');end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) as input_line(listing_id uuid,variant_id uuid) where input_line.listing_id is null or input_line.variant_id is null)
  or exists(select 1 from jsonb_to_recordset(p_lines) as input_line(listing_id uuid,variant_id uuid) group by input_line.listing_id,input_line.variant_id having count(*)>1)
 then return jsonb_build_object('state','invalid_request');end if;
 for x in select * from jsonb_to_recordset(p_lines) as x(listing_id uuid,variant_id uuid) loop
  s:=vetit_return_policy.scope(x.variant_id);p:=null;
  if vetit_return_policy.release_eligible(s) and s->>'listingId'=x.listing_id::text then
   select jsonb_build_object('state','released','releaseId',a.release_id,'policyRevision','RETURN-'||upper(a.revision_id::text),'locale',a.locale,'disclosureText',a.disclosure_text,'disclosureDigest',a.disclosure_digest) into p
   from vetit_return_policy.release_drafts a join vetit_return_policy.release_decisions b on b.release_id=a.release_id and b.decision='released'
   join vetit_return_policy.drafts d on d.revision_id=a.revision_id and d.variant_id=x.variant_id and d.scope=s
   where a.variant_id=x.variant_id and not exists(select 1 from vetit_return_policy.release_withdrawals w where w.release_id=a.release_id)
    and not exists(select 1 from vetit_return_policy.release_drafts n where n.variant_id=a.variant_id and n.release_no>a.release_no)
    and not exists(select 1 from vetit_return_policy.drafts n where n.variant_id=d.variant_id and n.revision_no>d.revision_no);
  end if;
  out_rows:=out_rows||jsonb_build_array(jsonb_build_object('listingId',x.listing_id,'variantId',x.variant_id)||coalesce(p,jsonb_build_object('state','review_required')));
 end loop;
 return jsonb_build_object('state','available','rows',out_rows);
 exception when invalid_text_representation or invalid_parameter_value then return jsonb_build_object('state','invalid_request');
end $$;
revoke all on function vetit_return_policy.release_staff(),vetit_return_policy.release_eligible(jsonb),vetit_return_policy.scope(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_return_policy.release_staff(),vetit_return_policy.release_eligible(jsonb),vetit_return_policy.scope(uuid) to vetit_return_policy_runtime;
grant execute on function vetit_return_policy.release_eligible(jsonb),vetit_return_policy.scope(uuid) to vetit_return_policy_preview_runtime;
grant create on schema public to vetit_return_policy_runtime,vetit_return_policy_preview_runtime;
alter function public.vetit_return_release_workspace(uuid) owner to vetit_return_policy_runtime;
alter function public.vetit_return_release_command(jsonb) owner to vetit_return_policy_runtime;
alter function public.vetit_return_policy_previews(jsonb) owner to vetit_return_policy_preview_runtime;
revoke create on schema public from vetit_return_policy_runtime,vetit_return_policy_preview_runtime;
revoke all on function public.vetit_return_release_workspace(uuid),public.vetit_return_release_command(jsonb),public.vetit_return_policy_previews(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vetit_return_release_workspace(uuid),public.vetit_return_release_command(jsonb),public.vetit_return_policy_previews(jsonb) to authenticated;
commit;
