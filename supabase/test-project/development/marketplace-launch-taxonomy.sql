-- Vetit Online Test only. Seed navigation data, without changing policies or seller records.
begin;

create temporary table launch_species (slug text primary key, label text not null, animal_group text not null) on commit drop;
insert into launch_species values
  ('dogs', 'Dogs', 'companion'),
  ('cats', 'Cats', 'companion'),
  ('fish', 'Aquarium fish', 'aquatic'),
  ('aquatic-invertebrates', 'Aquatic invertebrates', 'aquatic'),
  ('pond-fish', 'Pond fish', 'aquatic'),
  ('birds', 'Pet birds', 'pet-bird'),
  ('rabbits', 'Rabbits', 'small'),
  ('guinea-pigs', 'Guinea pigs', 'small'),
  ('hamsters', 'Hamsters', 'small'),
  ('pet-rodents', 'Other small pets', 'small'),
  ('reptiles', 'Reptiles', 'herp'),
  ('amphibians', 'Amphibians', 'herp'),
  ('cattle', 'Cattle', 'farm'),
  ('buffaloes', 'Buffaloes', 'farm'),
  ('horses', 'Horses', 'equine'),
  ('donkeys-mules', 'Donkeys and mules', 'equine'),
  ('sheep', 'Sheep', 'farm'),
  ('goats', 'Goats', 'farm'),
  ('poultry', 'Chickens', 'poultry'),
  ('ducks-geese', 'Ducks and geese', 'poultry'),
  ('turkeys-quail', 'Turkeys and quail', 'poultry'),
  ('pigs', 'Pigs', 'farm'),
  ('camels', 'Camels', 'farm'),
  ('other-livestock', 'Other livestock', 'farm');
insert into public.animal_species (slug, display_name, is_active)
select slug, label, true from launch_species
on conflict (slug) do nothing;

-- Move the original fixture URLs to public catalogue names while keeping their IDs.
update public.categories as c
set slug = aliases.slug, name = aliases.label
from (values
  ('vetit-test-pet-supplies', 'Test Pet Supplies', 'pet-supplies', 'Pet Supplies'),
  ('vetit-test-feeding-accessories', 'Test Feeding Accessories', 'feeding-accessories', 'Feeding Accessories'),
  ('vetit-test-veterinary-care', 'Test Veterinary Care', 'veterinary-care', 'Veterinary Care')
) as aliases(old_slug, old_label, slug, label)
where c.slug = aliases.old_slug and c.name = aliases.old_label
  and not exists (select 1 from public.categories other where other.slug = aliases.slug);

