# Provider activation candidate — review only, 30 December 2026

Source inspected: `b7307917593b3c6e55f8808868eab05debac718e` on the shared
development branch. Isolated payment commerce rehearsal 52804737813 completed
successfully at that revision. The separately composed provider rehearsal
remains disposable PostgreSQL evidence, not proof of hosted activation.

## Reconciled predecessor

The connected Supabase project list independently identified Vetit Online
Test (`apfyfmokcynqiaxqvvxx`) as ACTIVE_HEALTHY. A read-only aggregate query
confirmed 23 migration rows, one business, no listing rows, no listing image
rows or listing-image bucket objects. Six existing seller/moderation RPC names
were present; the three requested provider setup/correction names were absent.
The combined fixed-signature snapshot confirmed five matching appointment
lifecycle wrapper signatures/grant metadata and all 20 provider-specific
signatures absent. No hosted changes were made.

All 23 ledger version/name pairs, one-statement cardinalities and SHA-256
digests matched the reviewed seven-row baseline, frozen fourteen-step release,
onboarding apply and catalogue guard. The already-recorded step 13 LF ledger
digest `cee19f651c0a639dea22ab5269c3b2f94aea06dd376dd13867f53612cd77164b`
was independently recomputed by converting only CRLF to LF in the exact
GitHub frozen file; the unmodified bytes matched the frozen manifest digest.
No broad line-ending exemption is used. No historical payload should be
replayed or ledger history repaired.

The pinned predecessor metadata lives in
`supabase/test-project/releases/provider-pilot-baseline-20261230.json`.
A new single-statement read-only inspection combines ledger digests with the
existing provider metadata query, eliminating cross-request snapshot drift
between those two checks. The report returns the seven exact, ordered
proposal paths and digests only for this predecessor. **No executable migration
is generated.** The already installed appointment lifecycle and disposable-only
setup corrections are excluded. Any changed/extra/missing ledger entry,
source change, lifecycle grant mismatch, or provider-specific installed
signature blocks the ordered plan pending reconciliation.

## Use

- `node scripts/provider-release-review.mjs --sql` prints only the one read-only
  query. Execute it only against the independently identified Test project
  using the existing reviewed read-only connection; save its snapshot value
  locally as JSON. Do not include logs, credentials or private records.
- `node scripts/provider-release-review.mjs --review <snapshot.json>` compares
  the pinned source, 23 ledger rows and fixed RPC metadata. Exit 0 means
  **reviewable candidate only**; 2 means drift; 1 means invalid input.
- `node --test tests/provider-release-review.test.mjs` runs the seven targeted
  offline guard tests. A dedicated lightweight CI workflow avoids rerunning
  the full composed PostgreSQL suite solely for this review-tool change.
- The combined query was executed on the independently identified hosted Test
  project and its output passed the new checker with 23/23 ledger entries,
  5/25 matching signatures, no reported drift and seven review-only steps.

An exact source digest and ledger match are not proof of actual schema
equivalence, RLS, role access, fresh backup or recovery. Before writing
anything, require a new private database and Storage export and verified
isolated restore (the 28 December evidence is outside the recorded 24-hour
window), exact wrapper-aware atomic schema-plus-ledger packaging and rehearsal
on that restored schema with the managed Storage delegation, and scoped owner
authorization. Do not generate fake credential evidence, enable payments,
apply the correction proposal, or publish real services.

The 30 December mobile Test API metadata inspection returned revision
`1541f73f0f03f74ec2f4db56e566141c992f564f`, twenty commits behind the source
checkpoint; protected website access required authentication. This is prior
runtime evidence, not a claim of current deployed state. Confirm the exact
candidate on both web and native Test API, approved populated fixtures and
matching clean Expo builds before requesting another physical-device session.
The production branch, deployment and database are outside this review.
