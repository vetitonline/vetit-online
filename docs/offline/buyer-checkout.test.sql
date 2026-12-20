begin;
do $$
<<buyer_checkout>>
declare
  sku uuid := gen_random_uuid(); listing uuid := gen_random_uuid();
  variant uuid := gen_random_uuid(); seller uuid := gen_random_uuid();
  buyer uuid := gen_random_uuid(); other uuid := gen_random_uuid();
  attempt uuid := gen_random_uuid(); expired uuid := gen_random_uuid();
  cancelled uuid := gen_random_uuid(); ordered uuid;
  basket jsonb := jsonb_build_object(sku,1);
  quote jsonb := jsonb_build_object(sku,jsonb_build_object('listing',listing,'variant',variant,'seller',seller,'qty',1,'unitPaise',800));
  changed jsonb := jsonb_set(quote,array[sku::text,'unitPaise'],'900');
  deadline timestamptz;
begin
  insert into vetit_stock.inventory values (sku,1);
  insert into vetit_stock.offers values (sku,listing,variant,seller,'Synthetic pack',800,true);
  begin
    perform vetit_stock.reserve_order(attempt,buyer,basket,changed);
    raise exception 'Stale quote reserved stock';
  exception when raise_exception then if sqlerrm<>'Refresh quote' then raise; end if; end;
  if exists(select from vetit_stock.holds where holds.attempt=buyer_checkout.attempt) then raise exception 'Partial reservation'; end if;
  deadline:=vetit_stock.reserve_order(attempt,buyer,basket,quote);
  if vetit_stock.reserve_order(attempt,buyer,basket,quote)<>deadline then raise exception 'Retry extended hold'; end if;
  update vetit_stock.offers set unit_paise=900 where offers.sku=buyer_checkout.sku;
  begin
    perform vetit_stock.reserve_order(attempt,buyer,basket,changed);
    raise exception 'Accepted price was overwritten';
  exception when raise_exception then if sqlerrm<>'Refresh quote' then raise; end if; end;
  begin
    perform vetit_stock.place_reserved_order(attempt,buyer);
    raise exception 'Changed price was charged';
  exception when raise_exception then if sqlerrm<>'Refresh quote' then raise; end if; end;
  perform vetit_stock.finish(attempt,buyer,false);
  perform vetit_stock.reserve_order(cancelled,buyer,basket,changed);
  begin
    perform vetit_stock.finish(cancelled,other,false);
    raise exception 'Unrelated buyer cancelled hold';
  exception when raise_exception then if sqlerrm<>'Attempt unavailable' then raise; end if; end;
  perform vetit_stock.finish(cancelled,buyer,false);
  perform vetit_stock.finish(cancelled,buyer,false);
  perform vetit_stock.reserve_order(expired,buyer,basket,changed);
  update vetit_stock.holds set expires_at=clock_timestamp()-interval '1 second' where holds.attempt=expired;
  begin
    perform vetit_stock.place_reserved_order(expired,buyer);
    raise exception 'Expired hold created order';
  exception when raise_exception then if sqlerrm<>'Hold unavailable' then raise; end if; end;
  attempt:=gen_random_uuid();
  perform vetit_stock.reserve_order(attempt,buyer,basket,changed);
  ordered:=vetit_stock.place_reserved_order(attempt,buyer);
  if vetit_stock.place_reserved_order(attempt,buyer)<>ordered then raise exception 'Duplicate confirmation changed order'; end if;
  if not exists(select from vetit_stock.orders where id=ordered and subtotal_paise=900)
    or (select on_hand from vetit_stock.inventory where inventory.sku=buyer_checkout.sku)<>0 then raise exception 'Inconsistent order or stock'; end if;
end $$;
rollback;
