-- REVIEW-ONLY candidate: isolated Test rehearsal before any hosted application.
-- No order, reservation, on-hand quantity or inventory movement changes.
begin;
create schema vetit_stock_health;
revoke all on schema vetit_stock_health from public,anon,authenticated;
create table vetit_stock_health.threshold_events(
 id bigint generated always as identity primary key,
 stock_id uuid not null references public.inventory_levels(id) on delete cascade,
 actor_id uuid references public.profiles(id) on delete set null,
 previous_threshold integer, new_threshold integer,
 changed_at timestamptz not null,
 check(previous_threshold is null or previous_threshold>=0),
 check(new_threshold is null or new_threshold>=0),
 check(previous_threshold is distinct from new_threshold)
);
alter table vetit_stock_health.threshold_events enable row level security;
revoke all on vetit_stock_health.threshold_events from public,anon,authenticated;
-- Rehearse index build/locking separately before any hosted migration.
create index inventory_levels_stock_health_idx on public.inventory_levels(business_id,id);
create index inventory_levels_stock_attention_idx on public.inventory_levels(business_id,id)
 where quantity_on_hand=quantity_reserved or (low_stock_threshold is not null and quantity_on_hand-quantity_reserved<=low_stock_threshold);
create index stock_threshold_events_stock_idx on vetit_stock_health.threshold_events(stock_id,changed_at desc);

-- Exact SKU lookup is optional and stays inside authorized business scopes.
create index product_variants_stock_health_sku_idx on public.product_variants(seller_sku collate "C",id) where active_status;
create function public.vetit_seller_stock_health_search(p_view text,p_after_id uuid,p_sku text)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare actor uuid:=auth.uid(); scopes uuid[]; result jsonb; next_id uuid;
begin
 if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_view is null or p_view not in ('attention','all') then raise exception 'Invalid stock view' using errcode='22023'; end if;
 if p_sku is not null and (char_length(p_sku) not between 1 and 128 or p_sku<>btrim(p_sku) or p_sku ~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]' or p_sku ~ ('['||chr(127)||'-'||chr(159)||']')) then raise exception 'Invalid SKU filter' using errcode='22023'; end if;
 select coalesce(array_agg(s.id),'{}'::uuid[]) into scopes from (
  select b.id from public.business_memberships m join public.businesses b on b.id=m.business_id
  where m.profile_id=actor and m.membership_status='active' and m.member_role in ('owner','admin','fulfillment_manager')
  and b.is_active and b.archived_at is null order by b.id limit 101
 ) s;
 if cardinality(scopes)=0 or cardinality(scopes)>100 then
  return jsonb_build_object('state','restricted','actorId',actor,'view',p_view,'rows','[]'::jsonb,'nextAfter',null) || case when p_sku is null then '{}'::jsonb else jsonb_build_object('skuFilter',p_sku) end;
 end if;
 -- Per-business keyset scans bound the combined candidate set. Keep the
 -- attention predicate identical to the partial index; no global offset scan.
 with candidates as (
  select r.* from unnest(scopes) s(business_id) cross join lateral (
   select i.id,i.business_id,i.product_variant_id,i.stock_location,i.quantity_on_hand,i.quantity_reserved,
    i.low_stock_threshold,i.updated_at,v.seller_sku,l.title,b.display_name
   from (
    select il.* from public.inventory_levels il where p_view='all' and il.business_id=s.business_id and (p_after_id is null or il.id>p_after_id)
    union all
    select il.* from public.inventory_levels il where p_view='attention' and il.business_id=s.business_id and (p_after_id is null or il.id>p_after_id)
     and (il.quantity_on_hand=il.quantity_reserved or (il.low_stock_threshold is not null and il.quantity_on_hand-il.quantity_reserved<=il.low_stock_threshold))
   ) i join public.product_variants v on v.id=i.product_variant_id and v.active_status and (p_sku is null or v.seller_sku collate "C"=p_sku collate "C")
   join public.listings l on l.id=v.listing_id and l.business_id=i.business_id and l.kind='product' and l.archived_at is null
   join public.businesses b on b.id=i.business_id and b.is_active and b.archived_at is null
   order by i.id limit 26
  ) r order by r.id limit 26
 ), numbered as (
  select c.*,row_number() over(order by c.id) as rn from candidates c
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',id,'businessId',business_id,'variantId',product_variant_id,'title',title,'sku',seller_sku,'businessName',display_name,
  'location',stock_location,'onHand',quantity_on_hand,'reserved',quantity_reserved,'unreserved',quantity_on_hand-quantity_reserved,
  'threshold',low_stock_threshold,'updatedAt',updated_at,
  'status',case when quantity_on_hand=quantity_reserved then 'out'
   when low_stock_threshold is null then 'unconfigured'
   when quantity_on_hand-quantity_reserved<=low_stock_threshold then 'low' else 'adequate' end
 ) order by id) filter(where rn<=25),'[]'::jsonb),
 case when count(*)>25 then (array_agg(id order by id))[25] else null end
 into result,next_id from numbered;
 return jsonb_build_object('state','available','actorId',actor,'view',p_view,'rows',result,'nextAfter',next_id) || case when p_sku is null then '{}'::jsonb else jsonb_build_object('skuFilter',p_sku) end;
