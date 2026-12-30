-- TEST ONLY. Apply after provider activation and appointment lifecycle proposals
-- in a disposable database. Do not alter existing booking/offer history.
-- Unreconciled legacy providers cannot open new availability or bookings.
begin;
-- The eight lifecycle bodies match the frozen source and the read-only Test
-- metadata check; activation is pinned to the scoped-v2 proposal, not assumed
-- installed. Reject drift before making any change, including altered grants.
do $preflight$
declare expected record; actual pg_catalog.pg_proc%rowtype;
begin
 for expected in select * from (values
  ('vetit_appointments.assert_eligible(uuid,text)','62f7eb9dc74756a08b1edc0cc40a4bae4bb1b34a043dcfc07872c73794a2f324',false,false,false),
  ('vetit_appointments.offer_slot(uuid)','77d1a80d5828dd5eea779168b84e195d29e29917a783d06990fdbaf0c3581b07',false,false,false),
  ('vetit_appointments.command(jsonb)','665b752acdbcba9187ce9d23607123bba1b74bfcbdcf6b4767b82ab65065f3a4',true,false,false),
  ('vetit_appointments.expire_offers(uuid)','eb49b52f84355d655933dcf82b0f414cdfe1940954592608bba957613338c328',false,false,false),
  ('vetit_appointments.assert_manager(uuid)','c8fdfa5f678bbcf36569de15351f8c2cebea19aaf1a95641352de5f199b0f820',false,false,false),
  ('public.appointment_lifecycle_command(jsonb)','0fe89079d2b87931828c6b256677f8cdac05e14021fa7766d02ed42d9ebcfc27',true,false,true),
  ('public.book_my_appointment(uuid,text)','9827edc954efd974f102a3fbdc440658bc649512e2836e38ba6f40ca4965ac60',true,false,true),
  ('public.appointment_lifecycle_policy(uuid)','8d6a5cb2d18991cfd8bf5d5cd0f685b1c97f2f675c00e9de4fd721f909e558d8',true,true,true),
  ('vetit_provider_activation.is_live(uuid,uuid)','04edc64acf46b2651620f3f6c1810c3794f9be0c9b6e0749e2349eec38e574da',false,false,false)
 ) as v(signature,body_sha256,definer,anon_execute,auth_execute) loop
  select * into actual from pg_catalog.pg_proc where oid=pg_catalog.to_regprocedure(expected.signature);
  if not found
   or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.replace(actual.prosrc,E'\r\n',E'\n'),'UTF8')),'hex') is distinct from expected.body_sha256
   or actual.prosecdef is distinct from expected.definer
   or not coalesce(actual.proconfig && array['search_path=""','search_path='],false)
   or pg_catalog.has_function_privilege('anon',actual.oid,'EXECUTE') is distinct from expected.anon_execute
   or pg_catalog.has_function_privilege('authenticated',actual.oid,'EXECUTE') is distinct from expected.auth_execute
   or pg_catalog.has_function_privilege('service_role',actual.oid,'EXECUTE')
   or exists(select 1 from pg_catalog.aclexplode(coalesce(actual.proacl,pg_catalog.acldefault('f',actual.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE')
  then raise exception 'Provider availability prerequisite differs: %',expected.signature; end if;
 end loop;
end; $preflight$;

-- Single authoritative India launch gate. Only audited provider + exact approved
-- location, approved listing, active taxonomy, eligible market, unique current
-- INR price and structured appointment policy may expose new availability.
create function vetit_appointments.service_bookable(p_service uuid)
returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.listings l
  join public.service_offerings so on so.listing_id=l.id and so.appointment_required and so.duration_minutes between 5 and 1440
  join public.businesses b on b.id=l.business_id and b.country_code='IN' and b.is_active and b.archived_at is null and b.verification_status='verified'
  join public.categories c on c.id=l.category_id and c.kind in ('service','both') and c.moderation_status='active'
  join public.provider_locations loc on loc.id=so.provider_location_id and loc.business_id=b.id and loc.country_code='IN' and loc.timezone='Asia/Kolkata'
  join public.listing_markets lm on lm.listing_id=l.id and lm.market_code='IN' and lm.availability_status='available' and lm.compliance_status='approved'
  join public.markets m on m.country_code='IN' and m.currency_code='INR' and m.market_status='active'
  join vetit_appointments.policies p on p.service_listing_id=l.id and p.business_id=b.id
  where l.id=p_service and l.kind='service' and l.moderation_status='published' and l.archived_at is null
   and vetit_provider_activation.is_live(b.id,loc.id)
   and (select count(*) from public.listing_prices lp where lp.listing_id=l.id and lp.market_code='IN' and lp.currency_code='INR' and lp.product_variant_id is null and lp.status='active' and lp.valid_from<=now() and (lp.valid_to is null or lp.valid_to>now()))=1
   and exists(select 1 from public.listing_prices lp where lp.listing_id=l.id and lp.market_code='IN' and lp.currency_code='INR' and lp.product_variant_id is null and lp.status='active' and lp.valid_from<=now() and (lp.valid_to is null or lp.valid_to>now()) and lp.amount_minor>0)
 )
$$;
create function vetit_appointments.window_bookable(p_service uuid,p_start timestamptz,p_end timestamptz)
returns boolean language sql stable set search_path='' as $$
 select coalesce(p_start>now() and p_end>p_start
  and p_end-p_start=(select duration_minutes*interval '1 minute' from public.service_offerings where listing_id=p_service)
  and not exists(select 1 from public.service_availability_exceptions e where e.service_listing_id=p_service and e.is_unavailable and e.starts_at<p_end and e.ends_at>p_start),false)
$$;
-- Called only from command/worker owner role. Keep the established business
-- lock order; profile/location locks serialize with verified-provider changes.
create function vetit_appointments.lock_bookable(p_service uuid) returns uuid
language plpgsql set search_path='' as $$
declare b uuid;
begin
 select business_id into b from public.listings where id=p_service and kind='service';
 if b is null then raise exception 'Service unavailable.' using errcode='22023';end if;
 perform id from public.businesses where id=b for update;
 perform business_id from public.provider_profiles where business_id=b for share;
 perform id from public.listings where id=p_service and business_id=b for share;
 perform listing_id from public.service_offerings where listing_id=p_service for share;
 perform loc.id from public.provider_locations loc join public.service_offerings so on so.provider_location_id=loc.id where so.listing_id=p_service for share of loc;
 perform c.id from public.categories c join public.listings l on l.category_id=c.id where l.id=p_service for share of c;
 perform country_code from public.markets where country_code='IN' for share;
 perform listing_id from public.listing_markets where listing_id=p_service and market_code='IN' for share;
 perform id from public.listing_prices where listing_id=p_service and market_code='IN' for share;
 if not vetit_appointments.service_bookable(p_service) then raise exception 'Verified provider and published service required for availability.' using errcode='22023';end if;
 return b;
end;$$;

-- Existing book/reschedule/offer paths all call this check. It deliberately
-- leaves cancellation and existing booking history accessible when suspended.
create or replace function vetit_appointments.assert_eligible(p_slot_id uuid,p_market_code text)
returns void language plpgsql set search_path='' as $$
declare s public.appointment_slots%rowtype;
begin
 select * into s from public.appointment_slots where id=p_slot_id;
 if not found or p_market_code is distinct from 'IN' then raise exception 'Service or slot is unavailable.' using errcode='22023';end if;
 perform vetit_appointments.lock_bookable(s.service_listing_id);
 if not vetit_appointments.window_bookable(s.service_listing_id,s.starts_at,s.ends_at) then raise exception 'Service or slot is unavailable.' using errcode='22023';end if;
end;$$;

-- The India-only eligibility gate must not let an old non-IN waitlist entry
-- block the oldest eligible India entry. Keep the frozen offer body, ordering,
-- locking, price snapshot and notifications unchanged except market selection.
create or replace function vetit_appointments.offer_slot(p_slot_id uuid)
returns void language plpgsql set search_path = '' as $function$
declare s public.appointment_slots%rowtype; w vetit_appointments.waitlist%rowtype; p jsonb; offer_id uuid; expiry timestamptz; price bigint; currency char(3);
begin
  select * into s from public.appointment_slots where id = p_slot_id for update;
  if not found or s.status <> 'available' or s.starts_at <= now() then return; end if;
  select policy into p from vetit_appointments.policies where service_listing_id = s.service_listing_id;
  if p is null then return; end if;
  select candidate.* into w from vetit_appointments.waitlist candidate where candidate.service_listing_id = s.service_listing_id and candidate.status = 'waiting'
    and candidate.market_code = 'IN'
    and candidate.starts_at <= s.starts_at and candidate.ends_at >= s.ends_at
    and exists (select 1 from public.markets m join public.listing_markets lm on lm.market_code = m.country_code and lm.listing_id = s.service_listing_id
      where m.country_code = candidate.market_code and m.market_status = 'active' and lm.availability_status = 'available' and lm.compliance_status = 'approved'
        and exists (select 1 from public.listing_prices lp where lp.listing_id = s.service_listing_id and lp.market_code = m.country_code and lp.currency_code = m.currency_code
          and lp.product_variant_id is null and lp.status = 'active' and lp.valid_from <= now() and (lp.valid_to is null or lp.valid_to > now())))
    order by candidate.created_at, candidate.id limit 1 for update of candidate;
  if not found then return; end if;
  begin
    perform vetit_appointments.assert_eligible(s.id, w.market_code);
  exception when sqlstate '22023' then return;
  end;
  select lp.amount_minor, m.currency_code into price, currency from public.listing_prices lp
    join public.markets m on m.country_code = lp.market_code and m.market_status = 'active' and m.currency_code = lp.currency_code
    where lp.listing_id = s.service_listing_id and lp.market_code = w.market_code and lp.product_variant_id is null
      and lp.status = 'active' and lp.valid_from <= now() and (lp.valid_to is null or lp.valid_to > now())
    order by lp.valid_from desc,lp.created_at desc,lp.id limit 1;
  if price is null then return; end if;
  expiry := least(s.starts_at, now() + ((p->>'offerExpiryMinutes')::integer * interval '1 minute'));
  insert into vetit_appointments.offers(entry_id, slot_id, business_id, customer_profile_id, expires_at, policy_snapshot, price_minor, currency_code)
    values (w.id, s.id, w.business_id, w.customer_profile_id, expiry, p, price, currency) returning id into offer_id;
  update vetit_appointments.waitlist set status = 'offered' where id = w.id;
  update public.appointment_slots set status = 'held', hold_expires_at = expiry where id = s.id;
  perform vetit_appointments.notify(w.customer_profile_id, offer_id::text, 'slot_offered', jsonb_build_object('offerId', offer_id, 'slotId', s.id, 'expiresAt', expiry));
end;
$function$;
revoke all on function vetit_appointments.offer_slot(uuid) from public,anon,authenticated,service_role;

-- Public read returns only an eligibility boolean, not private audit rows or
-- slot details. RLS now also hides a slot after credential/profile suspension.
create function vetit_appointments.public_slot_visible(p_slot uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.appointment_slots s where s.id=p_slot and s.status='available'
  and vetit_appointments.service_bookable(s.service_listing_id)
  and vetit_appointments.window_bookable(s.service_listing_id,s.starts_at,s.ends_at))
$$;
alter policy appointment_slots_read_available on public.appointment_slots
 using (status='available' and starts_at>now() and vetit_appointments.public_slot_visible(id));

-- One strict window expansion for both the read-only targeted probe and the
-- atomic write. Readback can still inspect windows after eligibility changes.
create function vetit_appointments.batch_windows(p_command jsonb)
returns table(starts_at timestamptz,ends_at timestamptz)
language plpgsql stable set search_path='' as $$
declare local_day date; day_text text; first_day date; last_day date;
 start_local time; end_local time; start_at timestamptz; end_at timestamptz; t timestamptz;
 duration integer; step interval; dates date[]:='{}'; n integer:=0;
begin
 if p_command is null or jsonb_typeof(p_command) is distinct from 'object' or p_command->>'action' is distinct from 'scheduleBatch' then raise exception 'Invalid appointment batch.' using errcode='22023';end if;
 if exists(select 1 from jsonb_object_keys(p_command) k where k not in ('action','serviceListingId','localDates','startLocalTime','endLocalTime','resourceKey','expectedDurationMinutes'))
 or jsonb_typeof(p_command->'localDates') is distinct from 'array'
 or jsonb_typeof(p_command->'expectedDurationMinutes') is distinct from 'number'
 or coalesce(p_command->>'expectedDurationMinutes','') !~ '^[0-9]{1,4}$'
 or coalesce(p_command->>'startLocalTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
 or coalesce(p_command->>'endLocalTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
 or jsonb_typeof(p_command->'resourceKey') is distinct from 'string'
 or coalesce(p_command->>'resourceKey','') !~ '^[a-zA-Z0-9_-]{1,80}$' then
  raise exception 'Invalid appointment batch.' using errcode='22023';
 end if;
 if jsonb_array_length(p_command->'localDates') not between 1 and 14 then raise exception 'Select one to fourteen local dates.' using errcode='22023';end if;
 duration:=(p_command->>'expectedDurationMinutes')::integer;
 if duration not between 5 and 1440 then raise exception 'Invalid duration.' using errcode='22023';end if;
 start_local:=(p_command->>'startLocalTime')::time;end_local:=(p_command->>'endLocalTime')::time;step:=duration*interval '1 minute';
 if end_local<=start_local or mod(extract(epoch from (end_local-start_local))::bigint,duration*60)<>0 then raise exception 'Local time window must fit whole service durations.' using errcode='22023';end if;
 for day_text in select value from jsonb_array_elements_text(p_command->'localDates') loop
  if day_text is null or day_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid local schedule date.' using errcode='22023';end if;
  begin local_day:=day_text::date; exception when datetime_field_overflow or invalid_datetime_format then raise exception 'Invalid local schedule date.' using errcode='22023';end;
  if to_char(local_day,'YYYY-MM-DD')<>day_text or local_day=any(dates) then raise exception 'Invalid or duplicate local schedule date.' using errcode='22023';end if;
  dates:=array_append(dates,local_day);
 end loop;
 select min(d),max(d) into first_day,last_day from unnest(dates) d;
 if last_day-first_day>13 then raise exception 'Batch must fit a fourteen-day window.' using errcode='22023';end if;
 for local_day in select d from unnest(dates) d order by d loop
  start_at:=(local_day+start_local) at time zone 'Asia/Kolkata';end_at:=(local_day+end_local) at time zone 'Asia/Kolkata';
  for t in select generate_series(start_at,end_at-step,step) loop
   n:=n+1;if n>100 then raise exception 'Maximum one hundred slots per batch.' using errcode='22023';end if;
   starts_at:=t;ends_at:=t+step;return next;
  end loop;
 end loop;
 if n=0 then raise exception 'No complete slots.' using errcode='22023';end if;
end;$$;
create function vetit_appointments.batch_conflict(p_service uuid,p_business uuid,p_resource text,p_start timestamptz,p_end timestamptz)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.appointment_slots x join public.listings l on l.id=x.service_listing_id
 where l.business_id=p_business and x.lifecycle_resource_key=p_resource
 and (x.status<>'cancelled' and x.starts_at<p_end and x.ends_at>p_start or x.service_listing_id=p_service and x.starts_at=p_start))
$$;
-- All checks and inserts occur under the provider business lock. No mutation
-- before the complete batch is validated.
create function vetit_appointments.schedule_batch(p_command jsonb,p_service uuid,p_business uuid)
returns jsonb language plpgsql set search_path='' as $$
declare w record; duration integer; resource text; slot uuid; receipt jsonb:='[]'::jsonb; n integer:=0;
begin
 select duration_minutes into duration from public.service_offerings where listing_id=p_service;
 if duration is null or duration is distinct from (p_command->>'expectedDurationMinutes')::integer then raise exception 'Service duration changed; refresh.' using errcode='40001';end if;
 resource:=p_command->>'resourceKey';
 for w in select * from vetit_appointments.batch_windows(p_command) loop
  if w.starts_at<=now() or w.ends_at>now()+interval '30 days' then raise exception 'Schedule dates must be within the next thirty days.' using errcode='22023';end if;
  if not vetit_appointments.window_bookable(p_service,w.starts_at,w.ends_at) then raise exception 'Batch overlaps an unavailable period.' using errcode='22023';end if;
  if vetit_appointments.batch_conflict(p_service,p_business,resource,w.starts_at,w.ends_at) then raise exception 'Resource is already scheduled; refresh before publishing batch.' using errcode='40001';end if;
 end loop;
 perform vetit_appointments.expire_offers(p_business);
 for w in select * from vetit_appointments.batch_windows(p_command) loop
  insert into public.appointment_slots(service_listing_id,starts_at,ends_at,lifecycle_resource_key) values(p_service,w.starts_at,w.ends_at,resource) returning id into slot;
  perform vetit_appointments.offer_slot(slot);
  receipt:=receipt||jsonb_build_array(jsonb_build_object('slotId',slot,'startsAt',w.starts_at,'endsAt',w.ends_at,'status',(select status from public.appointment_slots where id=slot)));
  n:=n+1;
 end loop;
 return jsonb_build_object('status','scheduled','serviceListingId',p_service,'resourceKey',resource,'timezone','Asia/Kolkata','count',n,'slots',receipt);
end;$$;

-- The legacy implementation still owns booking ledgers, blocking, cancellation,
-- and FIFO. Every new allocation path enters the same authoritative gate.
create function vetit_appointments.guarded_command(p_command jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare action text:=p_command->>'action'; s uuid; b uuid; target_slot uuid; slot public.appointment_slots%rowtype; start_at timestamptz; end_at timestamptz;
begin
 if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid()) then raise exception 'Authentication required.' using errcode='42501';end if;
 if p_command is null or jsonb_typeof(p_command)<>'object' or action is null then raise exception 'Command required.' using errcode='22023';end if;
 if action in ('scheduleSlot','scheduleBatch','reopenSlot','joinWaitlist') then
  if action='reopenSlot' then
   target_slot:=(p_command->>'slotId')::uuid;
   select * into slot from public.appointment_slots where id=target_slot;
   s:=slot.service_listing_id;
  else s:=(p_command->>'serviceListingId')::uuid;end if;
  select business_id into b from public.listings where id=s and kind='service';
  if b is null then raise exception 'Service unavailable.' using errcode='22023';end if;
  perform id from public.businesses where id=b for update;
  if action<>'joinWaitlist' then perform vetit_appointments.assert_manager(b);end if;
  if vetit_appointments.lock_bookable(s)<>b then raise exception 'Provider identity changed; refresh.' using errcode='40001';end if;
  if action='scheduleBatch' then return vetit_appointments.schedule_batch(p_command,s,b);end if;
  if action='scheduleSlot' then
   if coalesce(p_command->>'startsAt','') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' or coalesce(p_command->>'endsAt','') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'Timezone is required.' using errcode='22023';end if;
   start_at:=(p_command->>'startsAt')::timestamptz;end_at:=(p_command->>'endsAt')::timestamptz;
  elsif action='reopenSlot' then
   select * into slot from public.appointment_slots where id=target_slot and service_listing_id=s for update;
   if not found then raise exception 'Slot changed; refresh.' using errcode='40001';end if;
   start_at:=slot.starts_at;end_at:=slot.ends_at;
  else
   if coalesce(p_command->>'marketCode','IN')<>'IN' then raise exception 'India market required.' using errcode='22023';end if;
  end if;
  if action in ('scheduleSlot','reopenSlot') and (not vetit_appointments.window_bookable(s,start_at,end_at) or end_at>now()+interval '30 days') then raise exception 'Slot must match service duration, availability and thirty-day horizon.' using errcode='22023';end if;
 end if;
 return vetit_appointments.command(p_command);
end;$$;
create or replace function public.appointment_lifecycle_command(p_command jsonb)
returns jsonb language sql security invoker set search_path='' as $$select vetit_appointments.guarded_command(p_command)$$;
create or replace function public.book_my_appointment(p_appointment_slot_id uuid,p_market_code text default 'IN')
returns uuid language sql security invoker set search_path='' as $$select (vetit_appointments.guarded_command(jsonb_build_object('action','book','slotId',p_appointment_slot_id,'marketCode',p_market_code))->>'bookingId')::uuid$$;

-- Public quote must observe the very same provider eligibility as slot RLS and
-- allocations. Retain previous policy and exact price computation.
alter function public.appointment_lifecycle_policy(uuid) set schema vetit_appointments;
alter function vetit_appointments.appointment_lifecycle_policy(uuid) rename to previous_public_policy;
create function vetit_appointments.read_eligible_policy(p_service uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not vetit_appointments.service_bookable(p_service) then raise exception 'Service policy is unavailable.' using errcode='P0002';end if;
 return vetit_appointments.previous_public_policy(p_service);
end;$$;
create function public.appointment_lifecycle_policy(p_service_listing_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select vetit_appointments.read_eligible_policy(p_service_listing_id)$$;

-- Only the bounded boolean/read quote and verified command are callable.
revoke all on function vetit_appointments.service_bookable(uuid),vetit_appointments.window_bookable(uuid,timestamptz,timestamptz),vetit_appointments.lock_bookable(uuid),vetit_appointments.assert_eligible(uuid,text),vetit_appointments.public_slot_visible(uuid),vetit_appointments.schedule_batch(jsonb,uuid,uuid),vetit_appointments.guarded_command(jsonb),vetit_appointments.command(jsonb),vetit_appointments.previous_public_policy(uuid),vetit_appointments.read_eligible_policy(uuid) from public,anon,authenticated,service_role;
grant usage on schema vetit_appointments to anon,authenticated;
grant execute on function vetit_appointments.public_slot_visible(uuid),vetit_appointments.read_eligible_policy(uuid) to anon,authenticated;
grant execute on function vetit_appointments.guarded_command(jsonb) to authenticated;
revoke all on function public.appointment_lifecycle_command(jsonb),public.book_my_appointment(uuid,text),public.appointment_lifecycle_policy(uuid) from public,anon,authenticated,service_role;
grant execute on function public.appointment_lifecycle_command(jsonb),public.book_my_appointment(uuid,text) to authenticated;
grant execute on function public.appointment_lifecycle_policy(uuid) to anon,authenticated;

-- Private, bounded schedule projection for the cross-platform planner. Unlike
-- booking history, the truncation flag covers every service and slot in scope.
-- Re-read by exact business and auth actor before and after a batch write.
create function vetit_appointments.provider_availability(p_business_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if actor is null or not exists(select 1 from auth.users where id=actor) or p_business_id is null then
  raise exception 'Authentication required.' using errcode='42501';
 end if;
 if not exists(select 1 from public.business_memberships m where m.business_id=p_business_id and m.profile_id=actor and m.member_role in ('owner','admin') and m.membership_status='active') then
  raise exception 'Provider management is not permitted.' using errcode='42501';
 end if;
 with services as (
  select l.id,l.title,so.duration_minutes,vetit_appointments.service_bookable(l.id) can_schedule
  from public.listings l join public.service_offerings so on so.listing_id=l.id
  where l.business_id=p_business_id and l.kind='service' and l.archived_at is null
  order by l.title,l.id limit 201
 ), slots as (
  select s.id,s.service_listing_id,s.starts_at,s.ends_at,s.status,s.lifecycle_resource_key
  from public.appointment_slots s join public.listings l on l.id=s.service_listing_id
  where l.business_id=p_business_id and s.ends_at>now() and s.starts_at<=now()+interval '30 days'
  order by s.starts_at,s.id limit 201
 )
 select jsonb_build_object('apiVersion',1,'actorId',actor,'businessId',p_business_id,
  'services',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'durationMinutes',x.duration_minutes,'canSchedule',x.can_schedule) order by x.title,x.id) from (select * from services limit 200) x),'[]'),
  'slots',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'serviceId',x.service_listing_id,'startsAt',x.starts_at,'endsAt',x.ends_at,'status',x.status,'resourceKey',x.lifecycle_resource_key) order by x.starts_at,x.id) from (select * from slots limit 200) x),'[]'),
  'servicesTruncated',(select count(*)>200 from services),'slotsTruncated',(select count(*)>200 from slots),
  'truncated',(select count(*)>200 from services) or (select count(*)>200 from slots)
 ) into result;
 return result;