create temporary table launch_categories (slug text primary key, label text not null, parent_slug text, animal_scope text[] not null) on commit drop;
insert into launch_categories values
  ('pet-supplies', 'Pet Supplies', null, array['companion']),
  ('feeding-accessories', 'Feeding Accessories', 'pet-supplies', array['companion']),
  ('dog-food', 'Dog Food', 'pet-supplies', array['dogs']),
  ('puppy-food', 'Puppy Food', 'dog-food', array['dogs']),
  ('adult-dog-food', 'Adult Dog Food', 'dog-food', array['dogs']),
  ('senior-dog-food', 'Senior Dog Food', 'dog-food', array['dogs']),
  ('cat-food', 'Cat Food', 'pet-supplies', array['cats']),
  ('kitten-food', 'Kitten Food', 'cat-food', array['cats']),
  ('adult-cat-food', 'Adult Cat Food', 'cat-food', array['cats']),
  ('senior-cat-food', 'Senior Cat Food', 'cat-food', array['cats']),
  ('pet-treats', 'Treats', 'pet-supplies', array['companion']),
  ('pet-grooming', 'Grooming Supplies', 'pet-supplies', array['companion']),
  ('pet-toys', 'Toys and Enrichment', 'pet-supplies', array['companion']),
  ('pet-bedding', 'Beds and Carriers', 'pet-supplies', array['companion']),
  ('cat-litter', 'Litter and Trays', 'pet-supplies', array['cats']),
  ('pet-walking', 'Collars, Leads and Harnesses', 'pet-supplies', array['dogs']),
  ('pet-health', 'Health and Hygiene', 'pet-supplies', array['companion']),
  ('aquarium-pond', 'Aquarium and Pond Supplies', null, array['aquatic']),
  ('aquatic-feed', 'Fish and Invertebrate Food', 'aquarium-pond', array['aquatic']),
  ('aquatic-tanks', 'Tanks and Pond Equipment', 'aquarium-pond', array['aquatic']),
  ('aquatic-filtration', 'Filtration and Aeration', 'aquarium-pond', array['aquatic']),
  ('aquatic-water-care', 'Water Care and Testing', 'aquarium-pond', array['aquatic']),
  ('pet-bird-supplies', 'Pet Bird Supplies', null, array['pet-bird']),
  ('bird-food', 'Bird Food and Treats', 'pet-bird-supplies', array['pet-bird']),
  ('bird-housing', 'Cages, Perches and Bedding', 'pet-bird-supplies', array['pet-bird']),
  ('bird-enrichment', 'Bird Toys and Enrichment', 'pet-bird-supplies', array['pet-bird']),
  ('small-animal-supplies', 'Small Animal Supplies', null, array['small']),
  ('small-animal-food', 'Hay, Food and Treats', 'small-animal-supplies', array['small']),
  ('small-animal-housing', 'Hutches, Habitats and Bedding', 'small-animal-supplies', array['small']),
  ('small-animal-care', 'Small Animal Care and Enrichment', 'small-animal-supplies', array['small']),
  ('reptile-amphibian-supplies', 'Reptile and Amphibian Supplies', null, array['herp']),
  ('herp-food', 'Food and Supplements', 'reptile-amphibian-supplies', array['herp']),
  ('herp-habitats', 'Terrariums and Substrates', 'reptile-amphibian-supplies', array['herp']),
  ('herp-lighting', 'Heating, Lighting and Humidity', 'reptile-amphibian-supplies', array['herp']),
  ('livestock-supplies', 'Livestock Supplies', null, array['farm']),
  ('livestock-feed', 'Livestock Feed and Forage', 'livestock-supplies', array['farm']),
  ('cattle-buffalo-feed', 'Cattle and Buffalo Feed', 'livestock-feed', array['cattle', 'buffaloes']),
  ('calf-feed', 'Calf Feed and Rearing Supplies', 'livestock-feed', array['cattle', 'buffaloes']),
  ('sheep-goat-feed', 'Sheep and Goat Feed', 'livestock-feed', array['sheep', 'goats']),
  ('pig-feed', 'Pig Feed', 'livestock-feed', array['pigs']),
  ('livestock-supplements', 'Minerals and Supplements', 'livestock-supplies', array['farm']),
  ('livestock-care', 'Handling, Hygiene and Animal Care', 'livestock-supplies', array['farm']),
  ('dairy-supplies', 'Dairy and Milking Supplies', 'livestock-supplies', array['cattle', 'buffaloes', 'goats', 'sheep']),
  ('farm-equipment', 'Farm Equipment and Housing', 'livestock-supplies', array['farm']),
  ('equine-supplies', 'Horse and Equine Supplies', null, array['equine']),
  ('equine-feed', 'Equine Feed and Supplements', 'equine-supplies', array['equine']),
  ('equine-tack', 'Tack and Stable Supplies', 'equine-supplies', array['equine']),
  ('equine-care', 'Grooming and Hoof Care', 'equine-supplies', array['equine']),
  ('poultry-supplies', 'Poultry Supplies', null, array['poultry']),
  ('poultry-feed', 'Poultry Feed and Supplements', 'poultry-supplies', array['poultry']),
  ('poultry-housing', 'Coops, Bedding and Brooders', 'poultry-supplies', array['poultry']),
  ('poultry-feeding-equipment', 'Poultry Feeders and Drinkers', 'poultry-supplies', array['poultry']);

insert into public.categories (slug, name, kind, moderation_status, sort_order)
select slug, label, 'product', 'active', 100 from launch_categories where parent_slug is null
on conflict (slug) do nothing;

-- Insert in depth order. Existing administrator slugs or visibility settings are preserved.
do $taxonomy$
declare added integer;
begin
  loop
    insert into public.categories (slug, name, parent_id, kind, moderation_status, sort_order)
    select seed.slug, seed.label, parent.id, 'product', 'active', 100
    from launch_categories seed
    join public.categories parent on parent.slug = seed.parent_slug and parent.kind in ('product', 'both')
    on conflict (slug) do nothing;
    get diagnostics added = row_count;
    exit when added = 0;
  end loop;
  if exists (
    select 1 from launch_categories seed
    left join public.categories c on c.slug = seed.slug
    left join public.categories parent on parent.id = c.parent_id
    where c.id is null or c.kind not in ('product', 'both') or parent.slug is distinct from seed.parent_slug
  ) or exists (
    select 1 from public.categories where slug in
      ('vetit-test-pet-supplies', 'vetit-test-feeding-accessories', 'vetit-test-veterinary-care')
      and moderation_status = 'active'
  ) then
    raise exception 'Existing Test categories conflict with the launch taxonomy';
  end if;
end;
$taxonomy$;

insert into public.category_species (category_id, species_id)
select c.id, s.id
from launch_categories seed
join public.categories c on c.slug = seed.slug
join launch_species scope on scope.animal_group = any(seed.animal_scope) or scope.slug = any(seed.animal_scope)
join public.animal_species s on s.slug = scope.slug
on conflict (category_id, species_id) do nothing;

commit;
