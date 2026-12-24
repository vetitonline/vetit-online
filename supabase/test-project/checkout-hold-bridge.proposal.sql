-- UNAPPLIED private-engine bridge for an isolated pre-payment Test rehearsal.
-- Prerequisites: vetit_stock.authoritative_holds, resolve_inventory,
-- reserve_authoritative, release_authoritative, release_expired_authoritative.
-- Do not enable alongside payment bindings. A reviewed expiry runner must
-- provide fresh successful drain evidence before the private gate is opened.
begin;
create table vetit_stock.checkout_hold_api_gate (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 last_drained_at timestamptz
);
insert into vetit_stock.checkout_hold_api_gate(singleton) values(true);
revoke all on vetit_stock.checkout_hold_api_gate from public,anon,authenticated;

-- Trusted runner only; never callable from the browser or native API.
create function vetit_stock.drain_unpaid_api_expiries()
returns integer language plpgsql security invoker set search_path = ''
as $$
declare n integer;
begin
 if to_regclass('vetit_payments.checkout_bindings') is not null then
  raise exception 'Separate payment-aware recovery required.' using errcode='42501';
 end if;
 perform 1 from vetit_stock.checkout_hold_api_gate where singleton for update;
 n:=vetit_stock.release_expired_authoritative();
 update vetit_stock.checkout_hold_api_gate set last_drained_at=
  case when exists(select 1 from vetit_stock.authoritative_holds h where h.released_at is null
    and h.consumed_order_id is null and h.expires_at<=clock_timestamp()) then null else clock_timestamp() end
  where singleton;
 return n;
end;
$$;
revoke execute on function vetit_stock.drain_unpaid_api_expiries() from public,anon,authenticated;

-- Project only owned selections and accepted prices, not inventory IDs.
create function public.vetit_test_checkout_hold(p_action text,p_attempt uuid,p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
 actor uuid:=auth.uid();
 h vetit_stock.authoritative_holds%rowtype;
 g vetit_stock.checkout_hold_api_gate%rowtype;
 r record;
 s record;
 accepted jsonb:='{}'::jsonb;
 projected jsonb;
 subtotal numeric:=0;
begin
 if actor is null then raise exception 'Authentication required.' using errcode='42501'; end if;
 if p_action is null or p_action not in ('reserve','status','release')
  or p_action in ('reserve','release') and p_attempt is null
  or p_action<>'reserve' and p_lines is distinct from '[]'::jsonb
 then raise exception 'Invalid hold request.' using errcode='22023'; end if;
 -- Prevent reservation/release while any payment binding subsystem exists.
 -- Combined payment-aware handoff and expiry processing need separate review.
 if p_action in ('reserve','release') and to_regclass('vetit_payments.checkout_bindings') is not null then
  raise exception 'Separate payment-aware recovery required.' using errcode='42501';
 end if;
 if p_action='reserve' then
  select * into g from vetit_stock.checkout_hold_api_gate where singleton for share;
  if not found or not g.enabled or g.last_drained_at is null
   or g.last_drained_at < clock_timestamp()-interval '90 seconds'
   or g.last_drained_at>clock_timestamp()
  then raise exception 'Hold creation unavailable.' using errcode='55000'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Invalid hold review.' using errcode='22023'; end if;
  if jsonb_array_length(p_lines) not between 1 and 50 then raise exception 'Invalid hold review.' using errcode='22023'; end if;
  if exists(select 1 from jsonb_to_recordset(p_lines) as x(listing_id uuid,variant_id uuid,quantity integer,expected_unit_minor bigint)
     where x.listing_id is null or x.variant_id is null or x.quantity is null or x.quantity not between 1 and 99
       or x.expected_unit_minor is null or x.expected_unit_minor not between 1 and 9007199254740991)
   or exists(select 1 from jsonb_to_recordset(p_lines) as x(listing_id uuid,variant_id uuid,quantity integer,expected_unit_minor bigint)
     group by x.listing_id,x.variant_id having count(*)>1)
  then raise exception 'Invalid hold review.' using errcode='22023'; end if;
  -- Serializes the buyer's attempts, including concurrent first creation.
  perform pg_advisory_xact_lock(hashtextextended('vetit-unpaid-hold:'||actor::text,0));
  if exists(select 1 from vetit_stock.authoritative_holds x where x.buyer=actor and x.attempt<>p_attempt
     and x.released_at is null and x.consumed_order_id is null)
  then raise exception 'Recover current hold first.' using errcode='40001'; end if;
  for r in select * from jsonb_to_recordset(p_lines) as x(listing_id uuid,variant_id uuid,quantity integer,expected_unit_minor bigint)
  loop
   select * into s from vetit_stock.resolve_inventory(r.listing_id,r.variant_id);
   if not found or s.unit_paise is distinct from r.expected_unit_minor or accepted ? s.sku::text
   then raise exception 'Refresh prices and stock.' using errcode='40001'; end if;
   subtotal:=subtotal+r.quantity::numeric*r.expected_unit_minor::numeric;
   if subtotal>9007199254740991 then raise exception 'Invalid hold amount.' using errcode='22023'; end if;
   accepted:=accepted||jsonb_build_object(s.sku::text,jsonb_build_object(
    'listing',r.listing_id,'variant',r.variant_id,'seller',s.seller,'qty',r.quantity,'unitPaise',s.unit_paise));
  end loop;
  -- Existing engine checks current stock, price, idempotency and atomicity.
  perform vetit_stock.reserve_authoritative(p_attempt,actor,accepted);
 elsif p_action='release' then
  perform pg_advisory_xact_lock(hashtextextended('vetit-unpaid-hold:'||actor::text,0));
  -- Lock only the requester's row before calling the existing idempotent release.
  perform 1 from vetit_stock.authoritative_holds where attempt=p_attempt and buyer=actor for update;
  if not found then return jsonb_build_object('state','none'); end if;
  perform vetit_stock.release_authoritative(p_attempt,actor);
 end if;

 if p_attempt is null then
  if (select count(*) from vetit_stock.authoritative_holds x where x.buyer=actor and x.released_at is null and x.consumed_order_id is null)>1
  then raise exception 'Hold recovery unavailable.' using errcode='40001'; end if;
  select * into h from vetit_stock.authoritative_holds x where x.buyer=actor and x.released_at is null
   and x.consumed_order_id is null order by x.expires_at desc,x.attempt limit 1;
 else
  select * into h from vetit_stock.authoritative_holds x where x.attempt=p_attempt and x.buyer=actor;
 end if;
 if not found then return jsonb_build_object('state','none'); end if;
 select jsonb_agg(jsonb_build_object('listingId',x.value->'listing','variantId',x.value->'variant',
   'quantity',x.value->'qty','unitAmountMinor',x.value->'unitPaise') order by x.value->>'listing',x.value->>'variant'),
   sum((x.value->>'qty')::numeric*(x.value->>'unitPaise')::numeric)
 into projected,subtotal from jsonb_each(h.accepted_quote) x;
 return jsonb_build_object('state',case when h.consumed_order_id is not null then 'closed'
  when h.released_at is not null then 'released' when h.expires_at<=clock_timestamp() then 'expired' else 'held' end,
  'attemptId',h.attempt,'expiresAt',h.expires_at,'lines',projected,'subtotalMinor',subtotal);
end;
$$;
revoke all on function public.vetit_test_checkout_hold(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.vetit_test_checkout_hold(text,uuid,jsonb) to authenticated;
commit;
