-- Disposable Test-only policy candidate registry. No publication, checkout
-- acceptance, financial/inventory mutation, or authority to decline claims.
begin;
do $guard$ begin
 if (current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' and not (current_database()='vetit_payment_inbox_scratch' and to_regclass('vetit_stock.return_policy_registry_fixture') is not null)) or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
create schema vetit_return_policy;
revoke all on schema vetit_return_policy from public,anon,authenticated,service_role;
create role vetit_return_policy_runtime nologin noinherit nobypassrls;
grant usage on schema vetit_return_policy,public,auth to vetit_return_policy_runtime;
grant execute on function auth.uid(),auth.jwt() to vetit_return_policy_runtime;
create function vetit_return_policy.staff() returns boolean language sql stable set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true' and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
$$;
grant select(id,listing_id,seller_sku,active_status,option_attributes,updated_at) on public.product_variants to vetit_return_policy_runtime;
grant select(id,business_id,category_id,kind,title,moderation_status,archived_at,updated_at) on public.listings to vetit_return_policy_runtime;
grant select(id,slug,kind,parent_id,moderation_status,updated_at) on public.categories to vetit_return_policy_runtime;
grant select(listing_id,market_code,availability_status,compliance_status) on public.listing_markets to vetit_return_policy_runtime;
create policy return_policy_variants on public.product_variants for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_policy_listings on public.listings for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_policy_categories on public.categories for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_policy_markets on public.listing_markets for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create function vetit_return_policy.scope(p_variant uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('variantId',v.id,'listingId',l.id,'businessId',l.business_id,'categoryId',c.id,
  'categorySlug',c.slug,'categoryParent',c.parent_id,'title',l.title,'sku',v.seller_sku,'options',v.option_attributes,
  'variantActive',v.active_status,'listingStatus',l.moderation_status,'categoryStatus',c.moderation_status,
  'variantVersion',v.updated_at,'listingVersion',l.updated_at,'categoryVersion',c.updated_at,
  'availability',m.availability_status,'compliance',m.compliance_status,'marketCode','IN','currencyCode','INR')
 from public.product_variants v join public.listings l on l.id=v.listing_id and l.kind='product' and l.archived_at is null
 join public.categories c on c.id=l.category_id and c.kind in ('product','both')
 left join public.listing_markets m on m.listing_id=l.id and m.market_code='IN'
 where v.id=p_variant and vetit_return_policy.staff()
$$;
create function vetit_return_policy.scope_token(s jsonb) returns text language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(s::text,'UTF8')),'hex')
$$;
-- Only these current category signals may even be considered routine.
create function vetit_return_policy.ordinary(s text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(s in ('pet-toys','pet-walking','aquatic-tanks','aquatic-filtration','bird-housing','bird-enrichment','small-animal-housing','herp-lighting','farm-equipment','equine-tack','poultry-housing','poultry-feeding-equipment'),false)
$$;
create table vetit_return_policy.drafts(
 revision_id uuid primary key, variant_id uuid not null,
 revision_no integer not null check(revision_no>0),
 scope jsonb not null check(jsonb_typeof(scope)='object' and scope->>'variantId'=variant_id::text),
 classification text not null check(classification in ('ordinary_nonregulated','sealed_consumable','sensitive_health','restricted','unclassified')),
 change_mind text not null check(change_mind in ('window','sealed_only','support_review')),
 window_days integer,
 automation_enabled boolean not null,
 auto_limit_minor bigint,
 reason_codes text[] not null,
 policy_reference text not null check(policy_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 author_id uuid not null references public.profiles(id) on delete restrict,
 recorded_at timestamptz not null default clock_timestamp(),
 unique(variant_id,revision_no),
 check((change_mind='support_review' and window_days is null) or (change_mind in ('window','sealed_only') and window_days is not null and window_days between 1 and 365)),
 check((classification='ordinary_nonregulated' and vetit_return_policy.ordinary(scope->>'categorySlug')) or change_mind='support_review' or (classification='sealed_consumable' and change_mind='sealed_only')),
 check((not automation_enabled and auto_limit_minor is null and cardinality(reason_codes)=0) or
  (automation_enabled and classification='ordinary_nonregulated' and vetit_return_policy.ordinary(scope->>'categorySlug')
    and change_mind='window' and auto_limit_minor is not null and auto_limit_minor between 1 and 9007199254740991
    and cardinality(reason_codes)=1 and reason_codes=array['changed_mind']::text[]))
);
create table vetit_return_policy.reviews(
 revision_id uuid primary key references vetit_return_policy.drafts(revision_id) on delete restrict,
 reviewer_id uuid not null references public.profiles(id) on delete restrict,
 decision text not null check(decision in ('approved_candidate','rejected_candidate')),
 review_reference text not null check(review_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table vetit_return_policy.drafts enable row level security;
alter table vetit_return_policy.reviews enable row level security;
revoke all on vetit_return_policy.drafts,vetit_return_policy.reviews from public,anon,authenticated,service_role;
grant select,insert on vetit_return_policy.drafts,vetit_return_policy.reviews to vetit_return_policy_runtime;
create policy return_policy_draft_read on vetit_return_policy.drafts for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_policy_draft_insert on vetit_return_policy.drafts for insert to vetit_return_policy_runtime with check(vetit_return_policy.staff() and author_id=auth.uid());
create policy return_policy_review_read on vetit_return_policy.reviews for select to vetit_return_policy_runtime using(vetit_return_policy.staff());
create policy return_policy_review_insert on vetit_return_policy.reviews for insert to vetit_return_policy_runtime with check(vetit_return_policy.staff() and reviewer_id=auth.uid() and exists(select 1 from vetit_return_policy.drafts d where d.revision_id=reviews.revision_id and d.author_id<>auth.uid()));
create function public.vetit_return_policy_workspace(p_variant_id uuid) returns jsonb language plpgsql stable security definer set search_path='' set row_security=on as $$
declare s jsonb; d vetit_return_policy.drafts; r vetit_return_policy.reviews;
begin
 if not vetit_return_policy.staff() then return jsonb_build_object('state','restricted');end if;
 s:=vetit_return_policy.scope(p_variant_id);
 if s is null then return jsonb_build_object('state','not_found');end if;
 select * into d from vetit_return_policy.drafts where variant_id=p_variant_id order by revision_no desc limit 1;
 if d.revision_id is not null then select * into r from vetit_return_policy.reviews where revision_id=d.revision_id;end if;
 return jsonb_build_object('state','available','scope',s,'scopeToken',vetit_return_policy.scope_token(s),
 'latest',case when d.revision_id is null then null else to_jsonb(d) end,'review',case when r.revision_id is null then null else to_jsonb(r) end,
 'draftCurrent',coalesce(s=d.scope,false),'candidateCurrent',coalesce(s=d.scope and r.decision='approved_candidate',false));
end $$;
create function public.vetit_save_return_policy_draft(p_variant_id uuid,p_expected_revision uuid,p_request_id uuid,p_scope_token text,
 p_classification text,p_change_mind text,p_window_days integer,p_automation_enabled boolean,p_auto_limit_minor bigint,p_policy_reference text,p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare s jsonb; d vetit_return_policy.drafts; latest vetit_return_policy.drafts; reasons text[];
begin
 if not vetit_return_policy.staff() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_variant_id is null or p_request_id is null or p_scope_token is null or p_scope_token !~ '^[0-9a-f]{64}$' or p_classification is null or p_change_mind is null
  or p_automation_enabled is null or p_policy_reference is null or p_policy_reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$' then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-policy:'||p_variant_id::text,0));
 s:=vetit_return_policy.scope(p_variant_id);
 if s is null or vetit_return_policy.scope_token(s)<>p_scope_token then return jsonb_build_object('state','conflict');end if;
 reasons:=case when p_automation_enabled then array['changed_mind']::text[] else array[]::text[] end;
 select * into latest from vetit_return_policy.drafts where variant_id=p_variant_id order by revision_no desc limit 1;
 select * into d from vetit_return_policy.drafts where revision_id=p_request_id;
 if d.revision_id is not null then
  if d.revision_id=latest.revision_id and d.variant_id=p_variant_id and d.author_id=auth.uid() and d.scope=s
    and d.classification=p_classification and d.change_mind=p_change_mind and d.window_days is not distinct from p_window_days
    and d.automation_enabled=p_automation_enabled and d.auto_limit_minor is not distinct from p_auto_limit_minor and d.policy_reference=p_policy_reference
  then return jsonb_build_object('state','saved','revisionId',d.revision_id);end if;
  return jsonb_build_object('state','conflict');
 end if;
 if latest.revision_id is distinct from p_expected_revision then return jsonb_build_object('state','conflict');end if;
 insert into vetit_return_policy.drafts(revision_id,variant_id,revision_no,scope,classification,change_mind,window_days,automation_enabled,auto_limit_minor,reason_codes,policy_reference,author_id)
 values(p_request_id,p_variant_id,coalesce(latest.revision_no,0)+1,s,p_classification,p_change_mind,p_window_days,p_automation_enabled,p_auto_limit_minor,reasons,p_policy_reference,auth.uid());
 return jsonb_build_object('state','saved','revisionId',p_request_id);
 exception when check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('state','invalid_request');
 when unique_violation then return jsonb_build_object('state','conflict');
end $$;
create function public.vetit_review_return_policy(p_variant_id uuid,p_revision_id uuid,p_scope_token text,p_decision text,p_review_reference text,p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare s jsonb; d vetit_return_policy.drafts; r vetit_return_policy.reviews;
begin
 if not vetit_return_policy.staff() or p_expected_actor is distinct from auth.uid() then return jsonb_build_object('state','restricted');end if;
 if p_variant_id is null or p_revision_id is null or p_scope_token is null or p_scope_token !~ '^[0-9a-f]{64}$' or p_decision is null or p_decision not in ('approved_candidate','rejected_candidate') or p_review_reference is null or p_review_reference !~ '^[A-Z0-9][A-Z0-9._-]{2,63}$' then return jsonb_build_object('state','invalid_request');end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-return-policy:'||p_variant_id::text,0));
 s:=vetit_return_policy.scope(p_variant_id);
 select * into d from vetit_return_policy.drafts where variant_id=p_variant_id order by revision_no desc limit 1;
 if s is null or d.revision_id is distinct from p_revision_id or d.scope is distinct from s or vetit_return_policy.scope_token(s)<>p_scope_token then return jsonb_build_object('state','conflict');end if;
 if d.author_id=auth.uid() then return jsonb_build_object('state','restricted');end if;
 select * into r from vetit_return_policy.reviews where revision_id=p_revision_id;
 if r.revision_id is not null then
  if r.reviewer_id=auth.uid() and r.decision=p_decision and r.review_reference=p_review_reference then return jsonb_build_object('state','reviewed','revisionId',r.revision_id);end if;
  return jsonb_build_object('state','conflict');
 end if;
 insert into vetit_return_policy.reviews(revision_id,reviewer_id,decision,review_reference) values(p_revision_id,auth.uid(),p_decision,p_review_reference);
 return jsonb_build_object('state','reviewed','revisionId',p_revision_id);
 exception when foreign_key_violation then return jsonb_build_object('state','invalid_request');
 when unique_violation then return jsonb_build_object('state','conflict');
end $$;
revoke all on all functions in schema vetit_return_policy from public,anon,authenticated,service_role;
grant execute on all functions in schema vetit_return_policy to vetit_return_policy_runtime;
grant create on schema public to vetit_return_policy_runtime;
alter function public.vetit_return_policy_workspace(uuid) owner to vetit_return_policy_runtime;
alter function public.vetit_save_return_policy_draft(uuid,uuid,uuid,text,text,text,integer,boolean,bigint,text,uuid) owner to vetit_return_policy_runtime;
alter function public.vetit_review_return_policy(uuid,uuid,text,text,text,uuid) owner to vetit_return_policy_runtime;
revoke create on schema public from vetit_return_policy_runtime;
revoke all on function public.vetit_return_policy_workspace(uuid),public.vetit_save_return_policy_draft(uuid,uuid,uuid,text,text,text,integer,boolean,bigint,text,uuid),public.vetit_review_return_policy(uuid,uuid,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.vetit_return_policy_workspace(uuid),public.vetit_save_return_policy_draft(uuid,uuid,uuid,text,text,text,integer,boolean,bigint,text,uuid),public.vetit_review_return_policy(uuid,uuid,text,text,text,uuid) to authenticated;
commit;
