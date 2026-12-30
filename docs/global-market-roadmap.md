# Vetit Online global marketplace architecture

India is the first market, not the permanent boundary. UK and other markets
must be added through isolated Test acceptance, reviewed configuration and
explicit release approval rather than copy-and-paste applications. Web, iOS
and Android share marketplace contracts and language rules.

## Language preferences and internationalisation

- Shared global registry preserves all 22 Indian scheduled languages plus
  English and includes major international languages. Regional and script tags
  are supported by the new shared resolver. A supported preference does not
  mean all screens, legal copy or AI quality have been translated or verified.
- Keep requested language distinct from approved interface translations,
  writing direction, formatting locale and commercial market. Use approved
  translations only; identify English or approved fallback copy accurately.
- Admin market configuration eventually needs separate allowed/preferred
  language settings, reviewed translations, per-market default and fallback.
  Review RTL layouts, accessibility, fonts, search, sorting, addresses and
  notification templates on web, iPhone and Android before marking translated
  locales ready. Do not enable unreviewed policy or safety-critical translation.
- The scoped AI shopping assistant can accept supported global language tags
  even while the marketplace is India-only; it still interprets explicit INR
  budget filters and searches India published taxonomy. Actual AI quality
  requires isolated evaluation and provider/quota approval.

## Market-specific commercial foundations

- Market is a separate, server-authoritative setting. Locale must never
  select currency, tax, seller eligibility, payment providers, shipping rules,
  data residency, legal terms or catalogue access on its own.
- Future configuration must explicitly define country/region, currency and
  ISO minor-unit behavior (not every currency has two decimals), timezone,
  contact/address formats, applicable taxes, payment and fulfilment providers,
  seller KYC requirements, service credentials, local moderation policies,
  regional privacy/consumer obligations and staged availability.
- Catalogue, price, stock, cart, order, seller payout and appointment APIs
  must enforce consistent market scoping. Cross-market orders are not assumed
  supported; independent market acceptance and permission boundaries required.
- New country releases require translated/reviewed policy copy, local provider
  contracts, payment sandbox and real-device acceptance, compliance review,
  and an explicit production release decision.

This checkpoint adds language preference/formatting foundations and broadens
AI language input. It does not change existing India-only deployment, payments,
catalogue data, language menus, production or mobile builds.

## Device language preference and currency formatting (22 December 2026)

The web Account page and the native header now expose a device-local language
preference using the shared registry of 107 language codes, with support for
registered script/region tags. The native picker can search language names
or codes. Browser storage and existing native SecureStore store only the
normalized language tag, never an account, address or market. Native writes
are serialized and a delayed restore cannot overwrite a newer selection;
unavailable storage is explicitly session-only. Preferences do not sync
between devices or accounts yet.

The native app passes only the existing available English/Hindi interface
copy downstream; other languages are retained as the requested preference
and explicitly fall back to English. The web order view uses the preference
when no explicit page language was supplied. The web and native AI product
search panels use the preferred search language on entry, independently of
interface copy. Legal, safety-critical and untranslated text has not been
automatically translated. The marketplace remains India/INR only. AI and
payment activation flags remain off.

The shared order/cart money formatter now uses each saved currency's
Intl minor-unit precision, not a hard-coded two-decimal scale. Integer
division preserves exact safe-integer amounts, including zero-decimal JPY
and three-decimal KWD; this does not enable any new currency or market.
Actual device Intl formatting and RTL acceptance remain future release gates.

Local: ten global-locale tests pass, including preference persistence and
fallback, delayed restore, serialized writes, storage failure and exact
minor-unit handling. The branch CI exercises the native picker component.
No hosted schema or data change, production deploy or actual provider call.

## Country-specific interface choices (30 December 2026)

Superseding the earlier global picker design: show only the selected country's
language options on the shared web, iOS and Android interface, including seller and
reviewer workspaces. For India the policy lists English by default and all 22
scheduled Indian languages; Hindi remains available on its existing supported
screens. Pending languages are named but disabled until their reviewed copy is
ready. The global registry remains intact for future markets and the separately
scoped Test AI search. Legacy stored global preferences are preserved without
inserting foreign languages or claiming unavailable translations in the India
interface.

Country and language must remain separately controlled: a future explicitly
selected, enabled country will determine its own default and allowed languages,
while a language change never changes country, tax, currency or eligibility.
UK, UAE, France and Germany presets are illustrative and inactive; country
selection, local commercial configuration, and full launch acceptance remain
future work. No foreign marketplace or new production capability is enabled.
