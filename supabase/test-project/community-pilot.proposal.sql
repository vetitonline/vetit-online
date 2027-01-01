-- India-first, text-only, moderated community pilot. Disposable loopback
-- composition; not a hosted migration or permission to publish user content.
begin;
do $guard$ begin
 if current_database() !~ '^vetit_disposable_marketplace_[a-z0-9_]+$' or inet_server_addr() is null or host(inet_server_addr()) not in ('127.0.0.1','::1')
 then raise exception 'Disposable loopback marketplace database required';end if;
end $guard$;
create schema vetit_community;
revoke all on schema vetit_community from public,anon,authenticated,service_role;
create role vetit_community_runtime nologin noinherit nobypassrls;
grant usage on schema vetit_community,public,auth to vetit_community_runtime;
grant execute on function auth.uid(),auth.jwt() to vetit_community_runtime;
grant select(id,email_confirmed_at) on auth.users to vetit_community_runtime;
create function vetit_community.verified() returns boolean language sql stable security invoker set search_path='' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true'
 and exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null)
$$;
create function vetit_community.reviewer() returns boolean language sql stable security invoker set search_path='' as $$
 select vetit_community.verified() and coalesce(auth.jwt()->'app_metadata'->>'vetit_admin'='true',false)
$$;
-- Basic contact/link screening is not a medical, welfare or moderation
-- classifier. Every new post AND reply must receive a separate staff review.
create function vetit_community.safe_text(v text,minimum integer,maximum integer) returns boolean language sql immutable set search_path='' as $$
 select coalesce(char_length(v) between minimum and maximum and v=btrim(v) and v !~ '[[:cntrl:]]'
 and v !~* '(https?:|www[.]|@|[<>]|[0-9][0-9 +().-]{6,}[0-9])',false)
$$;
create table vetit_community.entries(
 id uuid primary key default gen_random_uuid(),
 author_id uuid not null references auth.users(id),
 client_request_id uuid not null,
 parent_id uuid references vetit_community.entries(id),
 species text not null check(species in ('dogs','cats','fish','livestock','other_pets')),
 topic text not null check(topic in ('experiences','products','veterinary_services','care','local_community')),
 title text,
 body text not null check(vetit_community.safe_text(body,10,1000)),
 relationship text not null check(relationship in ('member','seller_provider')),
 guideline_version text not null default 'community-pilot-1' check(guideline_version='community-pilot-1'),
 status text not null default 'pending' check(status in ('pending','published','rejected','hidden','withdrawn')),
 revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default clock_timestamp(),
 published_at timestamptz,
 unique(author_id,client_request_id),
 check((parent_id is null and vetit_community.safe_text(title,5,100)) or (parent_id is not null and title is null)),
 check(status<>'published' or published_at is not null)
);
create table vetit_community.reports(
 entry_id uuid not null references vetit_community.entries(id),
 reporter_id uuid not null references auth.users(id),
 reason text not null check(reason in ('privacy','medical_claim','harassment','spam','animal_welfare','other')),
 created_at timestamptz not null default clock_timestamp(),
 reviewed_at timestamptz,
 primary key(entry_id,reporter_id)
);
-- Private directed block list: no public member identifier or block notification.
create table vetit_community.member_blocks(
 id uuid primary key default gen_random_uuid(),
 blocker_id uuid not null references auth.users(id),
 blocked_id uuid not null references auth.users(id),
 source_entry_id uuid not null references vetit_community.entries(id),
 created_at timestamptz not null default clock_timestamp(),
 unique(blocker_id,blocked_id),check(blocker_id<>blocked_id)
);
create index community_blocks_incoming on vetit_community.member_blocks(blocked_id,blocker_id);
create index community_blocks_owner_page on vetit_community.member_blocks(blocker_id,created_at desc,id desc);
alter table vetit_community.member_blocks enable row level security;
revoke all on vetit_community.member_blocks from public,anon,authenticated,service_role;
grant select,delete on vetit_community.member_blocks to vetit_community_runtime;
grant insert(blocker_id,blocked_id,source_entry_id) on vetit_community.member_blocks to vetit_community_runtime;
create policy block_read on vetit_community.member_blocks for select to vetit_community_runtime
 using(vetit_community.verified() and (blocker_id=auth.uid() or blocked_id=auth.uid()));
