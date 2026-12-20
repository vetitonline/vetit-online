-- Unapplied Test candidate. Run only in an approved Test release transaction.
-- Keep the privileged function outside the exposed API schema.
begin;
create schema vetit_order_staff;
revoke all on schema vetit_order_staff from public, anon, authenticated;
grant usage on schema vetit_order_staff to authenticated;

create function vetit_order_staff.recent_orders()
returns table(id uuid, order_status text, market_code text, currency_code text, total_minor bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'vetit_admin') is distinct from 'true' then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query select o.id, o.order_status, o.market_code::text, o.currency_code::text, o.total_minor, o.created_at
    from public.orders o order by o.created_at desc, o.id desc limit 26;
end;
$$;
revoke execute on function vetit_order_staff.recent_orders() from public, anon, authenticated;
grant execute on function vetit_order_staff.recent_orders() to authenticated;

create function public.read_test_admin_order_overview()
returns table(id uuid, order_status text, market_code text, currency_code text, total_minor bigint, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select * from vetit_order_staff.recent_orders();
$$;
revoke execute on function public.read_test_admin_order_overview() from public, anon, authenticated;
grant execute on function public.read_test_admin_order_overview() to authenticated;
commit;
