-- Verified experience reviews, disposable Test only. Legacy review rows are
-- preserved, not certified or copied. No financial or catalogue writes.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required'; end if;
end $guard$;
create schema vetit_reviews;
revoke all on schema vetit_reviews from public,anon,authenticated,service_role;
create role vetit_reviews_runtime nologin noinherit nobypassrls;
grant usage on schema vetit_reviews,public,auth to vetit_reviews_runtime;
grant execute on function auth.uid(),auth.jwt() to vetit_reviews_runtime;
grant select(id,email_confirmed_at) on auth.users to vetit_reviews_runtime;
create function vetit_reviews.member() returns boolean language sql stable set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true'
 and exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null)
$$;
create function vetit_reviews.staff() returns boolean language sql stable set search_path='' as $$
 select vetit_reviews.member() and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
$$;
create function vetit_reviews.safe_comment(v text) returns boolean language sql immutable set search_path='' as $$
 select v is null or coalesce(char_length(v) between 10 and 500 and v=btrim(v) and v !~ '[[:cntrl:]]'
 and v !~* '(https?:|www[.]|@|[<>]|[0-9][0-9 +().-]{6,}[0-9])',false)
$$;
-- Existing public.reviews exposes raw author/evidence IDs. Freeze direct access
-- in this proposal, retain the rows for a separate reconciliation.
revoke all on public.reviews from public,anon,authenticated,service_role;
grant select(id,business_id,category_id,kind,title,moderation_status,archived_at) on public.listings to vetit_reviews_runtime;
grant select(id,display_name,is_active,archived_at,verification_status) on public.businesses to vetit_reviews_runtime;
grant select(id,kind,moderation_status) on public.categories to vetit_reviews_runtime;
grant select(country_code,currency_code,market_status) on public.markets to vetit_reviews_runtime;
grant select(listing_id,market_code,availability_status,compliance_status) on public.listing_markets to vetit_reviews_runtime;
grant select(business_id,published_status,credential_verification_status) on public.provider_profiles to vetit_reviews_runtime;
grant select(business_id,profile_id,membership_status) on public.business_memberships to vetit_reviews_runtime;
grant select(id,customer_profile_id,order_status,market_code,currency_code,total_minor) on public.orders to vetit_reviews_runtime;
grant select(id,order_id,listing_id,business_id,quantity,currency_code) on public.order_items to vetit_reviews_runtime;
grant select(id,order_id,business_id,status,shipped_at,delivered_at) on public.fulfilments to vetit_reviews_runtime;
grant select(fulfilment_id,order_item_id,quantity_shipped) on public.fulfilment_items to vetit_reviews_runtime;
grant select(order_id,booking_id,customer_profile_id,status,amount_minor,currency_code,provider_payment_reference) on public.payments to vetit_reviews_runtime;
grant select(id,customer_profile_id,provider_business_id,service_listing_id,requested_end,status,currency_code) on public.bookings to vetit_reviews_runtime;
create policy review_visible_listing on public.listings for select to vetit_reviews_runtime using (moderation_status='published' and archived_at is null);
create policy review_visible_business on public.businesses for select to vetit_reviews_runtime using (is_active and archived_at is null and verification_status='verified');
create policy review_visible_category on public.categories for select to vetit_reviews_runtime using (moderation_status='active');
create policy review_visible_market on public.markets for select to vetit_reviews_runtime using (country_code='IN' and currency_code='INR' and market_status='active');
create policy review_visible_listing_market on public.listing_markets for select to vetit_reviews_runtime using (market_code='IN' and availability_status='available' and compliance_status='approved');
create policy review_visible_provider on public.provider_profiles for select to vetit_reviews_runtime using (published_status='published' and credential_verification_status='verified');
create policy review_own_membership on public.business_memberships for select to vetit_reviews_runtime using (profile_id=auth.uid());
create policy review_own_order on public.orders for select to vetit_reviews_runtime using (vetit_reviews.member() and customer_profile_id=auth.uid());
create policy review_own_item on public.order_items for select to vetit_reviews_runtime using (exists(select 1 from public.orders o where o.id=order_items.order_id));
create policy review_own_parcel on public.fulfilments for select to vetit_reviews_runtime using (exists(select 1 from public.orders o where o.id=fulfilments.order_id));
create policy review_own_allocation on public.fulfilment_items for select to vetit_reviews_runtime using (exists(select 1 from public.order_items i where i.id=fulfilment_items.order_item_id));
create policy review_own_payment on public.payments for select to vetit_reviews_runtime using (vetit_reviews.member() and customer_profile_id=auth.uid());
create policy review_own_booking on public.bookings for select to vetit_reviews_runtime using (vetit_reviews.member() and customer_profile_id=auth.uid());

