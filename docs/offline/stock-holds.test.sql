-- Run after stock-holds.sql in a disposable database only.
begin;
do $$
declare
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 buyer uuid:=gen_random_uuid(); first_id uuid:=gen_random_uuid();
 second_id uuid:=gen_random_uuid(); basket jsonb:=jsonb_build_object(a,2);
 deadline timestamptz;
begin
 insert into vetit_stock.inventory values(a,3),(b,1);
 deadline:=vetit_stock.reserve(first_id,buyer,basket);
 if vetit_stock.reserve(first_id,buyer,basket) is distinct from deadline then raise exception 'Retry extended hold'; end if;
 begin
  perform vetit_stock.reserve(first_id,gen_random_uuid(),basket);
  raise exception 'Wrong owner accepted';
 exception when raise_exception then if sqlerrm<>'Attempt unavailable' then raise; end if; end;
 begin
  perform vetit_stock.reserve(second_id,buyer,basket||jsonb_build_object(b,1));
  raise exception 'Oversold';
 exception when raise_exception then if sqlerrm<>'Stock unavailable' then raise; end if; end;
 if exists(select from vetit_stock.holds where attempt=second_id) then raise exception 'Partial hold'; end if;
 perform vetit_stock.finish(first_id,buyer,false);
 perform vetit_stock.finish(first_id,buyer,false);
 perform vetit_stock.reserve(second_id,buyer,basket||jsonb_build_object(b,1));
 perform vetit_stock.finish(second_id,buyer,true);
 perform vetit_stock.finish(second_id,buyer,true);
 if (select on_hand from vetit_stock.inventory where sku=a)<>1 or
    (select on_hand from vetit_stock.inventory where sku=b)<>0 then raise exception 'Bad deduction'; end if;
 first_id:=gen_random_uuid();
 perform vetit_stock.reserve(first_id,buyer,jsonb_build_object(a,1));
 update vetit_stock.holds set expires_at=clock_timestamp()-interval '1 second' where attempt=first_id;
 begin
  perform vetit_stock.finish(first_id,buyer,true);
  raise exception 'Expired hold consumed';
 exception when raise_exception then if sqlerrm<>'Hold expired' then raise; end if; end;
 perform vetit_stock.reserve(gen_random_uuid(),buyer,jsonb_build_object(a,1));
 begin
  perform vetit_stock.reserve(gen_random_uuid(),buyer,jsonb_build_object(a,-1));
  raise exception 'Negative quantity accepted';
 exception when raise_exception then if sqlerrm<>'Invalid stock line' then raise; end if; end;
end $$;
rollback;
