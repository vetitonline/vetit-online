-- Run separately from schema migrations on the approved Vetit Test project only.
-- Insert missing fixture taxonomy; preserve any existing administrator settings.
begin;

insert into public.markets (country_code, currency_code, market_status, locale, timezone)
values ('IN', 'INR', 'active', 'en-IN', 'Asia/Kolkata')
on conflict (country_code) do nothing;

insert into public.animal_species (slug, display_name, is_active)
values ('dogs', 'Dogs', true), ('cats', 'Cats', true)
on conflict (slug) do nothing;

insert into public.categories (name, slug, kind, moderation_status, sort_order)
values
  ('Test Pet Supplies', 'vetit-test-pet-supplies', 'product', 'active', 900),
  ('Test Veterinary Care', 'vetit-test-veterinary-care', 'service', 'active', 901)
on conflict (slug) do nothing;

insert into public.categories (name, slug, kind, moderation_status, sort_order, parent_id)
select 'Test Feeding Accessories', 'vetit-test-feeding-accessories', 'product', 'active', 900, id
from public.categories where slug = 'vetit-test-pet-supplies'
on conflict (slug) do nothing;

do $fixture$
begin
  if not exists (select 1 from public.markets where country_code='IN' and currency_code='INR' and market_status='active')
    or (select count(*) from public.animal_species where slug in ('dogs','cats') and is_active) <> 2
    or not exists (
      select 1 from public.categories parent join public.categories child on child.parent_id=parent.id
      where parent.slug='vetit-test-pet-supplies' and parent.name='Test Pet Supplies'
        and parent.parent_id is null and child.slug='vetit-test-feeding-accessories'
        and child.name='Test Feeding Accessories' and parent.kind='product' and child.kind='product'
        and parent.moderation_status='active' and child.moderation_status='active'
    )
    or not exists (
      select 1 from public.categories where slug='vetit-test-veterinary-care'
        and name='Test Veterinary Care' and kind='service' and moderation_status='active' and parent_id is null
    ) then
    raise exception 'Existing Test taxonomy or market conflicts with the fixture; review without overwriting';
  end if;
end;
$fixture$;

insert into public.category_species (category_id, species_id)
select c.id, s.id from public.categories c cross join public.animal_species s
where c.slug in ('vetit-test-pet-supplies','vetit-test-feeding-accessories','vetit-test-veterinary-care')
  and s.slug in ('dogs','cats')
on conflict (category_id,species_id) do nothing;

commit;
