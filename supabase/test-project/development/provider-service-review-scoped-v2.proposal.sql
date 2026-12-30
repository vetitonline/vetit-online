-- UNAPPROVED scoped-v2 compatibility proposal for the exact reviewed Test predecessor.
-- Supersedes v1 for a business-scoped database; do not apply either to hosted Test without reviewed recovery and authorization.
-- TEST ONLY, after provider-service-photos-v1 and the historical moderation
-- fixtures. No worker, policy, evidence, provider publication or hosted changes.
begin;
-- Refuse any unexpected predecessor or unreviewed security drift. Exact body
-- comparisons normalize line endings only; this is not hosted authorization.
do $scope_preflight$
begin
 if exists (select 1 from (values
  ('vetit_moderation.has_scope(uuid,text)','d14b6bd55e8b8f446a6299f9dc4192febcbd8f1389f23b8f12c7b4bff6d03eec'),
  ('vetit_moderation.has_any_scope()','5b0d7de448c7f2b1e0793aae534799d46b49c06a7d5470dee2e7a6966ef48ac3'),
  ('vetit_moderation.require_scope(uuid,text)','2b044e1baa43b21301644dff72d95045e157ddafe45900d6a3a006e6136bf8d5'),
  ('vetit_moderation.is_admin()','8fbbcf75597584a77e4867b774ad6e2f5177333866af67aa5d9b62a6e7864c37'),
  ('vetit_moderation.reviewer_eligible()','3381a752602f1f9dbf32a84534eb28be467301a65b00b83391960c1c8dbbb6e2'),
  ('public.guard_seller_catalog_mutations()','7f04ae8650ac83e311fe834c9af8cdb169ddfdca26af683c3ce1c2b27333800b')
 ) e(signature,body_sha256) left join pg_catalog.pg_proc p on p.oid=pg_catalog.to_regprocedure(e.signature)
 where p.oid is null or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(p.prosrc,E'\r\n',E'\n'),'UTF8')),'hex') is distinct from e.body_sha256) then
  raise exception 'Expected reviewed business-scoped moderation predecessor; stop before provider activation.';
 end if;
end;$scope_preflight$;


