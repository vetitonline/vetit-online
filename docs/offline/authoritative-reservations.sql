-- Local candidate only. No browser RPC, API grants, payment or order writes.
-- Requires authoritative-inventory.sql and the existing inventory constraints.
create table vetit_stock.authoritative_holds (
  attempt uuid primary key,
  buyer uuid not null,
  accepted_quote jsonb not null,
  expires_at timestamptz not null,
  released_at timestamptz,
  consumed_order_id uuid unique,
  check(released_at is null or consumed_order_id is null)
);
create index on vetit_stock.authoritative_holds(expires_at,attempt) where released_at is null and consumed_order_id is null;
revoke all on vetit_stock.authoritative_holds from public;

-- The trusted adapter supplies an authenticated buyer and server-owned quote.
-- Every accepted line must still match its authoritative stock and price.
create function vetit_stock.reserve_authoritative(p_attempt uuid,p_buyer uuid,p_quote jsonb)
returns timestamptz language plpgsql security invoker set search_path=pg_catalog as $$
declare
  h vetit_stock.authoritative_holds%rowtype;
  line record;
  stock record;
  qty integer;
  subtotal numeric:=0;
begin
  if jsonb_typeof(p_quote) is distinct from 'object' then raise exception 'Invalid reservation quote'; end if;
  if (select count(*) from jsonb_object_keys(p_quote)) not between 1 and 50 then raise exception 'Invalid reservation quote'; end if;
  insert into vetit_stock.authoritative_holds(attempt,buyer,accepted_quote,expires_at)
    values(p_attempt,p_buyer,p_quote,clock_timestamp()+interval '10 minutes') on conflict(attempt) do nothing;
  if not found then
    select * into strict h from vetit_stock.authoritative_holds where attempt=p_attempt for update;
    if h.buyer is distinct from p_buyer or h.accepted_quote is distinct from p_quote or h.released_at is not null
       or h.consumed_order_id is not null
       or h.expires_at<=clock_timestamp() then raise exception 'Attempt unavailable'; end if;
    return h.expires_at;
  end if;

  for line in select key,value from jsonb_each(p_quote) order by key::uuid loop
    if line.key::uuid::text<>line.key or jsonb_typeof(line.value->'qty') is distinct from 'number'
       or (line.value->>'qty') !~ '^[1-9][0-9]?$'
       or jsonb_typeof(line.value->'unitPaise') is distinct from 'number'
       or (line.value->>'unitPaise') !~ '^[1-9][0-9]{0,15}$'
       or (line.value->>'unitPaise')::numeric>9007199254740991 then raise exception 'Invalid reservation line'; end if;
    qty:=(line.value->>'qty')::integer;
    subtotal:=subtotal+qty::numeric*(line.value->>'unitPaise')::numeric;
    if subtotal>9007199254740991 then raise exception 'Invalid reservation quote'; end if;
    select * into stock from vetit_stock.resolve_inventory((line.value->>'listing')::uuid,(line.value->>'variant')::uuid);
    if not found or stock.sku is distinct from line.key::uuid or stock.seller is distinct from (line.value->>'seller')::uuid
       or stock.unit_paise is distinct from (line.value->>'unitPaise')::bigint then raise exception 'Refresh quote and inventory'; end if;
    update public.inventory_levels as i set quantity_reserved=i.quantity_reserved+qty,updated_at=clock_timestamp()
      where i.id=stock.sku and i.quantity_on_hand-i.quantity_reserved>=qty;
    if not found then raise exception 'Stock unavailable'; end if;
  end loop;
  update vetit_stock.authoritative_holds set expires_at=clock_timestamp()+interval '10 minutes'
    where attempt=p_attempt returning expires_at into h.expires_at;
  return h.expires_at;
end $$;

create function vetit_stock.release_authoritative(p_attempt uuid,p_buyer uuid)
returns void language plpgsql security invoker set search_path=pg_catalog as $$
declare h vetit_stock.authoritative_holds%rowtype; line record; qty integer;
begin
  select * into h from vetit_stock.authoritative_holds where attempt=p_attempt and buyer=p_buyer for update;
  if not found then raise exception 'Attempt unavailable'; end if;
  if h.consumed_order_id is not null then raise exception 'Attempt already consumed'; end if;
  if h.released_at is not null then return; end if;
  for line in select key,value from jsonb_each(h.accepted_quote) order by key::uuid loop
    qty:=(line.value->>'qty')::integer;
    update public.inventory_levels as i set quantity_reserved=i.quantity_reserved-qty,updated_at=clock_timestamp()
      where i.id=line.key::uuid and i.quantity_reserved>=qty;
    if not found then raise exception 'Reserved stock changed'; end if;
  end loop;
  update vetit_stock.authoritative_holds set released_at=clock_timestamp() where attempt=p_attempt;
end $$;

-- A future trusted runner calls this explicitly. No cron job is created here.
create function vetit_stock.release_expired_authoritative()
returns integer language plpgsql security invoker set search_path=pg_catalog as $$
declare h record; released integer:=0;
begin
  for h in select hold.attempt,hold.buyer from vetit_stock.authoritative_holds hold
    where hold.released_at is null and hold.consumed_order_id is null and hold.expires_at<=clock_timestamp()
    order by hold.expires_at,hold.attempt limit 25 for update skip locked loop
    perform vetit_stock.release_authoritative(h.attempt,h.buyer);
    released:=released+1;
  end loop;
  return released;
end $$;
revoke execute on function vetit_stock.reserve_authoritative(uuid,uuid,jsonb),
  vetit_stock.release_authoritative(uuid,uuid),vetit_stock.release_expired_authoritative() from public;
