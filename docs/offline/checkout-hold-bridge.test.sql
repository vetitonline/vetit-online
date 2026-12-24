\set ON_ERROR_STOP on
-- Run only in a NEW local disposable database with a disposable cluster.
-- Never apply to hosted Test or production. Includes synthetic fixture DDL.
do $$ begin
 if current_database()<>'vetit_checkout_hold_scratch'
    or (inet_server_addr() is not null and inet_server_addr() not in ('127.0.0.1'::inet,'::1'::inet))
    or to_regnamespace('vetit_stock') is not null or to_regnamespace('auth') is not null
    or to_regclass('public.listings') is not null
 then raise exception 'New local disposable checkout database required'; end if;
end $$;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create schema vetit_stock;
revoke all on schema vetit_stock from public;
\ir authoritative-inventory.test.sql
\ir authoritative-reservations.sql
\ir ../../supabase/test-project/checkout-hold-bridge.proposal.sql

do $$
declare
 buyer uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 seller uuid:=gen_random_uuid(); listing uuid:=gen_random_uuid(); variant uuid:=gen_random_uuid(); stock uuid:=gen_random_uuid();
 first_attempt uuid:=gen_random_uuid(); next_attempt uuid:=gen_random_uuid(); third_attempt uuid:=gen_random_uuid();
 lines jsonb:=jsonb_build_array(jsonb_build_object('listing_id',listing,'variant_id',variant,'quantity',2,'expected_unit_minor',500));
 wrong_price jsonb:=jsonb_set(lines,'{0,expected_unit_minor}','499');
 outcome jsonb; original jsonb;
begin
 if has_function_privilege('anon','public.vetit_test_checkout_hold(text,uuid,jsonb)','execute')
 or not has_function_privilege('authenticated','public.vetit_test_checkout_hold(text,uuid,jsonb)','execute')
 or has_function_privilege('authenticated','vetit_stock.drain_unpaid_api_expiries()','execute')
 or has_table_privilege('authenticated','vetit_stock.checkout_hold_api_gate','update')
 then raise exception 'Invalid hold bridge grants'; end if;
 insert into public.businesses values(seller,true,null,'verified');
 insert into public.listings(id,business_id,title,kind,moderation_status,archived_at) values(listing,seller,'Synthetic feed','product','published',null);
 insert into public.listing_markets values(listing,'IN','available','approved');
 insert into public.product_variants(id,listing_id,active_status) values(variant,listing,true);
 insert into public.inventory_levels(id,product_variant_id,business_id,stock_location,quantity_on_hand,quantity_reserved) values(stock,variant,seller,null,3,0);
 insert into public.listing_prices(listing_id,product_variant_id,market_code,currency_code,status,valid_from,valid_to,amount_minor)
 values(listing,variant,'IN','INR','active',now()-interval '1 day',null,500);
 perform set_config('request.jwt.claim.sub','',true);
 begin perform public.vetit_test_checkout_hold('status',null,'[]'); raise exception 'Anonymous status allowed';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',buyer::text,true);
 begin perform public.vetit_test_checkout_hold('reserve',first_attempt,lines); raise exception 'Closed gate allowed';
 exception when object_not_in_prerequisite_state then null; end;
 update vetit_stock.checkout_hold_api_gate set enabled=true,last_drained_at=clock_timestamp()-interval '2 minutes';
 begin perform public.vetit_test_checkout_hold('reserve',first_attempt,lines); raise exception 'Stale drain allowed';
 exception when object_not_in_prerequisite_state then null; end;
 perform vetit_stock.drain_unpaid_api_expiries();
 begin perform public.vetit_test_checkout_hold('reserve',first_attempt,wrong_price); raise exception 'Wrong price accepted';
 exception when serialization_failure then null; end;
 if exists(select 1 from vetit_stock.authoritative_holds where attempt=first_attempt) then raise exception 'Partial hold'; end if;
 original:=public.vetit_test_checkout_hold('reserve',first_attempt,lines);
 if original->>'state'<>'held' or (original->>'subtotalMinor')::integer<>1000
 or (select quantity_reserved from public.inventory_levels where id=stock)<>2 or original::text like '%'||stock::text||'%'
 then raise exception 'Wrong hold projection'; end if;
 outcome:=public.vetit_test_checkout_hold('reserve',first_attempt,lines);
 if outcome is distinct from original then raise exception 'Retry changed hold'; end if;
 begin perform public.vetit_test_checkout_hold('reserve',next_attempt,lines); raise exception 'Second active hold allowed';
 exception when serialization_failure then null; end;
 if public.vetit_test_checkout_hold('status',null,'[]') is distinct from original then raise exception 'Recovery failed'; end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if public.vetit_test_checkout_hold('status',first_attempt,'[]')->>'state'<>'none'
 or public.vetit_test_checkout_hold('release',first_attempt,'[]')->>'state'<>'none'
 or (select quantity_reserved from public.inventory_levels where id=stock)<>2
 then raise exception 'Foreign access'; end if;
 perform set_config('request.jwt.claim.sub',buyer::text,true);
 outcome:=public.vetit_test_checkout_hold('release',first_attempt,'[]');
 if outcome->>'state'<>'released' then raise exception 'Release failed'; end if;
 outcome:=public.vetit_test_checkout_hold('release',first_attempt,'[]');
 if outcome->>'state'<>'released' or (select quantity_reserved from public.inventory_levels where id=stock)<>0
 then raise exception 'Repeated release failed'; end if;
 perform public.vetit_test_checkout_hold('reserve',next_attempt,lines);
 update vetit_stock.authoritative_holds set expires_at=clock_timestamp()-interval '1 second' where attempt=next_attempt;
 if public.vetit_test_checkout_hold('status',next_attempt,'[]')->>'state'<>'expired' then raise exception 'Expiry not shown'; end if;
 if vetit_stock.drain_unpaid_api_expiries()<>1 then raise exception 'Expiry drain count failed'; end if;
 outcome:=public.vetit_test_checkout_hold('status',next_attempt,'[]');
 if outcome->>'state'<>'released' or (select quantity_reserved from public.inventory_levels where id=stock)<>0
 then raise exception 'Expiry drain failed'; end if;
 perform public.vetit_test_checkout_hold('reserve',third_attempt,lines);
 create schema vetit_payments;
 create table vetit_payments.checkout_bindings(hold_attempt text);
 begin perform public.vetit_test_checkout_hold('release',third_attempt,'[]'); raise exception 'Payment-aware gate bypassed';
 exception when insufficient_privilege then null; end;
 begin perform vetit_stock.drain_unpaid_api_expiries(); raise exception 'Payment-aware drain bypassed';
 exception when insufficient_privilege then null; end;
 if (select quantity_reserved from public.inventory_levels where id=stock)<>2 then raise exception 'Payment hold mutated'; end if;
end $$;