create policy block_insert on vetit_community.member_blocks for insert to vetit_community_runtime
 with check(vetit_community.verified() and blocker_id=auth.uid() and blocked_id<>auth.uid());
create policy block_delete on vetit_community.member_blocks for delete to vetit_community_runtime
 using(vetit_community.verified() and blocker_id=auth.uid());
create function vetit_community.blocked_with(other uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from vetit_community.member_blocks b where
 (b.blocker_id=auth.uid() and b.blocked_id=other) or (b.blocked_id=auth.uid() and b.blocker_id=other))
$$;
-- Serialize new replies and blocks between the same two members.
create function vetit_community.lock_member_pair(other uuid) returns void language sql volatile security invoker set search_path='' as $$
 select pg_advisory_xact_lock(hashtextextended('vetit-community-pair:'||least(auth.uid(),other)::text||':'||greatest(auth.uid(),other)::text,0))
$$;
create table vetit_community.decisions(
 entry_id uuid not null references vetit_community.entries(id),
 revision integer not null check(revision>1),
 reviewer_id uuid not null references auth.users(id),
 action text not null check(action in ('approve','reject','hide','dismiss_reports')),
 reason text not null check(reason in ('suitable','privacy','medical_claim','harassment','spam','animal_welfare','other','report_reviewed')),
 created_at timestamptz not null default clock_timestamp(),
 primary key(entry_id,revision)
);
create index community_feed on vetit_community.entries(published_at desc,id desc) where status='published' and parent_id is null;
create index community_feed_taxonomy on vetit_community.entries(species,topic,published_at desc,id desc) where status='published' and parent_id is null;
create index community_thread on vetit_community.entries(parent_id,published_at desc,id desc) where status='published';
create index community_mine on vetit_community.entries(author_id,created_at desc,id desc);
create index community_pending on vetit_community.entries(created_at desc,id desc) where status='pending';
create index community_open_reports on vetit_community.reports(entry_id,created_at desc) where reviewed_at is null;
create index community_report_rate on vetit_community.reports(reporter_id,created_at desc);
alter table vetit_community.entries enable row level security;
alter table vetit_community.reports enable row level security;
alter table vetit_community.decisions enable row level security;
revoke all on vetit_community.entries,vetit_community.reports,vetit_community.decisions from public,anon,authenticated,service_role;
grant select on vetit_community.entries,vetit_community.reports to vetit_community_runtime;
grant insert(author_id,client_request_id,parent_id,species,topic,title,body,relationship) on vetit_community.entries to vetit_community_runtime;
grant update(status,revision,published_at) on vetit_community.entries to vetit_community_runtime;
grant insert(entry_id,reporter_id,reason),update(reviewed_at) on vetit_community.reports to vetit_community_runtime;
grant insert(entry_id,revision,reviewer_id,action,reason) on vetit_community.decisions to vetit_community_runtime;
create policy community_entry_read on vetit_community.entries for select to vetit_community_runtime
 using(vetit_community.verified() and (status='published' or author_id=auth.uid() or vetit_community.reviewer()));
create policy community_entry_insert on vetit_community.entries for insert to vetit_community_runtime
 with check(vetit_community.verified() and author_id=auth.uid() and status='pending' and revision=1 and published_at is null);
create policy community_entry_update on vetit_community.entries for update to vetit_community_runtime
 using(vetit_community.verified() and (author_id=auth.uid() or vetit_community.reviewer()))
 with check(vetit_community.verified() and ((author_id=auth.uid() and status='withdrawn') or vetit_community.reviewer()));
create policy community_report_read on vetit_community.reports for select to vetit_community_runtime
 using(vetit_community.verified() and (reporter_id=auth.uid() or vetit_community.reviewer()));
