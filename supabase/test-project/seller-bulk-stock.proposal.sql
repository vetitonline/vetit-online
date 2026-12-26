-- Review-only Test candidate. Requires seller-inventory-review.proposal.sql.
-- Each adjustment inherits its locked role/scope/revision/reservation checks.
begin;
create or replace function public.vetit_adjust_stock_batch(p_commands jsonb)
returns jsonb language plpgsql security invoker set search_path=''
as $function$
declare
 actor uuid := auth.uid();
 cmd jsonb;
 receipts jsonb := '[]'::jsonb;
 stock_ids uuid[] := array[]::uuid[];
 stock_id uuid;
begin
 if actor is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
   raise exception 'Authentication required.' using errcode='42501';
 end if;
 if jsonb_typeof(p_commands) is distinct from 'array' then
   raise exception 'Invalid stock batch.' using errcode='22023';
 end if;
 if jsonb_array_length(p_commands) not between 1 and 25 then
   raise exception 'Invalid stock batch size.' using errcode='22023';
 end if;
 for cmd in select value from jsonb_array_elements(p_commands) loop
   if jsonb_typeof(cmd) is distinct from 'object' then raise exception 'Invalid stock row.' using errcode='22023'; end if;
   if (select count(*) from jsonb_object_keys(cmd))<>10 or not cmd ?& array['stockId','businessId','productVariantId','stockLocation','expectedActorId','expectedOnHand','expectedReserved','expectedUpdatedAt','quantityOnHand','confirmed']
     or cmd->'confirmed' is distinct from 'true'::jsonb
     or exists(select 1 from unnest(array['stockId','businessId','productVariantId','expectedActorId']) k where jsonb_typeof(cmd->k) is distinct from 'string' or cmd->>k !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
     or exists(select 1 from unnest(array['expectedOnHand','expectedReserved','quantityOnHand']) k where jsonb_typeof(cmd->k) is distinct from 'number' or cmd->>k !~ '^(0|[1-9][0-9]{0,7})$')
     or jsonb_typeof(cmd->'stockLocation') not in ('null','string')
     or coalesce(length(cmd->>'stockLocation'),0)>100
     or coalesce(cmd->>'stockLocation','') ~ '[[:cntrl:]]'
     or jsonb_typeof(cmd->'expectedUpdatedAt') is distinct from 'string'
     or cmd->>'expectedUpdatedAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
   then raise exception 'Invalid stock row.' using errcode='22023'; end if;
   if (cmd->>'expectedActorId')::uuid<>actor then raise exception 'Stock access denied.' using errcode='42501'; end if;
   stock_id := (cmd->>'stockId')::uuid;
   if stock_id=any(stock_ids) then raise exception 'Duplicate stock row.' using errcode='22023'; end if;
   stock_ids := array_append(stock_ids,stock_id);
 end loop;
 -- Consistent order for concurrent batches, regardless of review display order.
 -- Any error escapes the function, rolling back all row updates and ledger entries.
 for cmd in select value from jsonb_array_elements(p_commands)
   order by (value->>'productVariantId')::uuid,(value->>'stockId')::uuid
 loop
   receipts := receipts || jsonb_build_array(public.adjust_reviewed_seller_inventory(
     (cmd->>'stockId')::uuid,(cmd->>'businessId')::uuid,(cmd->>'productVariantId')::uuid,
     cmd->>'stockLocation',(cmd->>'expectedOnHand')::integer,(cmd->>'expectedReserved')::integer,
     (cmd->>'expectedUpdatedAt')::timestamptz,(cmd->>'quantityOnHand')::integer));
 end loop;
 return jsonb_build_object('state','updated','actorId',actor,'receipts',receipts);
end;
$function$;
revoke all on function public.vetit_adjust_stock_batch(jsonb) from public,anon,authenticated;
grant execute on function public.vetit_adjust_stock_batch(jsonb) to authenticated;
commit;
