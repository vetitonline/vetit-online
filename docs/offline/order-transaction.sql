-- Disposable PostgreSQL only, after stock-holds.sql. No public API.
-- Synthetic India offers stand in for a future trusted seller/catalogue adapter.
create table vetit_stock.offers (
  sku uuid primary key references vetit_stock.inventory,
  listing uuid not null,
  variant uuid,
  seller uuid not null,
  title text not null check (btrim(title) <> ''),
  unit_paise bigint not null check (unit_paise between 1 and 9007199254740991),
  eligible boolean not null default false,
  unique nulls not distinct (listing,variant)
);
create table vetit_stock.orders (
  id uuid primary key default gen_random_uuid(),
  attempt uuid unique not null references vetit_stock.holds,
  buyer uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  currency text not null default 'INR' check (currency='INR'),
  subtotal_paise bigint not null check (subtotal_paise between 1 and 9007199254740991),
  accepted_quote jsonb not null
);
create table vetit_stock.order_items (
  order_id uuid references vetit_stock.orders,
  sku uuid references vetit_stock.inventory,
  listing uuid not null,
  variant uuid,
  seller uuid not null,
  title text not null,
  qty integer not null check (qty between 1 and 99),
  unit_paise bigint not null check (unit_paise>0),
  primary key(order_id,sku)
);
revoke all on vetit_stock.offers,vetit_stock.orders,vetit_stock.order_items from public;

alter table vetit_stock.holds add column accepted_quote jsonb;

create function vetit_stock.locked_order_quote(p_attempt uuid,p_basket jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
  current_quote jsonb;
  subtotal numeric;
begin
  perform o.sku from vetit_stock.lines l join vetit_stock.offers o using(sku)
    where l.attempt=p_attempt order by o.sku for share of o;
  select jsonb_object_agg(o.sku::text,jsonb_build_object(
      'listing',o.listing,'variant',o.variant,'seller',o.seller,
      'qty',l.qty,'unitPaise',o.unit_paise)), sum(l.qty::numeric*o.unit_paise)
    into current_quote,subtotal from vetit_stock.lines l join vetit_stock.offers o using(sku)
    where l.attempt=p_attempt and o.eligible;
  if current_quote is null or (select count(*) from jsonb_object_keys(current_quote)) <>
       (select count(*) from jsonb_object_keys(p_basket)) or subtotal>9007199254740991 then
    raise exception 'Refresh quote';
  end if;
  return current_quote;
end $$;

-- Reservation and accepted-price binding either both succeed or both roll back.
create function vetit_stock.reserve_order(p_attempt uuid,p_buyer uuid,p_basket jsonb,p_quote jsonb)
returns timestamptz language plpgsql security invoker set search_path=pg_catalog as $$
declare
  deadline timestamptz;
  saved_quote jsonb;
begin
  deadline:=vetit_stock.reserve(p_attempt,p_buyer,p_basket);
  select accepted_quote into strict saved_quote from vetit_stock.holds where attempt=p_attempt;
  if vetit_stock.locked_order_quote(p_attempt,p_basket) is distinct from p_quote or
     (saved_quote is not null and saved_quote is distinct from p_quote) then raise exception 'Refresh quote'; end if;
  if saved_quote is null then
    update vetit_stock.holds set accepted_quote=p_quote where attempt=p_attempt;
  end if;
  return deadline;
end $$;

-- The server binds the buyer to an authenticated session. The accepted quote
-- is only an equality check. All saved values come from locked database rows.
create function vetit_stock.place_order(p_attempt uuid,p_buyer uuid,p_quote jsonb)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare
  h vetit_stock.holds%rowtype;
  existing vetit_stock.orders%rowtype;
  current_quote jsonb;
  subtotal numeric;
  order_key uuid;
begin
  select * into h from vetit_stock.holds
    where attempt=p_attempt and buyer=p_buyer for update;
  if not found then raise exception 'Attempt unavailable'; end if;
  select * into existing from vetit_stock.orders where attempt=p_attempt;
  if found then
    if existing.accepted_quote is distinct from p_quote then raise exception 'Attempt already used'; end if;
    return existing.id;
  end if;
  if h.state<>'held' or h.expires_at<=clock_timestamp() then raise exception 'Hold unavailable'; end if;

  current_quote:=vetit_stock.locked_order_quote(p_attempt,h.basket);
  if current_quote is distinct from p_quote or
     (h.accepted_quote is not null and h.accepted_quote is distinct from p_quote) then raise exception 'Refresh quote'; end if;
  select sum((value->>'qty')::numeric*(value->>'unitPaise')::numeric) into subtotal from jsonb_each(current_quote);

  perform vetit_stock.finish(p_attempt,p_buyer,true);
  insert into vetit_stock.orders(attempt,buyer,subtotal_paise,accepted_quote)
    values(p_attempt,p_buyer,subtotal,current_quote) returning id into order_key;
  insert into vetit_stock.order_items(order_id,sku,listing,variant,seller,title,qty,unit_paise)
    select order_key,o.sku,o.listing,o.variant,o.seller,o.title,l.qty,o.unit_paise
    from vetit_stock.lines l join vetit_stock.offers o using(sku)
    where l.attempt=p_attempt;
  return order_key;
end $$;
revoke execute on function vetit_stock.place_order(uuid,uuid,jsonb) from public;

create function vetit_stock.place_reserved_order(p_attempt uuid,p_buyer uuid)
returns uuid language plpgsql security invoker set search_path=pg_catalog as $$
declare saved_quote jsonb;
begin
  select accepted_quote into saved_quote from vetit_stock.holds
    where attempt=p_attempt and buyer=p_buyer for update;
  if saved_quote is null then raise exception 'Attempt unavailable'; end if;
  return vetit_stock.place_order(p_attempt,p_buyer,saved_quote);
end $$;
revoke execute on function vetit_stock.locked_order_quote(uuid,jsonb),
  vetit_stock.reserve_order(uuid,uuid,jsonb,jsonb), vetit_stock.place_reserved_order(uuid,uuid) from public;