create policy community_report_insert on vetit_community.reports for insert to vetit_community_runtime
 with check(vetit_community.verified() and reporter_id=auth.uid() and reviewed_at is null);
create policy community_report_update on vetit_community.reports for update to vetit_community_runtime
 using(vetit_community.reviewer()) with check(vetit_community.reviewer() and reviewed_at is not null);
create policy community_decision_insert on vetit_community.decisions for insert to vetit_community_runtime
 with check(vetit_community.reviewer() and reviewer_id=auth.uid());

create function vetit_community.entry_json(e vetit_community.entries,sort_at timestamptz,report_count bigint default null,report_reasons jsonb default null) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',e.id,'parentId',e.parent_id,'species',e.species,'topic',e.topic,'title',e.title,'body',e.body,
 'relationship',e.relationship,'status',e.status,'revision',e.revision,'createdAt',e.created_at,'sortAt',sort_at,'own',e.author_id=auth.uid())
 ||case when report_count is null then '{}'::jsonb else jsonb_build_object('openReports',report_count,'reportReasons',coalesce(report_reasons,'[]'::jsonb)) end
$$;
revoke all on all functions in schema vetit_community from public,anon,authenticated,service_role;
grant execute on all functions in schema vetit_community to vetit_community_runtime;

-- Feed and thread only show approved content; a hidden/withdrawn root
-- suppresses all its replies. Own pending items are private. Admin sees
-- pending/flagged entries without any author/contact identifiers.
create function public.vetit_community_read(p_query jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set row_security=on as $$
declare actor uuid:=auth.uid(); v text:=coalesce(p_query->>'view','feed'); sp text:=coalesce(p_query->>'species','all'); tp text:=coalesce(p_query->>'topic','all');
 root_id uuid; before_at timestamptz;before_id uuid;root vetit_community.entries%rowtype; root_json jsonb:=null; rows jsonb; more boolean;
begin
 if not vetit_community.verified() then return jsonb_build_object('state','verification_required');end if;
 if v not in ('feed','thread','mine','admin','blocked') or sp not in ('all','dogs','cats','fish','livestock','other_pets') or tp not in ('all','experiences','products','veterinary_services','care','local_community')
 then return jsonb_build_object('state','invalid_request');end if;
 if v='admin' and not vetit_community.reviewer() then return jsonb_build_object('state','restricted');end if;
 begin
  root_id:=(p_query->>'thread')::uuid;before_at:=(p_query->>'beforeAt')::timestamptz;before_id:=(p_query->>'beforeId')::uuid;
 exception when others then return jsonb_build_object('state','invalid_request');end;
 if (before_at is null)<>(before_id is null) or (v='thread')<>(root_id is not null) or (v<>'feed' and (sp<>'all' or tp<>'all'))
 then return jsonb_build_object('state','invalid_request');end if;
 if v='blocked' then
  with page as (
   select b.id,b.created_at,e.title,
    row_number() over(order by b.created_at desc,b.id desc) n
   from vetit_community.member_blocks b
   left join vetit_community.entries e on e.id=b.source_entry_id and e.status='published' and e.parent_id is null
   where b.blocker_id=actor and (before_at is null or (b.created_at,b.id)<(before_at,before_id))
   order by b.created_at desc,b.id desc limit 21
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'createdAt',created_at,'title',title) order by created_at desc,id desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into rows,more from page;
  return jsonb_build_object('state','available','actorId',actor,'view',v,'root',null,'rows','[]'::jsonb,'blocks',rows,'more',more);
 end if;
 if v='thread' then
  select * into root from vetit_community.entries e where e.id=root_id and e.parent_id is null and e.status='published'
   and not vetit_community.blocked_with(e.author_id)
   and not exists(select 1 from vetit_community.reports r where r.entry_id=e.id and r.reporter_id=actor);
  if not found then return jsonb_build_object('state','not_found');end if;
  root_json:=vetit_community.entry_json(root,root.published_at);
 end if;
 with candidates as(
  select e, e.id,
   case when v in ('feed','thread') then e.published_at when v='admin' then greatest(e.created_at,coalesce(r.latest,e.created_at)) else e.created_at end sort_at,
   case when v='admin' then r.total end report_count,case when v='admin' then r.reasons end report_reasons
  from vetit_community.entries e
  left join lateral (select count(*) total,max(created_at) latest,jsonb_agg(distinct reason) reasons from vetit_community.reports where entry_id=e.id and reviewed_at is null) r on v='admin'
  where
   (v='feed' and e.parent_id is null and e.status='published' and (sp='all' or e.species=sp) and (tp='all' or e.topic=tp)
    and not vetit_community.blocked_with(e.author_id)
    and not exists(select 1 from vetit_community.reports q where q.entry_id=e.id and q.reporter_id=actor))
   or (v='thread' and e.parent_id=root_id and e.status='published' and not vetit_community.blocked_with(e.author_id) and not exists(select 1 from vetit_community.reports q where q.entry_id=e.id and q.reporter_id=actor))
   or (v='mine' and e.author_id=actor)
   or (v='admin' and (e.status='pending' or (e.status='published' and r.total>0)))
 ), page as(select *,row_number() over(order by sort_at desc,id desc) n from candidates where before_at is null or (sort_at,id)<(before_at,before_id) order by sort_at desc,id desc limit 21)
 select coalesce(jsonb_agg(vetit_community.entry_json(e,sort_at,report_count,report_reasons) order by sort_at desc,id desc) filter(where n<=20),'[]'::jsonb),count(*)>20 into rows,more from page;
 return jsonb_build_object('state','available','actorId',actor,'view',v,'root',root_json,'rows',rows,'more',more);
end $$;

create function public.vetit_community_command(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' set row_security=on as $$
declare actor uuid:=auth.uid(); a text:=p_command->>'action'; e vetit_community.entries%rowtype; root vetit_community.entries%rowtype;
 v_block_id uuid; block_row vetit_community.member_blocks%rowtype;
 v_entry_id uuid; v_parent_id uuid; req uuid; expected integer; report_expected bigint; reports_open bigint;
 sp text:=p_command->>'species';tp text:=p_command->>'topic';ttl text:=p_command->>'title';msg text:=p_command->>'body';rel text:=p_command->>'relationship';
 decision text:=p_command->>'decision';why text:=p_command->>'reason';next_status text;
begin
 if not vetit_community.verified() then return jsonb_build_object('state','verification_required');end if;
 begin
  v_entry_id:=(p_command->>'entryId')::uuid;v_parent_id:=(p_command->>'parentId')::uuid;req:=(p_command->>'clientRequestId')::uuid;
  v_block_id:=(p_command->>'blockId')::uuid;
  expected:=(p_command->>'expectedRevision')::integer;report_expected:=(p_command->>'expectedReports')::bigint;
 exception when others then return jsonb_build_object('state','invalid_request');end;
 if a='submit' then
  if req is null or p_command->'guidelinesAccepted' is distinct from 'true'::jsonb or sp is null or sp not in ('dogs','cats','fish','livestock','other_pets')
   or tp is null or tp not in ('experiences','products','veterinary_services','care','local_community') or rel is null or rel not in ('member','seller_provider')
   or not vetit_community.safe_text(msg,10,1000) or (v_parent_id is null and not vetit_community.safe_text(ttl,5,100)) or (v_parent_id is not null and ttl is not null)
  then return jsonb_build_object('state','invalid_request');end if;
  perform pg_advisory_xact_lock(hashtextextended('vetit-community-member:'||actor::text,0));
  select * into e from vetit_community.entries where author_id=actor and client_request_id=req;
  if found then
   if e.parent_id is distinct from v_parent_id or e.species<>sp or e.topic<>tp or e.title is distinct from ttl or e.body<>msg or e.relationship<>rel
   then return jsonb_build_object('state','conflict');end if;
   return jsonb_build_object('state','already_submitted','actorId',actor,'entryId',e.id,'clientRequestId',req,'revision',e.revision,'status',e.status);
  end if;
  if (select count(*) from vetit_community.entries where author_id=actor and created_at>clock_timestamp()-interval '24 hours')>=5
    or (select count(*) from vetit_community.entries where author_id=actor and status='pending')>=10
  then return jsonb_build_object('state','quota');end if;
  if v_parent_id is not null then
   perform pg_advisory_xact_lock(hashtextextended('vetit-community-entry:'||v_parent_id::text,0));
   select * into root from vetit_community.entries where id=v_parent_id and parent_id is null and status='published';
   if not found or root.species<>sp or root.topic<>tp or exists(select 1 from vetit_community.reports where entry_id=root.id and reporter_id=actor)
   then return jsonb_build_object('state','not_found');end if;
   perform vetit_community.lock_member_pair(root.author_id);
   if vetit_community.blocked_with(root.author_id) then return jsonb_build_object('state','not_found');end if;
  end if;
  insert into vetit_community.entries(author_id,client_request_id,parent_id,species,topic,title,body,relationship) values(actor,req,v_parent_id,sp,tp,ttl,msg,rel) returning * into e;
  return jsonb_build_object('state','submitted','actorId',actor,'entryId',e.id,'clientRequestId',req,'revision',e.revision,'status',e.status);
 end if;
 if a='unblock' then
  if v_block_id is null or (p_command - array['action','blockId'])<>'{}'::jsonb then return jsonb_build_object('state','invalid_request');end if;
  perform pg_advisory_xact_lock(hashtextextended('vetit-community-member:'||actor::text,0));
  select * into block_row from vetit_community.member_blocks where id=v_block_id and blocker_id=actor;
  if not found then return jsonb_build_object('state','not_found');end if;
  perform vetit_community.lock_member_pair(block_row.blocked_id);
  delete from vetit_community.member_blocks where id=v_block_id and blocker_id=actor;
  return jsonb_build_object('state','unblocked','actorId',actor,'blockId',v_block_id);
 end if;
 if v_entry_id is null or a is null or a not in ('report','withdraw','moderate','block') then return jsonb_build_object('state','invalid_request');end if;
 if a in ('report','block') then perform pg_advisory_xact_lock(hashtextextended('vetit-community-member:'||actor::text,0));end if;
 perform pg_advisory_xact_lock(hashtextextended('vetit-community-entry:'||v_entry_id::text,0));
 select * into e from vetit_community.entries where id=v_entry_id;
 if not found then return jsonb_build_object('state','not_found');end if;
 if a='block' then
  if (p_command - array['action','entryId'])<>'{}'::jsonb or e.author_id=actor then return jsonb_build_object('state','invalid_request');end if;
  perform vetit_community.lock_member_pair(e.author_id);
  select * into block_row from vetit_community.member_blocks where blocker_id=actor and blocked_id=e.author_id;
  if found and block_row.source_entry_id=e.id then
   return jsonb_build_object('state','already_blocked','actorId',actor,'entryId',e.id,'blockId',block_row.id);
  end if;
  if e.status<>'published' or vetit_community.blocked_with(e.author_id)
   or exists(select 1 from vetit_community.reports r where r.entry_id=e.id and r.reporter_id=actor)
   or (e.parent_id is not null and not exists(select 1 from vetit_community.entries p
    where p.id=e.parent_id and p.status='published' and not vetit_community.blocked_with(p.author_id)
    and not exists(select 1 from vetit_community.reports r where r.entry_id=p.id and r.reporter_id=actor)))
  then return jsonb_build_object('state','not_found');end if;
  if (select count(*) from vetit_community.member_blocks where blocker_id=actor)>=100 then return jsonb_build_object('state','block_limit');end if;
  insert into vetit_community.member_blocks(blocker_id,blocked_id,source_entry_id) values(actor,e.author_id,e.id) returning * into block_row;
  return jsonb_build_object('state','blocked','actorId',actor,'entryId',e.id,'blockId',block_row.id);
 end if;
 if a='report' then
  if why is null or why not in ('privacy','medical_claim','harassment','spam','animal_welfare','other') or e.author_id=actor then return jsonb_build_object('state','invalid_request');end if;
  if exists(select 1 from vetit_community.reports where entry_id=e.id and reporter_id=actor) then return jsonb_build_object('state','already_reported','actorId',actor,'entryId',e.id,'revision',e.revision,'status',e.status);end if;
  if e.status<>'published' or (e.parent_id is not null and not exists(select 1 from vetit_community.entries p where p.id=e.parent_id and p.status='published'))
  then return jsonb_build_object('state','not_found');end if;
  if (select count(*) from vetit_community.reports where reporter_id=actor and created_at>clock_timestamp()-interval '24 hours')>=20 then return jsonb_build_object('state','quota');end if;
  insert into vetit_community.reports(entry_id,reporter_id,reason) values(e.id,actor,why);
  return jsonb_build_object('state','reported','actorId',actor,'entryId',e.id,'revision',e.revision,'status',e.status);
 end if;
 if expected is null or expected<>e.revision or expected>=2147483647 then return jsonb_build_object('state','conflict');end if;
 if a='withdraw' then
  if e.author_id<>actor then return jsonb_build_object('state','restricted');end if;
  if e.status='withdrawn' then return jsonb_build_object('state','withdrawn','actorId',actor,'entryId',e.id,'revision',e.revision,'status',e.status);end if;
  update vetit_community.entries set status='withdrawn',revision=revision+1 where id=e.id returning * into e;
  return jsonb_build_object('state','withdrawn','actorId',actor,'entryId',e.id,'revision',e.revision,'status',e.status);
 end if;
 if not vetit_community.reviewer() or e.author_id=actor then return jsonb_build_object('state','restricted');end if;
 select count(*) into reports_open from vetit_community.reports where entry_id=e.id and reviewed_at is null;
 if report_expected is distinct from reports_open then return jsonb_build_object('state','conflict');end if;
 if decision='approve' and e.status='pending' and why='suitable' then
  if e.parent_id is not null then
   perform pg_advisory_xact_lock(hashtextextended('vetit-community-entry:'||e.parent_id::text,0));
   if not exists(select 1 from vetit_community.entries p where p.id=e.parent_id and p.status='published' and p.parent_id is null) then return jsonb_build_object('state','conflict');end if;
  end if;
  next_status:='published';
 elsif decision='reject' and e.status='pending' and why in ('privacy','medical_claim','harassment','spam','animal_welfare','other') then next_status:='rejected';
 elsif decision='hide' and e.status='published' and reports_open>0 and why in ('privacy','medical_claim','harassment','spam','animal_welfare','other') then next_status:='hidden';
 elsif decision='dismiss_reports' and e.status='published' and reports_open>0 and why='report_reviewed' then next_status:='published';
 else return jsonb_build_object('state','invalid_request');end if;
 update vetit_community.entries set status=next_status,revision=revision+1,published_at=case when e.status='pending' and next_status='published' then clock_timestamp() else published_at end where id=e.id returning * into e;
 update vetit_community.reports set reviewed_at=clock_timestamp() where entry_id=e.id and reviewed_at is null;
 insert into vetit_community.decisions(entry_id,revision,reviewer_id,action,reason) values(e.id,e.revision,actor,decision,why);
 return jsonb_build_object('state','moderated','actorId',actor,'entryId',e.id,'revision',e.revision,'status',e.status);
end $$;
grant create on schema public to vetit_community_runtime;
alter function public.vetit_community_read(jsonb) owner to vetit_community_runtime;
alter function public.vetit_community_command(jsonb) owner to vetit_community_runtime;
revoke create on schema public from vetit_community_runtime;
revoke all on function public.vetit_community_read(jsonb),public.vetit_community_command(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vetit_community_read(jsonb),public.vetit_community_command(jsonb) to authenticated;
commit;