create function vetit_reviews.target(k text,i uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select case k when 'product' then (
  select jsonb_build_object('title',l.title,'businessId',b.id)
  from public.listings l join public.businesses b on b.id=l.business_id join public.categories c on c.id=l.category_id
  join public.listing_markets lm on lm.listing_id=l.id join public.markets m on m.country_code=lm.market_code
  where l.id=i and l.kind='product' and l.moderation_status='published' and l.archived_at is null
  and b.is_active and b.archived_at is null and b.verification_status='verified'
  and c.moderation_status='active' and c.kind in ('product','both')
  and lm.market_code='IN' and lm.availability_status='available' and lm.compliance_status='approved' and m.market_status='active' and m.currency_code='INR'
 ) when 'provider' then (
  select jsonb_build_object('title',b.display_name,'businessId',b.id) from public.provider_profiles pp join public.businesses b on b.id=pp.business_id
  where pp.business_id=i and pp.published_status='published' and pp.credential_verification_status='verified'
   and b.is_active and b.archived_at is null and b.verification_status='verified'
   and exists(select 1 from public.markets m where m.country_code='IN' and m.currency_code='INR' and m.market_status='active')
 ) end
$$;
-- Actor-owned exact evidence, not supplied customer/target IDs or a device hint.
-- Item eligibility requires all shipped units delivered consistently and one
-- recorded full capture (or later refunded capture). Booking eligibility is
-- completed, elapsed, India-currency service, not an assertion of payment.
create function vetit_reviews.eligible(k text,i uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare target_id uuid; target jsonb; seller uuid;
begin
 if not vetit_reviews.member() then return null;end if;
 if k='product' then
  select l.id,l.business_id into target_id,seller
  from public.order_items oi join public.orders o on o.id=oi.order_id join public.listings l on l.id=oi.listing_id and l.business_id=oi.business_id
  where oi.id=i and o.customer_profile_id=auth.uid() and o.market_code='IN' and o.currency_code='INR' and oi.currency_code='INR'
  and o.order_status in ('confirmed','processing','fulfilled','refunded') and o.total_minor>0
  and exists(select 1 from public.payments p where p.order_id=o.id and p.booking_id is null and p.customer_profile_id=auth.uid() and p.currency_code='INR'
   and p.status in ('captured','refunded') and p.amount_minor=o.total_minor and nullif(btrim(p.provider_payment_reference),'') is not null)
  and (select count(*) from public.payments p where p.order_id=o.id and p.status in ('captured','refunded'))=1
  and exists(select 1 from public.fulfilment_items a where a.order_item_id=oi.id group by a.order_item_id)
  and (select coalesce(sum(a.quantity_shipped) filter(where f.status='delivered'),0)=oi.quantity
   and count(*)<=500 and coalesce(sum(a.quantity_shipped) filter(where f.status<>'cancelled'),0)=oi.quantity
   and not coalesce(bool_or(f.id is null or f.order_id<>oi.order_id or f.business_id<>oi.business_id or a.quantity_shipped not between 1 and oi.quantity
    or (f.status='delivered' and (f.shipped_at is null or f.delivered_at is null or f.delivered_at<f.shipped_at or f.delivered_at>now()))
    or (f.status<>'delivered' and f.delivered_at is not null)),true)
   from public.fulfilment_items a left join public.fulfilments f on f.id=a.fulfilment_id where a.order_item_id=oi.id);
 elsif k='provider' then
  select b.provider_business_id,b.provider_business_id into target_id,seller from public.bookings b
   join public.listings l on l.id=b.service_listing_id and l.business_id=b.provider_business_id
   where b.id=i and b.customer_profile_id=auth.uid() and b.status='completed' and b.requested_end<=now() and b.currency_code='INR'
    and l.kind='service';
 end if;
 if target_id is null or exists(select 1 from public.business_memberships bm where bm.business_id=seller and bm.profile_id=auth.uid() and bm.membership_status='active') then return null;end if;
 target:=vetit_reviews.target(k,target_id);
 if target is null then return null;end if;
 return jsonb_build_object('kind',k,'evidenceId',i,'targetId',target_id,'title',target->>'title');
end $$;

create table vetit_reviews.entries(
 id uuid primary key default gen_random_uuid(),
 author_id uuid not null references public.profiles(id) on delete cascade,
 kind text not null check(kind in ('product','provider')),
 target_id uuid not null,
 evidence_id uuid not null,
 rating smallint not null check(rating between 1 and 5),
 comment text check(vetit_reviews.safe_comment(comment)),
 status text not null default 'pending' check(status in ('pending','published','rejected','hidden','withdrawn')),
 revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default clock_timestamp(),
 reviewer_id uuid references public.profiles(id) on delete set null,
 reviewed_at timestamptz,
 reason text check(reason in ('policy','privacy','spam','other')),
 published_at timestamptz,
 unique(kind,evidence_id),
 check((status<>'published') or (published_at is not null and reviewed_at is not null)),
 check(reviewer_id is null or reviewer_id<>author_id)
);
create unique index review_one_active_target on vetit_reviews.entries(author_id,kind,target_id) where status in ('pending','published');
create index review_own_page on vetit_reviews.entries(author_id,created_at desc,id desc);
create index review_target_public on vetit_reviews.entries(kind,target_id,published_at desc,id desc) where status='published';
create index review_staff_page on vetit_reviews.entries(created_at desc,id desc);
alter table vetit_reviews.entries enable row level security;
revoke all on vetit_reviews.entries from public,anon,authenticated,service_role;
grant select on vetit_reviews.entries to vetit_reviews_runtime;
grant insert(author_id,kind,target_id,evidence_id,rating,comment) on vetit_reviews.entries to vetit_reviews_runtime;
grant update(status,revision,reviewer_id,reviewed_at,reason,published_at) on vetit_reviews.entries to vetit_reviews_runtime;
create policy review_entries_read on vetit_reviews.entries for select to vetit_reviews_runtime using (
 (vetit_reviews.member() and (author_id=auth.uid() or vetit_reviews.staff())) or
 (status='published' and vetit_reviews.target(kind,target_id) is not null)
);
create policy review_entries_insert on vetit_reviews.entries for insert to vetit_reviews_runtime with check (
 vetit_reviews.member() and author_id=auth.uid() and status='pending' and revision=1
 and (vetit_reviews.eligible(kind,evidence_id)->>'targetId')::uuid=target_id
);
create policy review_entries_update on vetit_reviews.entries for update to vetit_reviews_runtime
 using(vetit_reviews.member() and (author_id=auth.uid() or vetit_reviews.staff()))
 with check(vetit_reviews.member() and ((author_id=auth.uid() and status='withdrawn') or (vetit_reviews.staff() and author_id<>auth.uid() and reviewer_id=auth.uid() and status in ('published','rejected','hidden'))));
create table vetit_reviews.events(
 review_id uuid not null references vetit_reviews.entries(id) on delete cascade,
 revision integer not null check(revision>0),
 actor_id uuid references public.profiles(id) on delete set null,
 status text not null check(status in ('pending','published','rejected','hidden','withdrawn')),
 reason text check(reason in ('policy','privacy','spam','other')),
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(review_id,revision)
);
alter table vetit_reviews.events enable row level security;
revoke all on vetit_reviews.events from public,anon,authenticated,service_role;
grant insert(review_id,revision,actor_id,status,reason) on vetit_reviews.events to vetit_reviews_runtime;
create policy review_event_append on vetit_reviews.events for insert to vetit_reviews_runtime with check (
 vetit_reviews.member() and actor_id=auth.uid() and exists(select 1 from vetit_reviews.entries e
 where e.id=review_id and e.revision=events.revision and e.status=events.status and (e.author_id=auth.uid() or vetit_reviews.staff()))
);
create function vetit_reviews.private_entry(r vetit_reviews.entries) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',r.id,'kind',r.kind,'targetId',r.target_id,'evidenceId',r.evidence_id,
 'title',vetit_reviews.target(r.kind,r.target_id)->>'title','rating',r.rating,'comment',r.comment,'status',r.status,'revision',r.revision,
 'createdAt',r.created_at,'reason',r.reason,'own',r.author_id=auth.uid())
$$;
-- Public projection never contains profile, order, appointment or staff IDs.
create function public.vetit_verified_review_public(p_query jsonb) returns jsonb language plpgsql stable security definer set search_path='' set row_security=on as $$
declare k text:=p_query->>'kind';i uuid; before_at timestamptz; cid uuid; rows jsonb; more boolean; n bigint; average numeric;
begin
 if jsonb_typeof(p_query) is distinct from 'object' or k is null or k not in ('product','provider') or p_query-'kind'-'targetId'-'beforeAt'-'beforeId'<>'{}'::jsonb then return jsonb_build_object('state','invalid_request');end if;
 i:=(p_query->>'targetId')::uuid;before_at:=(p_query->>'beforeAt')::timestamptz;cid:=(p_query->>'beforeId')::uuid;
 if i is null or (before_at is null)<>(cid is null) then return jsonb_build_object('state','invalid_request');end if;
 if vetit_reviews.target(k,i) is null then return jsonb_build_object('state','not_found');end if;
 select count(*),round(avg(rating),1) into n,average from vetit_reviews.entries where kind=k and target_id=i and status='published';
 with page as (select id,rating,comment,published_at from vetit_reviews.entries where kind=k and target_id=i and status='published'
  and (before_at is null or (published_at,id)<(before_at,cid)) order by published_at desc,id desc limit 21),
 first_page as (select * from page order by published_at desc,id desc limit 20)
 select coalesce((select jsonb_agg(jsonb_build_object('id',id,'rating',rating,'comment',comment,'publishedAt',published_at) order by published_at desc,id desc) from first_page),'[]'::jsonb),(select count(*)>20 from page) into rows,more;
 return jsonb_build_object('state','available','kind',k,'targetId',i,'count',n,'average',average,'rows',rows,'more',more);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then return jsonb_build_object('state','invalid_request');
end $$;
create function public.vetit_verified_review_read(p_query jsonb) returns jsonb language plpgsql stable security definer set search_path='' set row_security=on as $$
declare v text:=p_query->>'view';k text:=p_query->>'kind';i uuid; before_at timestamptz; cid uuid; e jsonb; eligible jsonb; r vetit_reviews.entries%rowtype; rows jsonb; more boolean;
begin
 if not vetit_reviews.member() then return jsonb_build_object('state','restricted');end if;
 if jsonb_typeof(p_query) is distinct from 'object' then return jsonb_build_object('state','invalid_request');end if;
 if v='evidence' and k in ('product','provider') and p_query-'view'-'kind'-'evidenceId'='{}'::jsonb then
  i:=(p_query->>'evidenceId')::uuid;if i is null then return jsonb_build_object('state','invalid_request');end if;
  select * into r from vetit_reviews.entries where kind=k and evidence_id=i and author_id=auth.uid();
  if found then e:=vetit_reviews.private_entry(r);
  else
   eligible:=vetit_reviews.eligible(k,i);
   if eligible is null then return jsonb_build_object('state','not_found');end if;
   if exists(select 1 from vetit_reviews.entries where author_id=auth.uid() and kind=k and target_id=(eligible->>'targetId')::uuid and status in ('pending','published')) then
    return jsonb_build_object('state','conflict');end if;
  end if;
  return jsonb_build_object('state','available','actorId',auth.uid(),'view','evidence','eligible',eligible,'entry',e);
 elsif v in ('mine','admin') and p_query-'view'-'beforeAt'-'beforeId'='{}'::jsonb then
  if v='admin' and not vetit_reviews.staff() then return jsonb_build_object('state','restricted');end if;
  before_at:=(p_query->>'beforeAt')::timestamptz;cid:=(p_query->>'beforeId')::uuid;
  if (before_at is null)<>(cid is null) then return jsonb_build_object('state','invalid_request');end if;
  with page as (select x.* from vetit_reviews.entries x where (v='admin' or author_id=auth.uid())
   and (before_at is null or (created_at,id)<(before_at,cid)) order by created_at desc,id desc limit 21),
  first_page as (select * from page order by created_at desc,id desc limit 20)
  select coalesce((select jsonb_agg(vetit_reviews.private_entry(x) order by f.created_at desc,f.id desc) from first_page f join vetit_reviews.entries x on x.id=f.id),'[]'::jsonb),(select count(*)>20 from page) into rows,more;
  return jsonb_build_object('state','available','actorId',auth.uid(),'view',v,'rows',rows,'more',more);
 end if;
 return jsonb_build_object('state','invalid_request');
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then return jsonb_build_object('state','invalid_request');
end $$;
create function public.vetit_verified_review_command(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' set row_security=on as $$
declare a text:=p_command->>'action';k text:=p_command->>'kind';i uuid; rating_value smallint; comment_value text; eligible jsonb; r vetit_reviews.entries%rowtype; decision text; rsn text; rev integer; target jsonb; changed boolean:=false;
begin
 if not vetit_reviews.member() then return jsonb_build_object('state','restricted');end if;
 if jsonb_typeof(p_command) is distinct from 'object' then return jsonb_build_object('state','invalid_request');end if;
 if a='submit' and k in ('product','provider') and p_command-'action'-'kind'-'evidenceId'-'rating'-'comment'-'guidelinesAccepted'='{}'::jsonb
  and p_command->'guidelinesAccepted'='true'::jsonb and jsonb_typeof(p_command->'rating')='number' and (p_command->>'rating')~'^[1-5]$'
  and jsonb_typeof(p_command->'comment') in ('string','null') then
  i:=(p_command->>'evidenceId')::uuid;rating_value:=(p_command->>'rating')::smallint;comment_value:=p_command->>'comment';
  if i is null or not vetit_reviews.safe_comment(comment_value) then return jsonb_build_object('state','invalid_request');end if;
  perform pg_advisory_xact_lock(hashtextextended('vetit-reviews:'||auth.uid()::text,0));
  select * into r from vetit_reviews.entries where kind=k and evidence_id=i and author_id=auth.uid();
  if found then
   if r.rating<>rating_value or r.comment is distinct from comment_value then return jsonb_build_object('state','conflict');end if;
  else
   eligible:=vetit_reviews.eligible(k,i);
   if eligible is null then return jsonb_build_object('state','not_found');end if;
   if exists(select 1 from vetit_reviews.entries where author_id=auth.uid() and kind=k and target_id=(eligible->>'targetId')::uuid and status in ('pending','published')) then return jsonb_build_object('state','conflict');end if;
   if (select count(*) from vetit_reviews.entries where author_id=auth.uid() and created_at>=now()-interval '1 day')>=10 then return jsonb_build_object('state','quota');end if;
   insert into vetit_reviews.entries(author_id,kind,target_id,evidence_id,rating,comment)
    values(auth.uid(),k,(eligible->>'targetId')::uuid,i,rating_value,comment_value) returning * into r; changed:=true;
  end if;
 elsif a in ('withdraw','moderate') then
  if (a='withdraw' and p_command-'action'-'reviewId'-'revision'<>'{}'::jsonb) or
   (a='moderate' and p_command-'action'-'reviewId'-'revision'-'decision'-'reason'<>'{}'::jsonb) then return jsonb_build_object('state','invalid_request');end if;
  i:=(p_command->>'reviewId')::uuid;rev:=(p_command->>'revision')::integer;
  if i is null or rev is null or rev<1 then return jsonb_build_object('state','invalid_request');end if;
  if a='moderate' and not vetit_reviews.staff() then return jsonb_build_object('state','restricted');end if;
  select * into r from vetit_reviews.entries where id=i and (case when a='withdraw' then author_id=auth.uid() else author_id<>auth.uid() end) for update;
  if not found then return jsonb_build_object('state','not_found');end if;
  if a='withdraw' then decision:='withdrawn';
  else
   decision:=p_command->>'decision';rsn:=p_command->>'reason';target:=vetit_reviews.target(r.kind,r.target_id);
   if decision is null or decision not in ('published','rejected','hidden') or (decision='published' and rsn is not null) or
    (decision<>'published' and (rsn is null or rsn not in ('policy','privacy','spam','other'))) then return jsonb_build_object('state','invalid_request');end if;
   if (target is not null and exists(select 1 from public.business_memberships bm where bm.business_id=(target->>'businessId')::uuid and bm.profile_id=auth.uid() and bm.membership_status='active'))
    then return jsonb_build_object('state','restricted');end if;
  end if;
  if r.revision=rev+1 and r.status=decision and (a='withdraw' or (r.reviewer_id=auth.uid() and r.reason is not distinct from rsn)) then null;
  elsif r.revision<>rev then return jsonb_build_object('state','conflict');
  elsif a='withdraw' and r.status in ('pending','published','hidden','rejected') then
   update vetit_reviews.entries set status='withdrawn',revision=revision+1 where id=i returning * into r; changed:=true;
  elsif a='moderate' and ((r.status='pending' and decision in ('published','rejected')) or (r.status='published' and decision='hidden')) then
   if decision='published' and target is null then return jsonb_build_object('state','not_available');end if;
   update vetit_reviews.entries set status=decision,revision=revision+1,reviewer_id=auth.uid(),reviewed_at=clock_timestamp(),reason=rsn,
    published_at=case when decision='published' then clock_timestamp() else published_at end where id=i returning * into r; changed:=true;
  else return jsonb_build_object('state','conflict');end if;
 else return jsonb_build_object('state','invalid_request');end if;
 if changed then insert into vetit_reviews.events(review_id,revision,actor_id,status,reason) values(r.id,r.revision,auth.uid(),r.status,r.reason);end if;
 return jsonb_build_object('state','recorded','actorId',auth.uid(),'entry',vetit_reviews.private_entry(r));
exception when invalid_text_representation or numeric_value_out_of_range then return jsonb_build_object('state','invalid_request');
end $$;
revoke all on all functions in schema vetit_reviews from public,anon,authenticated,service_role;
grant execute on all functions in schema vetit_reviews to vetit_reviews_runtime;
grant create on schema public to vetit_reviews_runtime;
alter function public.vetit_verified_review_read(jsonb) owner to vetit_reviews_runtime;
alter function public.vetit_verified_review_command(jsonb) owner to vetit_reviews_runtime;
alter function public.vetit_verified_review_public(jsonb) owner to vetit_reviews_runtime;
revoke create on schema public from vetit_reviews_runtime;
revoke all on function public.vetit_verified_review_read(jsonb),public.vetit_verified_review_command(jsonb),public.vetit_verified_review_public(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vetit_verified_review_read(jsonb),public.vetit_verified_review_command(jsonb) to authenticated;
grant execute on function public.vetit_verified_review_public(jsonb) to anon,authenticated;
commit;
