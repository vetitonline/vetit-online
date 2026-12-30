# Vetit web interface language rollout

English is the default. On web, the named header/account selector saves a device preference to local storage and a non-sensitive, host-only cookie for server-rendered pages; a header change reloads the current page. It changes neither the account nor market, currency, authorization, seller status, or publication rules.

Seller onboarding, seller moderation status, reviewer queue and reviewer decision render English or Hindi using a single locale. Other seller/provider/admin pages touched in this change use English until their full Hindi translation is ready, rather than combined labels. Audit operation identifiers, reason codes and submitted user data are intentionally not translated. The broader Indian and international registry available in the selector represents language preferences, not completed translations. Untranslated screens fall back to English/LTR.

Native apps retain their existing device preference and reviewed translations. No production configuration or database change is involved. Before launch, check web and both native platforms for remaining hard-coded bilingual copy, selected-language consistency, translated screen coverage and responsive header navigation. Validate the protected preview in English and Hindi; offline tests do not establish hosted acceptance. Review translations before expanding advertised language coverage.

## Platform-wide default audit

The website pages/components and shared iOS/Android TSX sources have been audited for inline English/Hindi duplicate labels. The remaining checkout, cart, saved basket, appointment and seller product/provider forms now use English until fully reviewed for translation. On native, catalogue and service loading messages select one language rather than displaying both. The order-history page now uses the shared website preference and the same locale for its header and content; legacy `lang` links no longer override the device preference, and native external handoff retains the browser's independent preference. Orders themselves, user data, market, currency and authorisation are unchanged.

The source guard in `tests/platform-language-default.test.mjs` covers each Astro document, native preference initialization, and inline bilingual labels in UI sources and non-server shared libraries. It does not measure completeness of every translation or render screens. The English default applies to new preferences; a previously saved preference is retained. Some native and web screens still fall back to English when Hindi or another language is chosen. Full translation review and hosted/physical-device acceptance remain launch tasks.

## Named choices and native screen fallback

The web header and account selectors group named languages into English/Hindi, other Indian languages and international languages. Names are deterministic in browsers and native JavaScript engines; the registry includes English plus all 22 scheduled Indian languages and additional international languages. Native language settings provide search by name, code and common local-script names, progressive browsing of every choice, an optional advanced regional/script tag, and a persisted-selection label. A late storage read cannot replace a choice in progress.

Native navigation, cart notifications and browser handoff use the current screen's interface language. Account, cart and directory retain their existing Hindi support; browse, product and service/provider screens use English while translation coverage is incomplete. The original selected preference remains saved when navigating between translated and untranslated screens. Further review of children within account, cart and directory, all other translations, and web/iOS/Android rendering and device checks are still needed for launch. No assertion of full Hindi or other language coverage is made.

## India-first country language policy (30 December 2026)

The interface selectors now use the shared market language policy. India lists English and all 22 scheduled languages, with English as default. Hindi remains selectable for the existing reviewed screens; the remaining 21 are visible but disabled and marked translation pending. New interface selections, including manually entered regional tags, must be supported for the active India market and have available interface copy. The 107-code global registry, global resolver and Test AI search language capability remain separate internal foundations. Saved older preferences outside the enabled India choices are retained without injecting them into the picker; the interface shows English and explains the fallback. No account, currency, catalogue, tax, payment or permissions are derived from a language selection.

UK, UAE, France and Germany have illustrative, inactive language presets. These are not approved or exhaustive country lists, nor do they create country switching or activate any foreign marketplace. A future server-authoritative country selection will choose the matching policy after market-specific acceptance and reviewed translations. Hindi still requires full cross-platform translation review, and other India translations and hosted/device acceptance remain launch tasks.

## Specialist translation review (30 December 2026)

The [offline translation review workflow](translation-review-workflow.md)
reuses the existing checkout language candidates and records exactly scoped,
independently signed review evidence for unchanged phrases. Changes invalidate
only affected segments unless their context/version also changes. Legal and
veterinary source draft readiness is tracked separately. No automatic
customer-language activation or external agency/provider engagement occurs.
