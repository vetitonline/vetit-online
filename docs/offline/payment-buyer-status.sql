-- Offline security proposal only. Do not apply to hosted Supabase.
begin;
do $guard$ begin if current_database() <> 'vetit_payment_inbox_scratch' then raise exception 'Disposable payment inbox database required'; end if; end; $guard$;
-- A separate non-owner, non-login role with no write or provider-reference grants.
create role vetit_payment_projection_reader nologin noinherit nobypassrls;
grant usage on schema public,auth to vetit_payment_projection_reader;
grant execute on function auth.uid() to vetit_payment_projection_reader;
grant select(id,customer_profile_id,total_minor,currency_code) on public.orders to vetit_payment_projection_reader;
grant select(order_id,booking_id,customer_profile_id,status,amount_minor,currency_code) on public.payments to vetit_payment_projection_reader;
create policy vetit_payment_projection_orders on public.orders for select to vetit_payment_projection_reader
 using(customer_profile_id=(select auth.uid()));
create policy vetit_payment_projection_payments on public.payments for select to vetit_payment_projection_reader
 using(customer_profile_id=(select auth.uid()));

create function public.vetit_buyer_payment_status(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $body$
declare
 buyer uuid := (select auth.uid());
 expected_amount bigint;
 expected_currency text;
 payment record;
 observed integer := 0;
 recorded_status text;
begin
 if buyer is null or p_order_id is null then return jsonb_build_object('state','not_found'); end if;
 select o.total_minor,o.currency_code into expected_amount,expected_currency
 from public.orders o where o.id=p_order_id and o.customer_profile_id=buyer;
 if not found then return jsonb_build_object('state','not_found'); end if;

 -- Bound reads. Multiple visible payment attempts are ambiguous, never summed.
 for payment in select p.status,p.amount_minor,p.currency_code,p.booking_id
   from public.payments p where p.order_id=p_order_id and p.customer_profile_id=buyer limit 2
 loop
   observed := observed+1;
   if observed>1 or payment.booking_id is not null or expected_amount<=0
     or payment.amount_minor<>expected_amount or payment.currency_code<>expected_currency
     or payment.status not in ('pending','authorized','captured','failed','refunded','cancelled')
   then return jsonb_build_object('state','review_required','orderId',p_order_id); end if;
   recorded_status := payment.status;
 end loop;
 if observed=0 then return jsonb_build_object('state','not_recorded','orderId',p_order_id); end if;
 return jsonb_build_object('state','recorded','orderId',p_order_id,'status',recorded_status);
end; $body$;
-- Ownership change requires CREATE on the schema; remove it immediately.
grant create on schema public to vetit_payment_projection_reader;
alter function public.vetit_buyer_payment_status(uuid) owner to vetit_payment_projection_reader;
revoke create on schema public from vetit_payment_projection_reader;
revoke all on function public.vetit_buyer_payment_status(uuid) from public,anon,authenticated;
grant execute on function public.vetit_buyer_payment_status(uuid) to authenticated;
commit;