end;$$;
create function public.appointment_provider_availability(p_business_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select vetit_appointments.provider_availability(p_business_id)
$$;
revoke all on function vetit_appointments.provider_availability(uuid),public.appointment_provider_availability(uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_appointments.provider_availability(uuid),public.appointment_provider_availability(uuid) to authenticated;

-- No credentials/customer records and no write side effects. Caller must be a
-- current manager of this business on every read, including reconciliation.
create function vetit_appointments.require_availability_manager(p_business_id uuid)
returns uuid language plpgsql stable set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not exists(select 1 from auth.users where id=actor) or p_business_id is null then raise exception 'Authentication required.' using errcode='42501';end if;
 if not exists(select 1 from public.business_memberships m where m.business_id=p_business_id and m.profile_id=actor and m.member_role in ('owner','admin') and m.membership_status='active') then raise exception 'Provider management is not permitted.' using errcode='42501';end if;
 return actor;
end;$$;
create function vetit_appointments.provider_batch_probe(p_business_id uuid,p_command jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid; service uuid; resource text; service_row record; result jsonb;
begin
 actor:=vetit_appointments.require_availability_manager(p_business_id);
 service:=(p_command->>'serviceListingId')::uuid;resource:=p_command->>'resourceKey';
 select l.id,l.title,so.duration_minutes,vetit_appointments.service_bookable(l.id) can_schedule into service_row
 from public.listings l join public.service_offerings so on so.listing_id=l.id where l.id=service and l.business_id=p_business_id and l.kind='service';
 if not found then raise exception 'Provider service not found.' using errcode='42501';end if;
 -- Exact keyed windows, not a capped scan of a busy provider's calendar.
 with windows as materialized(select * from vetit_appointments.batch_windows(p_command)),
 exact_matches as (
  select x.id,x.service_listing_id,x.starts_at,x.ends_at,x.status,x.lifecycle_resource_key
  from windows w join public.appointment_slots x on x.service_listing_id=service and x.lifecycle_resource_key=resource and x.starts_at=w.starts_at and x.ends_at=w.ends_at
 )
 select jsonb_build_object('apiVersion',1,'actorId',actor,'businessId',p_business_id,
  'service',jsonb_build_object('id',service_row.id,'title',service_row.title,'durationMinutes',service_row.duration_minutes,'canSchedule',service_row.can_schedule),
  'conflict',exists(select 1 from windows w where vetit_appointments.batch_conflict(service,p_business_id,resource,w.starts_at,w.ends_at)),
  'windowAllowed',not exists(select 1 from windows w where w.ends_at>now()+interval '30 days' or not vetit_appointments.window_bookable(service,w.starts_at,w.ends_at)),
  'matches',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'serviceId',x.service_listing_id,'startsAt',x.starts_at,'endsAt',x.ends_at,'status',x.status,'resourceKey',x.lifecycle_resource_key) order by x.starts_at,x.id) from exact_matches x),'[]')
 ) into result;
 return result;
