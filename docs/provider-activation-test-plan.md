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

The owner consent and reviewer queue now share the versioned, actor-bound Test
API across the web and native iOS/Android. Both platforms show the exact public
profile/location, trusted check statuses and review reasons, require an explicit
confirmation, and lock uncertain submissions until a fresh read. The web entry
points are /seller/provider-activation and /admin/provider-activation; the native
entry points are Account → Provider schedule and Account → Listing review.
Component and route tests cover the real application code with synthetic data;
they do not substitute for a full hosted Test deployment or physical devices.

The credential attestation RPC is a trust boundary, not a credential-verification
provider. Actual credential and location validation, revocation/reverification operations,
legacy data reconciliation, Test project adoption and real-device/launch
acceptance remain separate tasks. Synthetic CI evidence must never be used for
real providers. No hosted migration or production action is authorized by this
proposal.


## Scoped review application alignment — 30 December 2026

The verified reviewer claim is an entry hint, not authorization or a global
administrator requirement. The current scoped database RPC must independently
confirm current reviewer registration, Auth metadata, business grant, expiry,
independence and the requested operation. A reviewer allowed to review/reject
but not publish may see a pending case with every check passed and
`canApprove: false`. The server and native client now preserve that authoritative
state, rather than treating it as a malformed response or inferring approval
from evidence. Owner projections still require exact evidence/status consistency,
and neither projection permits approval while evidence is incomplete.

Web and native reviewer screens display the permission limitation; their approval
action remains disabled and reviewed rejection is available. Both the browser
and native tests exercise this state using the real route/component code; scoped
database denial (including a legacy global-admin claim without a business
grant) remains authoritative. The composed disposable PostgreSQL rehearsal
also passes actual scoped case/queue responses through the API projection.
No real users, Auth metadata, business permissions or hosted deployment changed.