-- Keep the existing audited opening implementation for seller/product and
-- the new revision-checked service command; remove the old direct service path.
alter function public.moderation_open(text,uuid) set schema vetit_provider_services;
alter function vetit_provider_services.moderation_open(text,uuid) rename to legacy_moderation_open;
revoke all on function vetit_provider_services.legacy_moderation_open(text,uuid) from public,anon,authenticated,service_role;
create function vetit_provider_services.open_nonservice(p_kind text,p_subject uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_kind is null or p_kind not in ('seller','product') then raise exception 'Use private service review submission.' using errcode='42501';end if;
 return vetit_provider_services.legacy_moderation_open(p_kind,p_subject);
end;$$;
revoke all on function vetit_provider_services.open_nonservice(text,uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_services.open_nonservice(text,uuid) to authenticated;
create function public.moderation_open(p_kind text,p_subject uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select vetit_provider_services.open_nonservice(p_kind,p_subject)
$$;
revoke all on function public.moderation_open(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.moderation_open(text,uuid) to authenticated;

-- The editor intentionally excludes scheduled/booked legacy drafts. Keep
-- those outside this first version of the submission/correction workflow.
create function vetit_provider_services.unscheduled(p_listing uuid)
returns boolean language sql stable set search_path='' as $$
 select not exists(select 1 from public.appointment_slots where service_listing_id=p_listing)
 and not exists(select 1 from public.bookings where service_listing_id=p_listing)
 and not exists(select 1 from public.service_availability_rules where service_listing_id=p_listing)
 and not exists(select 1 from public.service_availability_exceptions where service_listing_id=p_listing)
$$;
revoke all on function vetit_provider_services.unscheduled(uuid) from public,anon,authenticated,service_role;

create function vetit_provider_services.review_snapshot(p_business uuid,p_listing uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare l public.listings%rowtype; c vetit_moderation.cases%rowtype; policy uuid; classification text; blockers text[]:='{}'; rev text; can_resume boolean:=false;
begin
 select * into l from public.listings where id=p_listing and business_id=p_business and kind='service' and archived_at is null;
 if not found then return null;end if;
 -- Preserve the last corrections note after the current case has been closed.
 select * into c from vetit_moderation.cases where subject_kind='service' and subject_id=p_listing and business_id=p_business order by is_current desc,created_at desc,id desc limit 1;
 policy:=vetit_moderation.policy_for('service',p_listing);
 select p.classification into classification from vetit_moderation.policies p where id=policy;
 if l.moderation_status='draft' and not coalesce(c.is_current,false) then
  if not exists(select 1 from public.businesses where id=p_business and verification_status='verified') then blockers:=array_append(blockers,'SELLER_NOT_VERIFIED');end if;
  if policy is null then blockers:=array_append(blockers,'POLICY_UNAVAILABLE');elsif classification='prohibited' then blockers:=array_append(blockers,'PROHIBITED');end if;
  if vetit_provider_services.editable_snapshot(p_business,p_listing) is null
     or not exists(select 1 from public.markets where country_code='IN' and market_status='active' and currency_code='INR')
     or not exists(select 1 from public.categories where id=l.category_id and kind in ('service','both') and moderation_status='active')
     or exists(select 1 from public.listing_species s join public.animal_species a on a.id=s.species_id where s.listing_id=l.id and (not a.is_active or (exists(select 1 from public.category_species cs where cs.category_id=l.category_id) and not exists(select 1 from public.category_species cs where cs.category_id=l.category_id and cs.species_id=s.species_id)))) then blockers:=array_append(blockers,'SERVICE_DETAILS_REQUIRED');end if;
  if not exists(select 1 from public.listing_images i join storage.objects o on o.bucket_id='listing-images' and o.name=i.storage_object_path where i.listing_id=l.id and i.visibility_status='visible' and public.seller_image_path_is_canonical(i.storage_object_path,p_business,p_listing))
   or exists(select 1 from public.listing_images i where i.listing_id=l.id and (i.visibility_status<>'visible' or not public.seller_image_path_is_canonical(i.storage_object_path,p_business,p_listing) or not exists(select 1 from storage.objects o where o.bucket_id='listing-images' and o.name=i.storage_object_path))) then blockers:=array_append(blockers,'IMAGES_REQUIRED');end if;
 elsif l.moderation_status='rejected' and c.is_current and c.state='corrections' then
  can_resume:=vetit_provider_services.unscheduled(p_listing);
  if not can_resume then blockers:=array_append(blockers,'SERVICE_DETAILS_REQUIRED');end if;
 end if;
 if (l.moderation_status='draft' and not coalesce(c.is_current,false)) or can_resume then
  rev:=encode(sha256(convert_to(jsonb_build_array(vetit_moderation.fingerprint('service',p_listing),l.moderation_status,policy,c.id,c.version,c.is_current,blockers,can_resume)::text,'UTF8')),'hex');
 end if;
 return jsonb_build_object('listingId',l.id,'title',l.title,'status',l.moderation_status,'revision',rev,'blockers',to_jsonb(blockers),
 'canSubmit',l.moderation_status='draft' and rev is not null and cardinality(blockers)=0,
 'canResume',can_resume,'caseId',c.id,'caseState',c.state,'caseVersion',c.version,'caseCurrent',coalesce(c.is_current,false),'caseReasons',to_jsonb(coalesce(c.reasons,'{}'::text[])),'correction',case when c.state='corrections' then c.correction else '' end);
end;$$;
revoke all on function vetit_provider_services.review_snapshot(uuid,uuid) from public,anon,authenticated,service_role;
create function vetit_provider_services.read_reviews(p_business uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform vetit_provider_services.require_owner(p_business);
 if (select count(*) from public.listings where business_id=p_business and kind='service' and archived_at is null)>100 then raise exception 'Service workspace limit reached.' using errcode='21000';end if;
 select coalesce(jsonb_agg(vetit_provider_services.review_snapshot(p_business,l.id) order by l.id),'[]'::jsonb) into result
 from public.listings l where l.business_id=p_business and l.kind='service' and l.archived_at is null;
 return result;
end;$$;
revoke all on function vetit_provider_services.read_reviews(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_services.read_reviews(uuid) to authenticated;
create function public.read_provider_service_reviews_v1(p_business uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select vetit_provider_services.read_reviews(p_business)
$$;
revoke all on function public.read_provider_service_reviews_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_provider_service_reviews_v1(uuid) to authenticated;

-- The existing listing guard must recognize just one additional transition:
-- rejected-with-current-corrections -> draft. An unforgeable private audit
-- event, created in the same transaction by the command below, is required
-- in addition to the action GUC. No table grant or approval bypass is added.
create function vetit_provider_services.is_correction_resume(p_business uuid,p_listing uuid)
returns boolean language sql stable set search_path='' as $$
 select coalesce(current_setting('vetit.seller_action',true),'')='resume_service_corrections'
 and auth.uid() is not null
 and vetit_provider_services.unscheduled(p_listing)
 and (select count(*) from public.business_memberships where profile_id=auth.uid() and member_role='owner')=1
 and exists(select 1 from public.business_memberships where business_id=p_business and profile_id=auth.uid() and member_role='owner' and membership_status='active')
 and exists(select 1 from vetit_moderation.cases c join vetit_moderation.events e on e.case_id=c.id
  where c.subject_kind='service' and c.subject_id=p_listing and c.business_id=p_business and c.is_current and c.state='corrections'
   and e.operation='resume_corrections' and e.actor_id=auth.uid() and e.request_id::text=coalesce(current_setting('vetit.service_correction_request',true),'')
 );
$$;
revoke all on function vetit_provider_services.is_correction_resume(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.guard_seller_catalog_mutations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requester_id uuid := auth.uid();
  is_vetit_admin boolean := false;
  seller_action text := coalesce(current_setting('vetit.seller_action', true), '');
  parent_id uuid;
  parent_business_id uuid;
  parent_status text;
  parent_archived timestamptz;
  business_active boolean;
  business_archived timestamptz;
  role_allowed boolean;
  image_count integer;
  allow_submitted_image_cleanup boolean := false;
begin
  if tg_table_name = 'businesses' then
    is_vetit_admin := vetit_moderation.has_scope(new.id,'review');
    if new.business_type is distinct from old.business_type
       or new.country_code is distinct from old.country_code
       or new.archived_at is distinct from old.archived_at then
      raise exception 'Seller profile type, market and archive state are controlled by Vetit.' using errcode = '42501';
    end if;
    if (new.verification_status is distinct from old.verification_status or new.is_active is distinct from old.is_active)
       and (not is_vetit_admin or seller_action <> 'business_moderation') then
      raise exception 'Use the Vetit business review operation to change verification.' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_table_name = 'listings' then
    is_vetit_admin := vetit_moderation.has_scope(new.business_id,'review');
    if tg_op = 'INSERT' then
      if not ((seller_action = 'save' and new.kind = 'product') or (seller_action = 'save_service' and new.kind = 'service')) or new.moderation_status <> 'draft'
         or new.moderated_by is not null or new.moderated_at is not null then
        raise exception 'Listings must be created as seller product drafts through the seller operation.' using errcode = '42501';
      end if;
      parent_id := new.id;
      parent_business_id := new.business_id;
    else
      parent_id := old.id;
      parent_business_id := old.business_id;
      if new.id is distinct from old.id or new.business_id is distinct from old.business_id
         or new.kind is distinct from old.kind or new.archived_at is distinct from old.archived_at then
        raise exception 'Listing identity, business, kind and archive state are immutable through seller operations.' using errcode = '42501';
      end if;
      if (new.category_id is distinct from old.category_id or new.title is distinct from old.title
          or new.slug is distinct from old.slug or new.description is distinct from old.description)
         and seller_action <> 'save' then
        raise exception 'Listing content must be changed through the seller draft operation.' using errcode = '42501';
      end if;
      if new.moderated_by is distinct from old.moderated_by or new.moderated_at is distinct from old.moderated_at then
        -- Only the scoped, authorized resubmission transition may clear old review metadata.
        if seller_action = 'submit' and old.moderation_status in ('draft', 'rejected')
           and new.moderation_status = 'submitted'
           and new.moderated_by is null and new.moderated_at is null then
          null;
        elsif old.kind='service' and old.moderation_status='rejected' and new.moderation_status='draft'
           and new.moderated_by is null and new.moderated_at is null
           and vetit_provider_services.is_correction_resume(old.business_id,old.id) then
          null;
        elsif not is_vetit_admin or seller_action <> 'moderation' then
          raise exception 'Only the scoped Vetit moderation operation can change review metadata.' using errcode = '42501';
        end if;
      end if;
      if new.moderation_status is distinct from old.moderation_status then
        if seller_action = 'submit' and old.moderation_status in ('draft', 'rejected') and new.moderation_status = 'submitted'
           and new.moderated_by is null and new.moderated_at is null then
          null;
        elsif old.kind='service' and old.moderation_status='rejected' and new.moderation_status='draft'
           and new.moderated_by is null and new.moderated_at is null
           and vetit_provider_services.is_correction_resume(old.business_id,old.id) then
          null;
        elsif seller_action = 'moderation' and is_vetit_admin and old.moderation_status = 'submitted'
           and new.moderation_status in ('published', 'rejected') then
          null;
        else
          raise exception 'Use submit_seller_product or the scoped Vetit review operation to change listing status.' using errcode = '42501';
        end if;
      elsif old.moderation_status in ('submitted', 'published') and seller_action = 'save' then
        raise exception 'Products in review or published cannot be edited by sellers.' using errcode = '42501';
      end if;
      if old.moderation_status in ('submitted', 'published')
         and (new.category_id is distinct from old.category_id or new.title is distinct from old.title
              or new.slug is distinct from old.slug or new.description is distinct from old.description) then
        raise exception 'Products in review or published cannot be edited by sellers.' using errcode = '42501';
      end if;
    end if;

    select b.is_active, b.archived_at into business_active, business_archived
    from public.businesses b where b.id = parent_business_id for share;
    if not found or not business_active or business_archived is not null then
      raise exception 'The seller profile is inactive.' using errcode = '42501';
    end if;
    if seller_action <> 'moderation' then
      select exists (
        select 1 from public.business_memberships m where m.business_id = parent_business_id and m.profile_id = requester_id
          and m.membership_status = 'active' and m.member_role in ('owner', 'admin', 'catalog_manager')
      ) into role_allowed;
      if not role_allowed then raise exception 'You do not have catalog access to this seller profile.' using errcode = '42501'; end if;
    elsif not is_vetit_admin then
      raise exception 'Vetit administrator access is required.' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then parent_id := old.listing_id; else parent_id := new.listing_id; end if;
  if tg_op = 'UPDATE' and (new.listing_id is distinct from old.listing_id) then
    raise exception 'A catalogue record cannot be moved to another listing.' using errcode = '42501';
  end if;

  -- Serialize child mutations against submit/moderation on the parent listing.
  select l.business_id into parent_business_id from public.listings l where l.id = parent_id;
  if not found then raise exception 'Parent product is unavailable.' using errcode = '42501'; end if;
  is_vetit_admin := vetit_moderation.has_scope(parent_business_id,'review');
  select b.is_active, b.archived_at into business_active, business_archived
  from public.businesses b where b.id = parent_business_id for share;
  if not found or not business_active or business_archived is not null then raise exception 'Seller profile is inactive.' using errcode = '42501'; end if;
  if seller_action = 'moderation' and is_vetit_admin and tg_table_name = 'listing_markets' then
    role_allowed := true;
  else
    select exists (
      select 1 from public.business_memberships m where m.business_id = parent_business_id and m.profile_id = requester_id
        and m.membership_status = 'active' and m.member_role in ('owner', 'admin', 'catalog_manager')
    ) into role_allowed;
  end if;
  if not role_allowed then raise exception 'You do not have catalog access to this product.' using errcode = '42501'; end if;

  select l.moderation_status, l.archived_at into parent_status, parent_archived
  from public.listings l where l.id = parent_id for update;
  if not found or parent_archived is not null then raise exception 'Parent product is unavailable.' using errcode = '42501'; end if;
  -- Keep image-specific fields behind a table/op check: trigger records have
  -- different shapes, so referencing OLD.storage_object_path in the shared
  -- predicate can fail on unrelated child-table operations.
  if tg_table_name = 'listing_images' and tg_op = 'DELETE' and parent_status = 'submitted' then
    select not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'listing-images' and o.name = old.storage_object_path
    ) into allow_submitted_image_cleanup;
  end if;
  if parent_status not in ('draft', 'rejected')
     and not (tg_table_name = 'listing_markets' and seller_action = 'moderation' and is_vetit_admin and parent_status = 'submitted')
     and not allow_submitted_image_cleanup then
    raise exception 'Only draft or rejected products can be changed.' using errcode = '42501';
  end if;

  if tg_table_name = 'listing_images' then
    if tg_op = 'INSERT' then
      if not public.seller_image_path_is_canonical(new.storage_object_path, parent_business_id, parent_id) then
        raise exception 'Product image paths must use the canonical seller/listing/UUID path.' using errcode = '22023';
      end if;
      if new.visibility_status is distinct from 'visible' or length(coalesce(new.alt_text, '')) > 500 then
        raise exception 'Product photos must be visible catalogue images with a description under 500 characters.' using errcode = '22023';
      end if;
      select count(*) into image_count from public.listing_images li where li.listing_id = parent_id;
      if image_count >= 5 then raise exception 'A product can have at most five images.' using errcode = '22023'; end if;
      new.sort_order := coalesce((select max(li.sort_order) from public.listing_images li where li.listing_id = parent_id), -1) + 1;
    elsif tg_op = 'UPDATE' then
      if new.storage_object_path is distinct from old.storage_object_path then
        raise exception 'Product image object paths are immutable.' using errcode = '42501';
      end if;
      if new.visibility_status is distinct from old.visibility_status then
        raise exception 'Only Vetit moderation can change product image visibility.' using errcode = '42501';
      end if;
      if length(coalesce(new.alt_text, '')) > 500 then raise exception 'Image description is too long.' using errcode = '22023'; end if;
    end if;
  elsif seller_action <> 'save' and not (tg_table_name = 'listing_markets' and seller_action = 'moderation' and is_vetit_admin) then
    raise exception 'Catalogue records must be changed through the scoped seller operation.' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.guard_seller_catalog_mutations() from public, anon, authenticated;

create function vetit_provider_services.change_review(p_business uuid,p_listing uuid,p_revision text,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snap jsonb; after_snap jsonb; opened jsonb; c vetit_moderation.cases%rowtype; req uuid;
begin
 if p_listing is null or p_revision is null or p_revision !~ '^[a-f0-9]{64}$' or p_action is null or p_action not in ('submit_review','resume_corrections') then raise exception 'Invalid service review request.' using errcode='22023';end if;
 perform vetit_provider_services.require_owner(p_business);
 perform id from public.profiles where id=auth.uid() for update;
 perform vetit_moderation.lock_subject('seller',p_business);
 perform profile_id from public.business_memberships where profile_id=auth.uid() and business_id=p_business and member_role='owner' and membership_status='active' for share;
 if not found then raise exception 'Eligible sole provider owner required.' using errcode='42501';end if;
 perform vetit_provider_services.require_owner(p_business);
 if not exists(select 1 from public.listings where id=p_listing and business_id=p_business and kind='service' and archived_at is null) then raise exception 'Private service review access denied.' using errcode='42501';end if;
 perform vetit_moderation.lock_subject('service',p_listing);
 snap:=vetit_provider_services.review_snapshot(p_business,p_listing);
 if snap->>'revision' is distinct from p_revision then raise exception 'Service review changed; refresh.' using errcode='40001';end if;
 if p_action='submit_review' then
  if not coalesce((snap->>'canSubmit')::boolean,false) then raise exception 'Service submission requirements are incomplete.' using errcode='22023';end if;
  opened:=vetit_provider_services.legacy_moderation_open('service',p_listing);
  after_snap:=vetit_provider_services.review_snapshot(p_business,p_listing);
  if after_snap->>'status'<>'submitted' or after_snap->>'caseId' is distinct from opened->>'caseId' or after_snap->>'caseState'<>'pending' or not coalesce((after_snap->>'caseCurrent')::boolean,false) then raise exception 'Service submission unconfirmed.' using errcode='40001';end if;
 else
  if not coalesce((snap->>'canResume')::boolean,false) then raise exception 'Only requested corrections can return to a private draft.' using errcode='42501';end if;
  select * into c from vetit_moderation.cases where subject_kind='service' and subject_id=p_listing and is_current for update;
  if c.id is null or c.id::text is distinct from snap->>'caseId' or c.state<>'corrections' then raise exception 'Service review changed; refresh.' using errcode='40001';end if;
  req:=gen_random_uuid();
  insert into vetit_moderation.events(case_id,request_id,actor_id,operation,payload_hash,from_state,to_state,result)
   values(c.id,req,auth.uid(),'resume_corrections',p_revision,'corrections','corrections',jsonb_build_object('caseId',c.id,'listingId',p_listing,'status','draft'));
  perform set_config('vetit.service_correction_request',req::text,true);
  perform set_config('vetit.seller_action','resume_service_corrections',true);
  update public.listings set moderation_status='draft',moderated_by=null,moderated_at=null,updated_at=now() where id=p_listing;
  perform set_config('vetit.seller_action','save',true);
  update public.listing_markets set compliance_status='pending' where listing_id=p_listing and market_code='IN';
  update vetit_moderation.cases set is_current=false where id=c.id;
  after_snap:=vetit_provider_services.review_snapshot(p_business,p_listing);
  if after_snap->>'status'<>'draft' or coalesce((after_snap->>'caseCurrent')::boolean,true) or after_snap->>'caseId' is distinct from c.id::text then raise exception 'Private correction draft unconfirmed.' using errcode='40001';end if;
 end if;
 return jsonb_build_object('apiVersion',1,'action',p_action,'businessId',p_business,'review',after_snap);
end;$$;
revoke all on function vetit_provider_services.change_review(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function vetit_provider_services.change_review(uuid,uuid,text,text) to authenticated;
create function public.change_provider_service_review_v1(p_business uuid,p_listing uuid,p_revision text,p_action text)
returns jsonb language sql security invoker set search_path='' as $$
 select vetit_provider_services.change_review(p_business,p_listing,p_revision,p_action)
$$;
revoke all on function public.change_provider_service_review_v1(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.change_provider_service_review_v1(uuid,uuid,text,text) to authenticated;
commit;
