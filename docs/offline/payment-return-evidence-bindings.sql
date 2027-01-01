-- Disposable payment-side identity binding only. No financial writes or live bridge.
begin;
do $guard$ begin
 if current_database() <> 'vetit_payment_inbox_scratch' or host(inet_server_addr()) is distinct from '127.0.0.1'
 then raise exception 'Disposable payment inbox database required';end if;
end $guard$;
create role vetit_evidence_binding_proposer nologin noinherit nobypassrls;
create role vetit_evidence_binding_reviewer nologin noinherit nobypassrls;
create role vetit_evidence_binding_reader nologin noinherit nobypassrls;
create table vetit_payments.return_evidence_binding_proposals(
 proposal_id uuid primary key,
 source_instance_id uuid not null,
 -- Null pair is the historical synthetic fixture; populated pair is the
 -- separate marketplace authorization. Approval binds the whole immutable proposal.
 source_authorization_id uuid unique,
 source_receipt_fingerprint text check(source_receipt_fingerprint ~ '^[0-9a-f]{64}$'),
 provider text not null check(provider='razorpay'),
 environment text not null check(environment='test'),
 account_id text not null check(account_id ~ '^acc_[A-Za-z0-9]{1,96}$'),
 provider_order_id text not null check(provider_order_id ~ '^order_[A-Za-z0-9]{1,96}$'),
 order_id uuid not null references public.orders(id),
 order_item_id uuid not null references public.order_items(id),
 request_id uuid not null unique,
 evidence_id uuid not null unique,
 evidence_digest text not null check(evidence_digest ~ '^[0-9a-f]{64}$'),
 payment_inspection_id uuid not null unique,
 policy_revision text not null check(policy_revision ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 release_id uuid not null,
 scope_token text not null check(scope_token ~ '^[0-9a-f]{64}$'),
 disclosure_digest text not null check(disclosure_digest ~ '^[0-9a-f]{64}$'),
 proposed_by name not null default current_user check(proposed_by='vetit_evidence_binding_proposer'),
 proposed_at timestamptz not null default clock_timestamp(),
 unique(proposal_id,evidence_digest),
 foreign key(provider,environment,account_id,provider_order_id)
  references vetit_payments.order_receipts(provider,environment,account_id,provider_order_id),
 check((source_authorization_id is null)=(source_receipt_fingerprint is null)),
 check(source_authorization_id is null or source_authorization_id not in(source_instance_id,proposal_id,evidence_id,payment_inspection_id,request_id,order_id,order_item_id)),
 check(evidence_id not in(order_id,order_item_id,request_id)),
 check(payment_inspection_id not in(proposal_id,source_instance_id,evidence_id,order_id,order_item_id,request_id))
);
create table vetit_payments.return_evidence_binding_approvals(
 proposal_id uuid primary key,
 evidence_digest text not null,
 review_reference text not null check(review_reference ~ '^[A-Z0-9][A-Z0-9._-]{2,63}$'),
 reviewed_by name not null default current_user check(reviewed_by='vetit_evidence_binding_reviewer'),
 reviewed_at timestamptz not null default clock_timestamp(),
 foreign key(proposal_id,evidence_digest)
  references vetit_payments.return_evidence_binding_proposals(proposal_id,evidence_digest)
);
-- Only the scoped trigger may see financial order receipts and line identity.
-- It cannot mutate commerce. The reviewer cannot propose and vice versa.
create function vetit_payments.verify_evidence_binding_scope() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from vetit_payments.order_receipts o join public.order_items i on i.order_id=o.order_id
  where o.provider=new.provider and o.environment=new.environment and o.account_id=new.account_id
   and o.provider_order_id=new.provider_order_id and o.order_id=new.order_id and i.id=new.order_item_id and i.currency_code='INR')
 then raise exception 'Return evidence binding scope mismatch';end if;
 return new;
end $$;
create trigger return_evidence_binding_scope before insert on vetit_payments.return_evidence_binding_proposals
 for each row execute function vetit_payments.verify_evidence_binding_scope();
create function vetit_payments.immutable_evidence_binding() returns trigger
 language plpgsql set search_path='' as $$ begin raise exception 'Return evidence binding is immutable';end $$;
create trigger immutable_evidence_proposal before update or delete on vetit_payments.return_evidence_binding_proposals
 for each row execute function vetit_payments.immutable_evidence_binding();
create trigger immutable_evidence_approval before update or delete on vetit_payments.return_evidence_binding_approvals
 for each row execute function vetit_payments.immutable_evidence_binding();
revoke all on function vetit_payments.verify_evidence_binding_scope(),vetit_payments.immutable_evidence_binding() from public,anon,authenticated,service_role;
revoke all on vetit_payments.return_evidence_binding_proposals,vetit_payments.return_evidence_binding_approvals from public,anon,authenticated,service_role;
grant usage on schema vetit_payments to vetit_evidence_binding_proposer,vetit_evidence_binding_reviewer,vetit_evidence_binding_reader;
alter table vetit_payments.return_evidence_binding_proposals enable row level security;
alter table vetit_payments.return_evidence_binding_approvals enable row level security;
grant insert(proposal_id,source_instance_id,source_authorization_id,source_receipt_fingerprint,provider,environment,account_id,provider_order_id,order_id,order_item_id,request_id,evidence_id,evidence_digest,payment_inspection_id,policy_revision,release_id,scope_token,disclosure_digest)
 on vetit_payments.return_evidence_binding_proposals to vetit_evidence_binding_proposer;
create policy evidence_proposal_insert on vetit_payments.return_evidence_binding_proposals for insert to vetit_evidence_binding_proposer
 with check(proposed_by=current_user);
grant select on vetit_payments.return_evidence_binding_proposals to vetit_evidence_binding_reviewer,vetit_evidence_binding_reader;
create policy evidence_proposal_review on vetit_payments.return_evidence_binding_proposals for select to vetit_evidence_binding_reviewer using(true);
grant insert(proposal_id,evidence_digest,review_reference) on vetit_payments.return_evidence_binding_approvals to vetit_evidence_binding_reviewer;
create policy evidence_approval_insert on vetit_payments.return_evidence_binding_approvals for insert to vetit_evidence_binding_reviewer
 with check(reviewed_by=current_user);
grant select on vetit_payments.return_evidence_binding_approvals to vetit_evidence_binding_reader;
create policy evidence_approval_read on vetit_payments.return_evidence_binding_approvals for select to vetit_evidence_binding_reader using(true);
create policy evidence_approved_read on vetit_payments.return_evidence_binding_proposals for select to vetit_evidence_binding_reader
 using(exists(select 1 from vetit_payments.return_evidence_binding_approvals a where a.proposal_id=return_evidence_binding_proposals.proposal_id and a.evidence_digest=return_evidence_binding_proposals.evidence_digest));
commit;
