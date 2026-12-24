# Provider activation: isolated Test proposal

Apply **only in an empty disposable Test database**, after the existing provider
setup, draft, edit, photos and review proposals, in that order. This checkpoint
does not run hosted SQL, deploy, enable live credentials or publish real data.

## Boundaries

- The provider owner requests publication of the displayed business profile,
  contact fields and a single exact location. The request records immutable
  details and a content revision. Private setup and draft services remain private.
- Server-only evidence records the credentials, location and profile checks.
  Each expires before an unapproved request can use stale evidence. The latest
  result for each check controls approval. No documents or raw identity details
  appear in the review response.
- An enabled independent reviewer decides against an exact case revision.
  Failed, missing, expired or changed evidence blocks approval. Rejection
  preserves privacy and requires explicit new owner consent before resubmission.
- Approval atomically verifies and publishes the provider and reviewed location.
  Only then can new service drafts enter the existing review workflow; service
  approval remains separate. A suspended provider's address is hidden by RLS.
- Existing submitted/published services and multi-location legacy providers
  require separate review and are not silently migrated.

## Verification and remaining work

The isolated PostgreSQL workflow exercises authorization, concurrency, privacy,
evidence expiry, rejection, resubmission, stale decisions, acceptance,
immutability and the downstream service submission gate.

The credential attestation RPC is a trust boundary, not a credential-verification
provider. Actual credential and location validation, owner consent UI, reviewer
queue on web and native iOS/Android, revocation/reverification operations,
legacy data reconciliation, Test project adoption and real-device/launch
acceptance remain separate tasks. Synthetic CI evidence must never be used for
real providers. No hosted migration or production action is authorized by this
proposal.
