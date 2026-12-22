# Vetit AI integration — India-first development candidate

## Implemented in the shared codebase

The catalogue assistant converts an explicitly consented short product query into a
structured search suggestion. The same filter contract produces the website's
product link and the native catalogue API request for iOS and Android. It validates
the result against current public product taxonomy, including category/species
compatibility and INR price ranges. It never creates listings, changes the cart,
makes bookings, recommends treatment or alters orders.

The server-only coordinator defaults to disabled. It requires a separately supplied
authorization/quota gate and provider. The optional OpenAI Responses API adapter
requires an explicitly supplied server credential and model; no paid call, model
selection, secret, endpoint, deployment or plan purchase is enabled by this commit.
No provider tools or automatic actions are exposed. Mocked response tests cover
refusal, malformed output, incomplete responses, timeout, denied quota and invalid
taxonomy. Language inputs use the shared global language registry, retaining all Indian
scheduled languages, regional tags and future-market languages. The catalogue
remains India/INR only; a language selection never enables a different market.
Actual multilingual interpretation quality is not yet validated with a real model.

## Required before Test activation

1. Agree provider, model, privacy/retention conditions, per-user quotas and a
   hard aggregate cost budget. Separate API billing from ChatGPT subscriptions.
2. Add an authenticated, bounded, Test-only POST endpoint with durable quota
   enforcement and an opt-in consent prompt. Never put provider keys in web or
   Expo public variables. Explicitly tell users not to supply names, addresses,
   health information or other personal data. The current input validator filters
   obvious links and email-like input but is not a complete PII detector.
3. Integrate an optional search suggestion control in the web shop and both native
   interfaces. Preview filters and require confirmation. Keep ordinary search useful
   when AI is unavailable; do not pretend mock output is live.
4. Test populated India catalogue results, actual model interpretation in English
   and the full language rollout, abuse/cost quotas, consent, accessibility and
   real web/iOS/Android operation in an isolated Test environment.
5. Continue seller draft description assistance (human edit/approval; no invented
   product facts), image-quality checks and admin moderation using existing scoped
   evidence and review boundaries. Service discovery/appointment AI must use actual
   service records and verified booking availability, with explicit confirmation.
   Veterinary diagnosis and treatment are outside the shopping assistant's role.
6. Preserve ordinary marketplace, checkout, seller fulfilment, admin and appointment
   release blockers. AI is additive, not a reason to skip them. No production
   enablement until separately reviewed and approved.

## Test-only HTTP and usage admission foundation (22 December 2026)

The new `POST /api/catalog/assistant` boundary is explicitly disabled (503).
An injectable handler enforces POST/JSON, 2 KiB bounded input, same-origin
cookie requests (native bearer requests need the existing trusted verifier),
verified UUID account identity, explicit consent and current public taxonomy.
It requires a provider **and** a durable admission gate. Identity is only
passed to the gate, never the model; errors are generic and uncached. A client
disconnect or timeout during admission cannot initiate a late provider call.
The web/iOS/Android shared transport validates the current taxonomy and
returns preview filters only, using the verified Test origin with bearer
auth in native. No user interface or paid endpoint is enabled yet.

The guarded offline PostgreSQL proposal `offline/ai-catalogue-quota.sql`
uses a disabled-by-default singleton policy, UTC daily per-account and
aggregate counters, and a serialised policy lock. Both limits are reserved
atomically before a provider call; denials spend no additional capacity.
The restricted server executor cannot inspect counters or change policy,
and no query text or other customer data is stored. A failed/timed-out provider
attempt consumes its reserved allowance; an unknown commit is not admission.
The disposable-only adapter refuses non-loopback or wrong database identity.
Synthetic quota defaults are not approved costs or production quotas. An
approved provider/model, input/output budget, monetary cost ceiling, retention
and abuse policy are still required; a count ceiling alone is not a billing
guarantee. No hosted schema, credentials, provider call or live deployment.

Local AI/global-language tests: 18 passed, including five new tests for
HTTP authorization/consent, private-data isolation, shared clients,
invalid quota receipts and cancellation. Feature-branch CI also rehearses
concurrent quota limits and restricted executor access in a separate fresh
PostgreSQL cluster. Next: explicit opt-in controls with language selection and
preview on web/native, real model quality and cost acceptance.

## Opt-in customer search controls (22 December 2026)

Added a shared ephemeral preview controller, the web products-page panel and
the native Shop panel used by both iOS and Android. They accept India and
international language preferences (including supported region/script tags),
require explicit consent for each submission, and preview the actual suggested
keyword, animal, category, INR bounds and sorting. The ordinary catalogue only
changes after explicit confirmation. The native confirmation applies the
validated filters to the existing native search; it does not open the website.
The web panel uses only a locally constructed catalogue path. Model output
does not add to cart, place orders, make bookings or execute actions.

The controls use existing verified cookie/bearer sessions before and after
reading the suggestion and before applying it. The optional expected-account
header is checked against server-verified identity before quota use; it cannot
select an account. Input edits, account changes, page visibility/background
and unmount invalidate preview; pending results cannot restore stale preview.
No raw prompts are persisted. Interface instructions are English; actual
multilingual model quality and reviewed international UI translation remain
outstanding.

The controls are default-off: web requires development mode and
`VETIT_TEST_AI_SEARCH_UI=true`; native requires
`EXPO_PUBLIC_VETIT_TEST_AI_SEARCH_UI=true` on the existing Test API origin.
These flags only show controls. The route itself remains **disabled**, so no
provider calls or actual customer suggestions occur without further approved
server configuration. Ordinary browsing remains available.

Local: 21 AI/global language tests passed, including explicit preview and
confirmation, invalidation and expected-account isolation. The CI native
component test exercises the actual TSX event handlers with synthetic results;
not an emulator/device or live browser check. No hosted database change,
credential, paid AI call or deployment.
