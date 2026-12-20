\ir authoritative-inventory.test.sql
\ir authoritative-reservations.sql

do $$
declare
  seller_id uuid:=gen_random_uuid(); listing_id uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid();
  small uuid:=gen_random_uuid(); large uuid:=gen_random_uuid();
  small_stock uuid:='01000000-0000-4000-8000-000000000001';
  large_stock uuid:='02000000-0000-4000-8000-000000000002';
  attempt_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid(); deadline timestamptz;
  quote jsonb:=jsonb_build_object(
    small_stock,jsonb_build_object('listing',listing_id,'seller',seller_id,'variant',small,'qty',2,'unitPaise',800),
    large_stock,jsonb_build_object('listing',listing_id,'seller',seller_id,'variant',large,'qty',1,'unitPaise',1400));
begin
  insert into public.businesses values(seller_id,true,null,'verified');
  insert into public.listings values(listing_id,seller_id,'Feed','product','published',null);
  insert into public.listing_markets values(listing_id,'IN','available','approved');
  insert into public.product_variants values(small,listing_id,true),(large,listing_id,true);
  insert into public.inventory_levels values(small_stock,small,seller_id,null,2,0),(large_stock,large,seller_id,null,1,1);
  insert into public.listing_prices values(listing_id,small,'IN','INR','active',now(),null,800),
    (listing_id,large,'IN','INR','active',now(),null,1400);
  begin
    perform vetit_stock.reserve_authoritative(attempt_id,buyer,quote);
    raise exception 'Sold-out variant reserved';
  exception when raise_exception then if sqlerrm<>'Stock unavailable' then raise; end if; end;
  if exists(select from vetit_stock.authoritative_holds where attempt=attempt_id)
     or (select quantity_reserved from public.inventory_levels where id=small_stock)<>0 then raise exception 'Partial reservation'; end if;
  update public.inventory_levels set quantity_reserved=0 where id=large_stock;
  deadline:=vetit_stock.reserve_authoritative(attempt_id,buyer,quote);
  if vetit_stock.reserve_authoritative(attempt_id,buyer,quote)<>deadline then raise exception 'Retry changed expiry'; end if;
  if (select quantity_reserved from public.inventory_levels where id=small_stock)<>2 then raise exception 'Lost or duplicate stock hold'; end if;
  begin
    perform vetit_stock.release_authoritative(attempt_id,gen_random_uuid());
    raise exception 'Wrong buyer released stock';
  exception when raise_exception then if sqlerrm<>'Attempt unavailable' then raise; end if; end;
  perform vetit_stock.release_authoritative(attempt_id,buyer);
  perform vetit_stock.release_authoritative(attempt_id,buyer);
  perform vetit_stock.reserve_authoritative(second_id,buyer,quote);
  update vetit_stock.authoritative_holds set expires_at=clock_timestamp()-interval '1 second' where attempt=second_id;
  if vetit_stock.release_expired_authoritative()<>1 or vetit_stock.release_expired_authoritative()<>0 then raise exception 'Expiry is not idempotent'; end if;
  if exists(select from public.inventory_levels where id in (small_stock,large_stock) and quantity_reserved<>0) then raise exception 'Stock was not released'; end if;
end $$;
