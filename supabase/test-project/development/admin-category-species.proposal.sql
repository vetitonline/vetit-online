-- Development proposal only. Rehearse against an isolated Test restore before
-- any hosted application. Existing category and species RLS remains authoritative.
begin;
create function public.admin_add_draft_category_species(
  p_category_id uuid, p_species_id uuid, p_expected_updated_at timestamptz
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  category_row public.categories%rowtype;
  species_active boolean;
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'vetit_admin','false') <> 'true' then
    raise exception using errcode='42501', message='Administrator required';
  end if;
  if p_category_id is null or p_species_id is null or p_expected_updated_at is null then
    raise exception using errcode='PT422', message='Invalid mapping';
  end if;

  select * into category_row from public.categories
    where id=p_category_id for update;
  if not found or category_row.kind not in ('product','both')
      or category_row.moderation_status <> 'draft'
      or category_row.updated_at is distinct from p_expected_updated_at then
    raise exception using errcode='PT409', message='Draft changed';
  end if;

  select is_active into species_active from public.animal_species
    where id=p_species_id for share;
  if not found or species_active is not true then
    raise exception using errcode='PT422', message='Active species required';
  end if;

  insert into public.category_species(category_id,species_id)
    values(p_category_id,p_species_id)
    on conflict(category_id,species_id) do nothing;
  if found then
    update public.categories
      set updated_at=greatest(clock_timestamp(),category_row.updated_at+interval '1 microsecond')
      where id=p_category_id;
  end if;
  return jsonb_build_object('categoryId',p_category_id,'speciesId',p_species_id,'state','linked');
end;
$$;
revoke all on function public.admin_add_draft_category_species(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.admin_add_draft_category_species(uuid,uuid,timestamptz) to authenticated;
commit;
