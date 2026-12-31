-- Synthetic-only source fixture in a separate database. Not the marketplace
-- production or Test project; no actual staff data, foreign data wrapper or dblink.
begin;
do $guard$ begin
 if current_database() <> 'vetit_return_evidence_source_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable evidence source database required';end if;
end $guard$;
create role vetit_evidence_source_reader nologin noinherit nobypassrls;
create role vetit_evidence_source_issuer nologin noinherit nobypassrls;
create schema vetit_evidence_source;
revoke all on schema vetit_evidence_source from public;
create table vetit_evidence_source.instance(
 singleton boolean primary key default true check(singleton),
 instance_id uuid not null unique
);
create table vetit_evidence_source.receipts(
 source_instance_id uuid not null references vetit_evidence_source.instance(instance_id),
 evidence_id uuid primary key,
 request_id uuid not null unique,
 order_id uuid not null,
 order_item_id uuid not null,
 receipt jsonb not null check(jsonb_typeof(receipt)='object'),
 check((receipt->>'state'='recorded' and receipt->>'evidenceId'=evidence_id::text and receipt->>'requestId'=request_id::text
  and receipt->>'orderId'=order_id::text and receipt->>'orderItemId'=order_item_id::text) is true)
);
create function vetit_evidence_source.immutable_receipt() returns trigger
 language plpgsql set search_path='' as $$ begin raise exception 'Synthetic evidence source is immutable';end $$;
create trigger immutable_source_instance before update or delete on vetit_evidence_source.instance for each row execute function vetit_evidence_source.immutable_receipt();
create trigger immutable_source_receipt before update or delete on vetit_evidence_source.receipts for each row execute function vetit_evidence_source.immutable_receipt();
revoke all on function vetit_evidence_source.immutable_receipt() from public;
revoke all on vetit_evidence_source.instance,vetit_evidence_source.receipts from public;
grant usage on schema vetit_evidence_source to vetit_evidence_source_reader,vetit_evidence_source_issuer;
grant select on vetit_evidence_source.instance,vetit_evidence_source.receipts to vetit_evidence_source_reader;
grant insert on vetit_evidence_source.receipts to vetit_evidence_source_issuer;
alter table vetit_evidence_source.instance enable row level security;
alter table vetit_evidence_source.receipts enable row level security;
create policy source_instance_read on vetit_evidence_source.instance for select to vetit_evidence_source_reader using(true);
create policy source_receipt_read on vetit_evidence_source.receipts for select to vetit_evidence_source_reader using(true);
create policy source_receipt_issue on vetit_evidence_source.receipts for insert to vetit_evidence_source_issuer with check(true);
commit;
