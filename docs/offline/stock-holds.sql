-- Offline candidate only. Trusted server supplies buyer, unique order attempt and
-- resolved inventory IDs after checking market, variant, price and ownership.
-- No browser RPC. No grants. Apply only after inventory mapping and role review.
create schema vetit_stock;
revoke all on schema vetit_stock from public;
create table vetit_stock.inventory (
  sku uuid primary key,
  on_hand integer not null check (on_hand >= 0)
);
create table vetit_stock.holds (
  attempt uuid primary key,
  buyer uuid not null,
  basket jsonb not null,
  expires_at timestamptz not null,
  state text not null check (state in ('held','released','consumed'))
);
create table vetit_stock.lines (
  sku uuid references vetit_stock.inventory,
  attempt uuid references vetit_stock.holds,
  qty integer not null check (qty between 1 and 99),
  primary key (sku,attempt)
);
create index on vetit_stock.lines(attempt);
revoke all on all tables in schema vetit_stock from public;

-- Basket is a map of canonical, lower-case inventory UUIDs to integer counts.
create function vetit_stock.reserve(p_attempt uuid,p_buyer uuid,p_basket jsonb)
returns timestamptz language plpgsql security invoker set search_path=pg_catalog as $$
declare
  h vetit_stock.holds%rowtype;
  item record;
  available integer;
  reserved bigint;
  deadline timestamptz;
begin
  if jsonb_typeof(p_basket) is distinct from 'object' or
     (select count(*) from jsonb_object_keys(p_basket)) not between 1 and 50 then
    raise exception 'Invalid basket';
  end if;
  insert into vetit_stock.holds values(p_attempt,p_buyer,p_basket,clock_timestamp()+interval '10 minutes','held')
    on conflict (attempt) do nothing;
  if not found then
    select * into strict h from vetit_stock.holds where attempt=p_attempt for update;
    if h.buyer is distinct from p_buyer or h.basket<>p_basket or
       h.state<>'held' or h.expires_at<=clock_timestamp() then
      raise exception 'Attempt unavailable';
    end if;
    return h.expires_at;
  end if;
  for item in select key,value from jsonb_each(p_basket) order by key::uuid loop
    if item.key::uuid::text<>item.key or jsonb_typeof(item.value)<>'number'
       or item.value::text !~ '^[1-9][0-9]?$' then
      raise exception 'Invalid stock line';
    end if;
    -- An actual row write also causes stale snapshot transactions to abort.
    update vetit_stock.inventory set on_hand=on_hand where sku=item.key::uuid
      returning on_hand into available;
    if not found then raise exception 'Stock unavailable'; end if;
    select coalesce(sum(l.qty),0) into reserved from vetit_stock.lines l
      join vetit_stock.holds r using(attempt)
      where l.sku=item.key::uuid and r.state='held' and r.expires_at>clock_timestamp();
    if available-reserved<item.value::integer then raise exception 'Stock unavailable'; end if;
    insert into vetit_stock.lines values(item.key::uuid,p_attempt,item.value::integer);
  end loop;
  update vetit_stock.holds set expires_at=clock_timestamp()+interval '10 minutes'
    where attempt=p_attempt returning expires_at into deadline;
  return deadline;
end $$;

-- Consume only within the same trusted transaction as the order write.
create function vetit_stock.finish(p_attempt uuid,p_buyer uuid,p_consume boolean)
returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare
  h vetit_stock.holds%rowtype;
  item record;
  target text := case when p_consume then 'consumed' else 'released' end;
begin
  select * into h from vetit_stock.holds where attempt=p_attempt and buyer=p_buyer for update;
  if not found or p_consume is null then raise exception 'Attempt unavailable'; end if;
  if h.state=target then return target; end if;
  if h.state<>'held' then raise exception 'Attempt closed'; end if;
  if p_consume then
    for item in select * from vetit_stock.lines where attempt=p_attempt order by sku loop
      update vetit_stock.inventory set on_hand=on_hand-item.qty
        where sku=item.sku and on_hand>=item.qty;
      if not found then raise exception 'Stock unavailable'; end if;
    end loop;
    if h.expires_at<=clock_timestamp() then raise exception 'Hold expired'; end if;
  end if;
  update vetit_stock.holds set state=target where attempt=p_attempt;
  return target;
end $$;
revoke execute on all functions in schema vetit_stock from public;
