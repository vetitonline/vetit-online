# Saved account basket (development candidate)

The web and shared iOS/Android Cart screens now show an authenticated India/INR
account basket separately from the browser/device preview. The existing cart API
uses a versioned `view=saved` request with expected-account verification, bounded
rows and public catalogue labels. It reuses the existing authoritative read-only
price quote for the saved line selections, never stored/client prices. A quote
failure does not imply an empty basket. No order, payment, stock hold, delivery
fee or tax calculation is performed.

The new write path is gated by the exact Vetit Test Supabase origin and the
server-only `VETIT_TEST_SAVED_CART_ACTIONS=true` flag (default false). It supports
explicit add-only from a preview line, quantity change or removal. The preview is
never cleared/merged, an existing saved variant is never replaced by add, and
quantity/removal compare the observed cart/row/revision under existing RLS.
The old cart API and RPC definitions are unchanged. These are basket operations,
not trusted order placement.

**Before enabling writes:** confirm the exact existing Test schema, active-cart
unique index and both base/variant cart-line uniqueness indexes from
`20261009100000_vetit_buyer_cart_inventory_fulfilment.sql`, own-active-cart RLS,
market status, profile provisioning, grants, and Test fixture readiness. In
particular the base-product NULL-variant partial unique index is necessary to
prevent concurrent duplicate inserts. Add-only insert conflicts must not
overwrite existing rows. Rehearse concurrent changes in disposable Test:
two devices add the same line, stale quantity/removal, unavailable listing,
signed-out/other account, lost acknowledgement, no duplicate retry, and fresh
readback. The new UI is not enabled for mutations by this checkpoint. No
database or environment configuration was changed.

Verification: `node --test tests/saved-cart.test.mjs tests/buyer-commerce-validation.test.mjs` (20 passed). The existing checkout quote suite could not start in this scratch environment because TypeScript is not installed; the saved-cart tests exercise the existing quote client directly.
Tests mock client reads/writes; actual Astro and native builds, populated Test
fixtures, database constraint and RLS validation, iPhone and Android acceptance,
and end-to-end order/payment/delivery remain outstanding.
