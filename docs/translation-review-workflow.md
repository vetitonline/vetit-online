# Shared translation memory and specialist review

India remains the first market. English is the master interface language; Hindi
is available on its existing supported screens. The other 21 Indian choices
remain unavailable in customer selectors until their translations and release
requirements are met. A future approved country selection supplies each
market's separate language list, default and legal/commercial context.

## Current scope

The existing checkout review packet already supplies 52 English source
strings across four Test payment/checkout surfaces. There are 780 regional
draft strings (15 languages) and 312 missing strings (6 languages). All are
pending, not reviewed or published. The new offline review memory planner
reuses those exact source-pinned drafts rather than commissioning the same
work again. It also inventories the ten existing draft English legal
documents: complete and approve their English source first, including the
actual business processes and market-specific legal requirements, before
translation. Animal-care disclaimer and provider terms require veterinary
as well as legal review. The complete ordinary web/mobile interface and
dynamic seller content are not yet inventoried by this tool.

## Workflow

1. Run the local inventory or produce a language's review plan from the
   current development revision. No network, AI call, customer data, policy
   publication or database access is involved.

   ```sh
   node scripts/translation-review-memory.mjs --inventory
   node scripts/translation-review-memory.mjs --plan ta
   node scripts/translation-review-memory.mjs --plan ta --memory /private/memory.json --trusted /private/operator-trust.json
   ```

2. Prepare drafts, automated terminology checks and back-translation where
   applicable. Automated verification is not proof of linguistic accuracy,
   applicable law, veterinary correctness or payment safety. This checkpoint
   does not call a translation provider or generate additional translations.
3. Engage qualified reviewers via an approved agency/contract. General copy
   needs a language reviewer; legal, veterinary and payment-risk text needs
   a separate qualified specialist in addition. Mixed legal/veterinary
   documents require both specialties. The payment UI workflow excludes actual
   released legal disclosure wording. Confirm the reviewers' real identities,
   qualification, independence, language/script and market scope before
   creating trust entries. Review only approved English source content.
4. Retain the reviewed text and signed receipts in private translation memory.
   The offline planner checks source/meaning context, language and script,
   risk, exact translated text and separate trusted reviewer signatures.
   Reuse only those exact segments; changed source, review note, semantic
   context/version, scope or revoked/invalid signatures return to the review
   queue. A changed unapproved draft does not invalidate already signed
   unchanged source and reviewed text. Use stable contextual segment IDs;
   bump the context revision when meaning changes, including dependencies
   outside that segment. Never treat a similar phrase as an exact match.
5. Before runtime release, obtain a separate authorised release decision and
   validate complete surface coverage, script, typography, accessibility and
   actual web/iOS/Android rendering. Publish only approved immutable bundles.
   The planner does not import anything into runtime or enable languages.

## Offline file contract

Keep memory, trust and any actual reviewer materials outside the repository,
in access-controlled storage. Trust belongs to the authorised operator, not
to the reviewer return; never accept trust keys from a translation delivery.
Use opaque IDs rather than personal details. The private trust registry is
a JSON array of entries with reviewerId, principalId, active (true/false),
roles, markets, languageTags (exact script-specific tags), and an Ed25519
publicKey in PEM format. Use distinct real principals and distinct public
keys for each required specialist. The trust registry and its changes must be
separately authenticated and audited operationally; the offline script does
not establish a reviewer's identity/qualification or secure custody of keys.

Memory is a JSON array of records with segmentId, fingerprint, reviewedText,
and receipts. A receipt contains reviewerId, role and the base64 Ed25519
signature over the exact UTF-8 string returned by
`translationReviewPayload(unit, reviewedText, reviewerId, role)` from
`scripts/translation-review-memory.mjs`. Each signer must review the actual
unit and text before signing. Never share private keys. The planner rejects
duplicates, absent signatures, changed text/source context, invalid script,
incorrect role/scope, untrusted/revoked keys and reuse under two aliases for
one principal or key. It prints no stored reviewed text, reviewer IDs or
keys in the reuse summary.

The signing format is an integration contract for a future authorised
reviewer service. No signer accounts, real trust entries, signed review
records, automated translation vendor, administrative reviewer portal or
approved translations have been commissioned or configured. Synthetic tests
prove structural and cryptographic checks only, not real specialist approval.
The operator must authenticate the private trust registry and separately
approve a full market release. Even a fully reusable checkout plan explicitly
reports customerActivation false.

The [English legal source review packet](english-legal-source-review.md)
now supplies a shared source and technical evidence fingerprint for each
draft, plus deduplicated decision references and explicit source-marker
coverage. The translation inventory returns these identifiers without the
draft paragraphs. It continues to block every legal draft pending final
English wording and qualified source approval; static source presence is
not hosted acceptance or professional approval.

## Selected shared ordinary-interface inventory

The [shared interface translation review](interface-translation-review.md)
now extends the offline, context-pinned review process to seven static
dictionary groups (native shell, buyer workspace and statuses, seller
catalogue, stock health and bulk stock). It includes all 22 Indian regional
languages, including Hindi. This is partial fixed-interface coverage only;
dynamic templates, other inline UI, accessibility and legal/safety text
require further work. No customer language is enabled by the planner.

The operational interface extension inventories selected account, sign-in,
appointment, support, account-deletion and administration copy, including
English-only website labels and existing native bilingual literals. Legal-
sensitive operational strings are explicitly blocked pending English
source approval, regardless of previously signed translation memory. The
combined `legal_payment` risk requires distinct language, legal and
payment reviewers; legal/veterinary moderation wording remains subject to
separated legal and veterinary review as well as language review.