end;$$;
create function public.appointment_provider_batch_probe(p_business_id uuid,p_command jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$select vetit_appointments.provider_batch_probe(p_business_id,p_command)$$;

-- A date-scoped keyset page avoids offsets and a global 200-slot cap.
-- Exact slot reads use the same scope for action confirmation/reconciliation.
create index appointment_slots_service_day_id_idx on public.appointment_slots(service_listing_id,starts_at,id);
create function vetit_appointments.provider_calendar(p_business_id uuid,p_local_date date,p_after_start timestamptz,p_after_id uuid,p_slot_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid; day_start timestamptz; day_end timestamptz; local_today date:=(now() at time zone 'Asia/Kolkata')::date; result jsonb;
begin
 actor:=vetit_appointments.require_availability_manager(p_business_id);
 if p_local_date is null or p_local_date<local_today-1 or p_local_date>local_today+30 or (p_after_start is null)<>(p_after_id is null)
 or (p_slot_id is not null and p_after_id is not null) then raise exception 'Invalid calendar window or cursor.' using errcode='22023';end if;
 day_start:=p_local_date::timestamp at time zone 'Asia/Kolkata';day_end:=(p_local_date+1)::timestamp at time zone 'Asia/Kolkata';
 if p_after_start is not null and (p_after_start<day_start or p_after_start>=day_end) then raise exception 'Cursor is outside the requested day.' using errcode='22023';end if;
 with page as materialized(
  select s.id,s.service_listing_id,l.title,s.starts_at,s.ends_at,s.status,s.lifecycle_resource_key,vetit_appointments.service_bookable(l.id) can_schedule
  from public.appointment_slots s join public.listings l on l.id=s.service_listing_id
  where l.business_id=p_business_id and s.starts_at>=day_start and s.starts_at<day_end
  and (p_slot_id is null or s.id=p_slot_id)
  and (p_after_id is null or (s.starts_at,s.id)>(p_after_start,p_after_id))
  order by s.starts_at,s.id limit 51
 ), rows as (select * from page order by starts_at,id limit 50)
 select jsonb_build_object('apiVersion',1,'actorId',actor,'businessId',p_business_id,'localDate',p_local_date,
  'slots',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'serviceId',x.service_listing_id,'title',x.title,'startsAt',x.starts_at,'endsAt',x.ends_at,'status',x.status,'resourceKey',x.lifecycle_resource_key,'canReopen',x.can_schedule) order by x.starts_at,x.id) from rows x),'[]'),
  'hasMore',(select count(*)>50 from page),
  'nextCursor',case when (select count(*)>50 from page) then (select jsonb_build_object('afterStart',x.starts_at,'afterId',x.id) from rows x order by x.starts_at desc,x.id desc limit 1) else null end
 ) into result;
 if p_slot_id is not null and jsonb_array_length(result->'slots')<>1 then raise exception 'Provider slot not found.' using errcode='42501';end if;
 return result;
end;$$;
create function public.appointment_provider_calendar(p_business_id uuid,p_local_date date,p_after_start timestamptz default null,p_after_id uuid default null,p_slot_id uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$select vetit_appointments.provider_calendar(p_business_id,p_local_date,p_after_start,p_after_id,p_slot_id)$$;
revoke all on function vetit_appointments.batch_windows(jsonb),vetit_appointments.batch_conflict(uuid,uuid,text,timestamptz,timestamptz),vetit_appointments.require_availability_manager(uuid),vetit_appointments.provider_batch_probe(uuid,jsonb),vetit_appointments.provider_calendar(uuid,date,timestamptz,uuid,uuid),public.appointment_provider_batch_probe(uuid,jsonb),public.appointment_provider_calendar(uuid,date,timestamptz,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function vetit_appointments.provider_batch_probe(uuid,jsonb),vetit_appointments.provider_calendar(uuid,date,timestamptz,uuid,uuid),public.appointment_provider_batch_probe(uuid,jsonb),public.appointment_provider_calendar(uuid,date,timestamptz,uuid,uuid) to authenticated;
commit;
