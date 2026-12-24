# Provider availability and booking: composed Test proposal

Apply only to a fresh disposable PostgreSQL database after the existing
marketplace, commerce, booking lifecycle, durable moderation and provider
setup/service/activation proposals. The provider setup acceptance suite now
composes these layers, while the independent earlier appointment lifecycle
suite continues to run unchanged. No hosted test or production SQL is applied.

## New development

- Audited, verified provider and exact reviewed location plus published service,
  active India market, category, unique active INR price and appointment policy
  are required for new bookable availability, quotes, direct booking,
  rescheduling, waiting-list joins and offers.
- Existing bookings, policy snapshots, cancellation and history stay intact.
  A suspended provider cannot accept new appointments or re-open slots; a
  customer can still cancel or decline an offer. No refund is executed.
- Single-slot publication must match the service duration and fit the next
  thirty days. A temporary unavailable interval blocks both publication and
  booking. Public availability is not CDN-cached.
- New `scheduleBatch` appointment command accepts one to fourteen explicit
  calendar dates within a fourteen-day window, a same-day local time range
  and a named resource. It uses Asia/Kolkata regardless of device timezone,
  requires the reviewed service duration, creates at most 100 slots in one
  transaction, and rolls back all slots/offers if any interval is invalid or
  conflicts. Separate resource keys retain separate capacity. No background
  generation, pooled capacity or overnight batch scheduling is introduced.
- The existing authenticated appointment API validates the precise batch
  command and expected user, and projects the exact slot receipt. Client
  preview and receipt validation use the same bounded calendar semantics.

## Acceptance and safe rollout

The composed disposable database checks an actual owner setup, credential
activation, service approval, batch creation, concurrent conflict, FIFO offer,
booking, private/public slot visibility and provider suspension. Earlier
appointment tests still check existing cancellation, rescheduling, refunds,
expiry and race protections.

Legacy providers lacking an audited activation need explicit reconciliation
before the new stricter gate is adopted in a hosted environment; no legacy
rows are automatically migrated or approved. Existing scheduled/booking
history is not deleted.

The web and native provider workspaces use one preview/confirmation controller.
The private availability view returns only matching business/verified-account
scope, service durations/eligibility and bounded slot metadata. No private
customer or credential data is returned. Confirmation uses a private read-only probe of the exact service, resource
and requested windows over the full provider inventory; a successful write
must match its receipt in another exact read. Unknown
outcomes never auto-retry; reconciliation checks all requested windows and
does not assert who created them if the response was lost. The 200-slot summary is not a scheduling limit. A separate service-list
truncation flag still makes an incomplete service list fail closed. A daily
IST calendar supports 50-slot keyset pages and exact slot reads for closing,
reopening and reconciliation, without depending on the summary. The same
transactional conflict, waitlist and suspension protections remain in force.

A deployment to the named Vetit Test environment, credential checks and
physical-device acceptance remain pending; offline component harnesses exercise
actual event handlers, not physical layout or device behavior.
