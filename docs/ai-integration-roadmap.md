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
