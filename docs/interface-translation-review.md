# Shared interface translation review — India

This offline source inventory extends the existing payment/checkout review
workflow without changing runtime languages, translating legal documents or
calling a translation provider. English remains the default on web, iOS
and Android; Hindi retains its existing supported screens. All 21 other
India regional options remain gated. The 22 regional language review plans
include Hindi so existing translations and English fallbacks can be
distinguished rather than treating existing copy as professional approval.

## Scope and remaining work

The inventory reads the actual existing English and Hindi dictionaries and
status-formatting functions, using predefined state values only. No live
records, credentials, customer or seller content, or private settings enter
a packet. At the initial checkpoint it covers **182 static English strings**
across seven contextual groups:

| Shared source group | Source strings | Distinct Hindi candidates |
| --- | ---: | ---: |
| Native shell and cart | 21 | 21 |
| Buyer workspace | 42 | 42 |
| Buyer order states | 10 | 10 |
| Recorded payment status | 11 | 11 |
| Seller catalogue and web handoff | 61 | 51 |
| Seller bulk stock | 9 | 9 |
| Seller stock health | 28 | 28 |
| Total | 182 | 172 |

This identifies ten seller-catalogue strings still using English even in
the Hindi dictionary. A distinct Hindi candidate is existing copy, **not**
approved translation. Other regional-language candidates for these
particular shared dictionary groups have not been prepared. Across 22
regional languages, this initial scope is 4,004 review units (172 existing
Hindi candidates and 3,832 missing candidates). These are separate from the
52 checkout source strings already tracked per regional language. Thirty-five
of the 182 shared interface source strings are conservatively classified as
payment-sensitive and require language and independent payment review.
Identical wording in different contexts does not share approval.

This is **not** complete web/iOS/Android coverage: inline page/component
copy, remaining account, service, seller and admin workflows, accessibility
labels and dynamic/pluralised templates are not yet fully inventoried. The
seller-catalogue result-count formatter is explicitly deferred for a
placeholder/pluralisation review; a new unknown nonliteral dictionary entry
fails the exporter instead of silently dropping it. Separate legal and
veterinary wording remains blocked pending approved English source and
professional review. User-authored descriptions and other content are
outside the fixed-interface inventory.

## Prepare qualified review

From the development checkout:

```sh
node scripts/interface-translation-review.mjs --inventory
node scripts/interface-translation-review.mjs --plan hi
node scripts/interface-translation-review.mjs --plan ta
node scripts/interface-translation-review.mjs --plan ta --memory /private/memory.json --trusted /private/operator-trust.json
```

The detailed plan contains contextual English source units and existing
Hindi candidates where applicable. Other script tags are the same
provisional suggestions used in checkout review. Validate source meanings,
script and direction with qualified reviewers; make necessary corrections
to the registry before proceeding. Store reviewer material privately and
use the separately authenticated operator trust registry and signed receipt
format in [translation review workflow](translation-review-workflow.md).
Each unit has a source digest and contextual fingerprint: unchanged
previously signed text can be reused while a changed source, meaning,
review-note, risk, script or invalid/revoked review must be reviewed again.
If a workflow's meaning changes outside the dictionary, bump that group's
context revision. No existing copy is automatically certified. The tool
does not expose signed reviewed text, reviewer identities or keys in its
reuse summary.

Neither a completed plan nor a synthetically signed test activates a
language. Publication requires a separate approved release, complete
surface coverage, localised formatting and typography, appropriate
specialist reviews and targeted device/browser acceptance. The exporter
does not modify production configuration, market, currency, policies,
payment or customer language choices.

Run the new focused offline tests with:

```sh
node --test tests/interface-translation-review.test.mjs
```

## Expanded operational coverage — 30 December 2026

The second checkpoint extends the same planner (no separate translator or
customer release) with **489 additional source strings** from 18 selected
operational groups. The total is now **671 static source strings** across
25 groups. In this scope 554 existing Hindi candidates are distinct from
the English source and 117 have no distinct Hindi candidate. Across the 22
India regional choices there are 14,762 contextual review units, including
554 existing Hindi candidates and 14,208 missing candidates. The separate
checkout review and ten English legal policy drafts are not included in
these counts.

| Newly inventoried source group | Strings |
| --- | ---: |
| Native account and sign-in | 55 |
| Native service booking and customer appointments | 118 |
| Appointment finance and native provider actions | 31 |
| Native moderation queue and workspace | 39 |
| Web moderation queue and workspace | 77 |
| Selected English-only website account and login | 43 |
| Selected English-only admin login and dashboard | 34 |
| Shared support cases, notifications and account-deletion intake | 62 |
| Selected English-only website appointment controls | 30 |
| Total additional strings | 489 |

The fixed source allowlist uses TypeScript's syntax parser to read literal
dictionaries, section labels and paired expressions from the actual
components without importing or executing them. Astro frontmatter and
scripts are parsed; selected literal template translation calls are decoded
through the syntax parser. Selected English-only page strings have stable
semantic keys and are checked against the saved source; their Hindi
candidate is deliberately missing. These selected page and inline groups
include a source-file digest in their review context where needed to avoid
reusing approval after surrounding meaning changes. Explicit dictionary
keys preserve the existing unchanged-segment review contract. A changed
or unsupported dictionary fails closed; deferred inline fragments and
dynamic templates are not counted as translated functionality.

For the expanded scope, 105 strings require payment review, 144 require
veterinary review, and 307 legally sensitive operational strings need
English source approval first. These counts overlap. The new
`legal_payment` risk requires separate language, legal and payment
specialists; moderation and veterinary-sensitive content requires separate
language, legal and veterinary review. Exact deletion-confirmation tokens
must be preserved. An existing Hindi candidate is not proof of review:
the planner marks legally sensitive operational source units
`english_source_requires_approval` and will **not** reuse a signed
translation of them until a separately approved source workflow exists.
This also means the ten English legal policy drafts remain governed by
their existing distinct source-approval gate. Do not send the blocked
operational strings to translators as approved source.

The workflow remains offline and intentionally partial; provider scheduling
and service discovery, address forms, customer feedback and the remaining
web/mobile/admin inline labels, notifications, dynamic/pluralised copy and
accessibility coverage still need inventory and review. English-only
website screens have not been changed to display Hindi or another language.
No customer language, native app build, Preview deployment, database or
Production setting is changed by this checkpoint.

## Seller verification clarity checkpoint — 30 December 2026

The seller dashboard, web onboarding and native onboarding now use one
verification-label dictionary. The underlying rejected verification value
can represent either a corrections request or a rejection; it is displayed
as “Not verified — view application review”. The authorised moderation
case remains the source of the actual outcome and any available action.
No verification state, permissions, review action or publication gate is
changed. Unknown states display as unavailable.

The shared dictionary adds five contextual review units per language,
all requiring English source review before translation reuse. The inventory
now has 676 static source strings across 26 groups, 559 distinct Hindi
candidates, and 312 legally sensitive source strings awaiting English
approval. The preceding section records the earlier checkpoint. No
additional customer language is activated by this change.