end;
$f$;
-- Preserve the unfiltered RPC signature and its exact previous projection.
create function public.vetit_seller_stock_health(p_view text,p_after_id uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $f$
 select public.vetit_seller_stock_health_search(p_view,p_after_id,null);
$f$;
create function public.vetit_set_stock_threshold(p_stock_id uuid,p_expected_threshold integer,p_expected_updated_at timestamptz,p_threshold integer)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare actor uuid:=auth.uid(); stock public.inventory_levels%rowtype; candidate record;
begin
 if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Access denied' using errcode='42501'; end if;
 if p_stock_id is null or p_expected_updated_at is null or p_expected_threshold<0 or p_threshold<0 or p_threshold>10000000
  or p_threshold is not distinct from p_expected_threshold then raise exception 'Invalid threshold' using errcode='22023'; end if;
 select i.business_id,i.product_variant_id into candidate from public.inventory_levels i where i.id=p_stock_id;
 if not found then raise exception 'Stock access denied' using errcode='42501'; end if;
 -- Same lock ordering as reviewed stock adjustment / initial-stock RPCs.
 perform 1 from public.product_variants v join public.listings l on l.id=v.listing_id
  where v.id=candidate.product_variant_id and v.active_status and l.business_id=candidate.business_id and l.kind='product' and l.archived_at is null for share of v,l;
 if not found then raise exception 'Stock access denied' using errcode='42501'; end if;
 perform 1 from public.businesses b where b.id=candidate.business_id and b.is_active and b.archived_at is null for share;
 if not found then raise exception 'Stock access denied' using errcode='42501'; end if;
 perform 1 from public.business_memberships m where m.business_id=candidate.business_id and m.profile_id=actor and m.membership_status='active'
  and m.member_role in ('owner','admin','fulfillment_manager') for share;
 if not found then raise exception 'Stock access denied' using errcode='42501'; end if;
 select i.* into stock from public.inventory_levels i where i.id=p_stock_id and i.business_id=candidate.business_id and i.product_variant_id=candidate.product_variant_id for update;
 if not found then raise exception 'Stock access denied' using errcode='42501'; end if;
 if stock.low_stock_threshold is distinct from p_expected_threshold or stock.updated_at is distinct from p_expected_updated_at
  then raise exception 'Stock changed; refresh and review' using errcode='40001'; end if;
 update public.inventory_levels i set low_stock_threshold=p_threshold,
  updated_at=greatest(clock_timestamp(),stock.updated_at+interval '1 microsecond') where i.id=stock.id returning i.* into stock;
 insert into vetit_stock_health.threshold_events(stock_id,actor_id,previous_threshold,new_threshold,changed_at)
  values(stock.id,actor,p_expected_threshold,p_threshold,stock.updated_at);
 return jsonb_build_object('state','saved','actorId',actor,'stockId',stock.id,'threshold',stock.low_stock_threshold,'updatedAt',stock.updated_at);
end;
$f$;
revoke all on function public.vetit_seller_stock_health(text,uuid),public.vetit_seller_stock_health_search(text,uuid,text),public.vetit_set_stock_threshold(uuid,integer,timestamptz,integer) from public,anon,authenticated;
grant execute on function public.vetit_seller_stock_health(text,uuid),public.vetit_seller_stock_health_search(text,uuid,text),public.vetit_set_stock_threshold(uuid,integer,timestamptz,integer) to authenticated;
commit;
