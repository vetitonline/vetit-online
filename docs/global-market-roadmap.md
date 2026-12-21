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
