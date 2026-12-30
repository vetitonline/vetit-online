# Checkout language review handoff

Internal, offline workflow; not a policy release or customer translation activation. The shared checkout currently uses existing English/Hindi UI text and a visible English fallback for other registered languages. Fifteen regional candidates exist for all four tracked UI stages; the six missing candidates (Bodo, Dogri, Kashmiri, Konkani, Manipuri and Santali) require qualified language specialists. This coverage is limited to 52 checkout UI strings per language, not the whole web/mobile application.

## Prepare and return a review

From the development checkout, export one language at a time. Example for Tamil:

```sh
node scripts/export-checkout-language-review.mjs --template ta > checkout-ta-review.json
node scripts/export-checkout-language-review.mjs --validate checkout-ta-review.json
```

Use a private working directory outside the committed repository for reviewer files. Do not include customer information, credentials, actual payment details, legal terms or reviewer identities in this format. The validator reads an explicitly provided local file only, and returns a structural summary without echoing translated text. No external translation service or runtime import is called.

- Keep the template metadata, source, candidate, hashes, notes and keys unchanged.
- For each of 52 rows, set `decision` to `accept` if the reviewed text exactly matches the existing draft; `revise` for a corrected draft; or `translate` if no draft exists. Set `reviewedText` to the complete resulting UI string. Keep `SKU` as written.
- Review all meanings against the English source and the explicit payment-safety notes. In particular, verification and acceptance do not prove payment or order confirmation; avoid phrasing that invites paying again. Exact released legal disclosure text is separate.
- The suggested script and text direction are provisional. Confirm them with qualified reviewers before completing the template. If the suggested script is unsuitable, request a reviewed registry/template change; do not silently change the metadata. Script presence checks are not proof of naturalness, accuracy, accessibility, or correct bidirectional shaping.
- A result of `review_return_validated_not_approved` means structurally complete against the current source/candidate snapshot only. It is not evidence of a named reviewer, independence, legal approval, or production readiness. A separate qualified review and release gate is required; no returned file is imported into runtime or automatically committed.
- If the source or draft changes (or the returned file is malformed), obtain a fresh template and review the changed entries again. Existing English/Hindi copy remains subject to separate final review, not the regional return format.

## Device review timing

After Test Auth templates are corrected and one existing buyer OTP pilot works, a revision-matched protected Test build and approved populated fixtures must be available. Use the targeted follow-up in [physical device acceptance](physical-device-acceptance-2026-12-25.md). Review approved translations for clipping, text scaling, readable fonts, bidi direction and screen-reader labels on web, iOS and Android in a separate pre-launch language acceptance pass. Do not present unapproved draft strings in customer builds solely to arrange this review.

## Incremental review memory

The subsequent [translation-review workflow](translation-review-workflow.md)
adds signed, per-segment review memory and a changed-only offline planning
command. It preserves the existing reviewer return validator and does not
interpret a structurally valid return as approval. English legal drafts must
be independently approved before their translation work begins.
