-- Test only. Existing public RLS subqueries depend on these three columns.
-- Anonymous callers must continue to see zero membership rows.
begin;
do $prerequisite$
begin
  if not exists (
    select 1 from pg_catalog.pg_class
    where oid='public.business_memberships'::regclass and relrowsecurity
  ) or pg_catalog.has_table_privilege('anon','public.business_memberships','SELECT') then
    raise exception 'Review membership RLS and existing anonymous privileges before applying';
  end if;
end;
$prerequisite$;

create policy catalogue_anon_memberships_remain_private
on public.business_memberships
as restrictive for select to anon
using (false);

grant select (business_id, profile_id, membership_status)
on public.business_memberships to anon;
commit;
