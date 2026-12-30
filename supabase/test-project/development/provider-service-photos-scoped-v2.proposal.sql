-- UNAPPROVED scoped-v2 compatibility proposal after provider service edit.
-- Preserve current restricted product Storage; narrow service uploads and deny client service deletion.
-- TEST ONLY, after provider-service-edit-v1. Keep uploads private and reuse the
-- existing storage policies with a narrowly scoped service insert branch; never grant publication, replace bytes or cancel
-- an uploaded object. A failed upload can resume its existing reservation.
begin;
-- Compare the identified Test predecessor under a fixed visible schema path.
-- Stop if a policy, role, mode, expression or RLS setting differs. This is not
-- a substitute for managed Storage/recovery/DDL execution review.
set local search_path=pg_catalog,public;
do $storage_preflight$
begin
 if not exists(select 1 from pg_catalog.pg_class where oid='storage.objects'::regclass and relrowsecurity) or exists(
  select 1 from (values
   ('seller removes own listing images','d',true,ARRAY['authenticated']::text[],'2b9541859796ab8eb4cb16d2b96f49fcef3dea6b62efaa3b58525dd27838df63','e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
   ('seller uploads listing images','a',true,ARRAY['authenticated']::text[],'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855','370a4fb68abf5040349a953c84af5138aa01fd95ea5f3a71e24e64b5545d1473'),
   ('vetit listing image delete boundary','d',false,ARRAY['authenticated']::text[],'56531c7710401f1a82d0614ac2237c1808005d169ac833b20032d10caea7dbac','e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
   ('vetit listing image insert boundary','a',false,ARRAY['authenticated']::text[],'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855','d44990f3c03cb3001795caa6ed4e46d5b90ccdf7d77896a7388a9ad103b7583c'),
   ('vetit listing image update boundary','w',false,ARRAY['authenticated']::text[],'7bd878bd517a6f90ceacab255abe0c010dfa938e8b231bf82dc4ffb6e1164a4e','7bd878bd517a6f90ceacab255abe0c010dfa938e8b231bf82dc4ffb6e1164a4e'),
   ('vetit_service_image_delete','d',true,ARRAY['authenticated']::text[],'47e7242fe9b769fb67dbe7995289b8eb49bbe26ef487a9495b8579c8b9060190','e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'),
   ('vetit_service_image_insert','a',true,ARRAY['authenticated']::text[],'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855','47e7242fe9b769fb67dbe7995289b8eb49bbe26ef487a9495b8579c8b9060190')
  ) e(name,command,permissive,roles,using_sha256,check_sha256)
  left join pg_catalog.pg_policy p on p.polrelid='storage.objects'::regclass and p.polname=e.name
  where p.oid is null or p.polcmd::text is distinct from e.command
   or p.polpermissive is distinct from e.permissive
   or ARRAY(select r.rolname::text from pg_catalog.pg_roles r where r.oid=any(p.polroles) order by r.rolname) is distinct from e.roles
   or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),''),'UTF8')),'hex') is distinct from e.using_sha256
   or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),''),'UTF8')),'hex') is distinct from e.check_sha256
 ) then raise exception 'Reviewed listing image Storage predecessor required; stop before photo policy changes.';end if;
end;$storage_preflight$;

create or replace function vetit_provider_services.photo_snapshot(p_business uuid,p_listing uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('listingId',l.id,'title',l.title,'status',l.moderation_status,
  'revision',case when l.moderation_status='draft' and not exists(select 1 from vetit_moderation.cases where subject_kind='service' and subject_id=l.id and is_current)
   then vetit_moderation.fingerprint('service',l.id) else null end,
  'images',coalesce((select jsonb_agg(jsonb_build_object(
   'id',i.id,'path',i.storage_object_path,'visibility',i.visibility_status,
   'uploaded',exists(select 1 from storage.objects o where o.bucket_id='listing-images' and o.name=i.storage_object_path)
  ) order by i.sort_order,i.id) from public.listing_images i where i.listing_id=l.id),'[]'::jsonb))
 from public.listings l where l.id=p_listing and l.business_id=p_business and l.kind='service' and l.archived_at is null
$$;
revoke all on function vetit_provider_services.photo_snapshot(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function vetit_provider_services.read_photos(p_business uuid,p_listing uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform vetit_provider_services.require_owner(p_business);
 if (select count(*) from public.listings where business_id=p_business and kind='service' and archived_at is null)>100 then raise exception 'Service workspace limit reached.' using errcode='21000';end if;
 select coalesce(jsonb_agg(vetit_provider_services.photo_snapshot(p_business,l.id) order by l.id),'[]'::jsonb) into result
 from public.listings l where l.business_id=p_business and l.kind='service' and l.archived_at is null and (p_listing is null or l.id=p_listing);
 return result;
end;$$;
revoke all on function vetit_provider_services.read_photos(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_services.read_photos(uuid,uuid) to authenticated;
create or replace function public.read_provider_service_photos_v1(p_business uuid,p_listing uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select vetit_provider_services.read_photos(p_business,p_listing)
$$;
revoke all on function public.read_provider_service_photos_v1(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_provider_service_photos_v1(uuid,uuid) to authenticated;

create or replace function vetit_provider_services.reserve_photo(p_business uuid,p_listing uuid,p_revision text,p_object uuid,p_extension text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare path_text text; snapshot jsonb; result_path text; image_id uuid; existing public.listing_images%rowtype;
begin
 if p_listing is null or p_object is null or p_revision is null or p_revision !~ '^[a-f0-9]{64}$' or p_extension is null or p_extension not in ('jpg','png','webp','avif') then raise exception 'Invalid photo request.' using errcode='22023';end if;
 perform vetit_provider_services.require_owner(p_business);
 perform id from public.profiles where id=auth.uid() for update;
 perform vetit_moderation.lock_subject('seller',p_business);
 perform profile_id from public.business_memberships where profile_id=auth.uid() and business_id=p_business and member_role='owner' and membership_status='active' for share;
 if not found then raise exception 'Eligible sole provider owner required.' using errcode='42501';end if;
 perform vetit_provider_services.require_owner(p_business);
 if not exists(select 1 from public.listings where id=p_listing and business_id=p_business and kind='service' and moderation_status='draft' and archived_at is null) then raise exception 'Private service draft required.' using errcode='42501';end if;
 perform vetit_moderation.lock_subject('service',p_listing);
 snapshot:=vetit_provider_services.photo_snapshot(p_business,p_listing);
 if snapshot->>'revision' is distinct from p_revision then raise exception 'Service photos changed; refresh.' using errcode='40001';end if;
 path_text:=p_business::text||'/'||p_listing::text||'/'||p_object::text||'.'||p_extension;
 if exists(select 1 from storage.objects where bucket_id='listing-images' and name=path_text) then raise exception 'Uploaded photos cannot be overwritten.' using errcode='21000';end if;
 select * into existing from public.listing_images where listing_id=p_listing and storage_object_path=path_text;
 if found then
  if existing.visibility_status<>'visible' then raise exception 'Photo requires review.' using errcode='42501';end if;
  image_id:=existing.id;
 else
  -- An object identifier cannot be reused for another format on this listing.
  if exists(select 1 from public.listing_images where listing_id=p_listing and split_part(split_part(storage_object_path,'/',3),'.',1)=p_object::text) then raise exception 'Photo reservation format changed; refresh.' using errcode='21000';end if;
  result_path:=public.reserve_seller_service_image(p_listing,p_object,p_extension);
  if result_path is distinct from path_text then raise exception 'Photo reservation unconfirmed.' using errcode='40001';end if;
  select id into image_id from public.listing_images where listing_id=p_listing and storage_object_path=path_text;
 end if;
 if image_id is null then raise exception 'Photo reservation unconfirmed.' using errcode='40001';end if;
 return jsonb_build_object('apiVersion',1,'listingId',p_listing,'imageId',image_id,'path',path_text);
end;$$;
revoke all on function vetit_provider_services.reserve_photo(uuid,uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_services.reserve_photo(uuid,uuid,text,uuid,text) to authenticated;
create or replace function public.reserve_provider_service_photo_v1(p_business uuid,p_listing uuid,p_revision text,p_object uuid,p_extension text)
returns jsonb language sql security invoker set search_path='' as $$
 select vetit_provider_services.reserve_photo(p_business,p_listing,p_revision,p_object,p_extension)
$$;
revoke all on function public.reserve_provider_service_photo_v1(uuid,uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.reserve_provider_service_photo_v1(uuid,uuid,text,uuid,text) to authenticated;
-- The older product-only RESTRICTIVE storage insert policy is evaluated
-- in addition to the service permissive policy. Preserve its product and
-- other-bucket predicates exactly, and admit only the scoped service branch.
-- The security-definer predicate exposes a boolean, never paths or rows.
create or replace function public.can_upload_provider_service_photo_v1(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null
 and exists(select 1 from auth.users where id=auth.uid())
 and (select count(*) from public.business_memberships where profile_id=auth.uid() and member_role='owner')=1
 and exists(
  select 1 from public.listing_images i
  join public.listings l on l.id=i.listing_id
  join public.businesses b on b.id=l.business_id
  join public.provider_profiles pp on pp.business_id=b.id
  join public.business_memberships m on m.business_id=b.id
  where i.storage_object_path=p_path and i.visibility_status='visible'
   and public.seller_image_path_is_canonical(p_path,b.id,l.id)
   and l.kind='service' and l.moderation_status='draft' and l.archived_at is null
   and b.is_active and b.archived_at is null and b.country_code='IN'
   and b.verification_status in ('pending','verified','rejected')
   and pp.published_status in ('draft','published') and pp.credential_verification_status<>'rejected'
   and m.profile_id=auth.uid() and m.member_role='owner' and m.membership_status='active'
   and not exists(select 1 from vetit_moderation.cases c where c.subject_kind='service' and c.subject_id=l.id and c.is_current)
 );
$$;
revoke all on function public.can_upload_provider_service_photo_v1(text) from public,anon,authenticated,service_role;
grant execute on function public.can_upload_provider_service_photo_v1(text) to authenticated;

-- Both the permissive and restrictive service insert paths use the exact
-- private reservation check. Preserve the product and other-bucket branches.
alter policy vetit_service_image_insert on storage.objects with check (
 bucket_id='listing-images' and public.can_upload_provider_service_photo_v1(name)
);
alter policy "vetit listing image insert boundary" on storage.objects with check (
(
  bucket_id <> 'listing-images' or exists (
    select 1 from public.listing_images li
    join public.listings l on l.id = li.listing_id
    join public.businesses b on b.id = l.business_id
    join public.business_memberships m on m.business_id = b.id
    where li.storage_object_path = name and li.visibility_status = 'visible'
      and public.seller_image_path_is_canonical(name, b.id, l.id)
      and l.kind = 'product' and l.moderation_status in ('draft', 'rejected') and l.archived_at is null
      and b.is_active and b.archived_at is null and m.profile_id = (select auth.uid())
      and m.membership_status = 'active' and m.member_role in ('owner', 'admin', 'catalog_manager')
  ))
or (bucket_id='listing-images' and public.can_upload_provider_service_photo_v1(name))
);

-- Uploaded service bytes are immutable to client roles in this pilot. Keep
-- ordinary seller product deletion and unrelated bucket rules unchanged.
-- Staff cleanup or lawful removal requires a separately reviewed operation.
alter policy vetit_service_image_delete on storage.objects using (false);
alter policy "vetit listing image delete boundary" on storage.objects using (
(
  bucket_id <> 'listing-images' or exists (
    select 1 from public.listing_images li
    join public.listings l on l.id = li.listing_id
    join public.businesses b on b.id = l.business_id
    join public.business_memberships m on m.business_id = b.id
    where li.storage_object_path = name
      and public.seller_image_path_is_canonical(name, b.id, l.id)
      and l.kind = 'product' and l.moderation_status in ('draft', 'rejected') and l.archived_at is null
      and b.is_active and b.archived_at is null and m.profile_id = (select auth.uid())
      and m.membership_status = 'active' and m.member_role in ('owner', 'admin', 'catalog_manager')
  ))

);

-- The wrapper runs the existing implementation under its owner. Direct legacy
-- reservations would bypass the new revision and sole-provider restrictions.
revoke execute on function public.reserve_seller_service_image(uuid,uuid,text) from public,anon,authenticated,service_role;
commit;
