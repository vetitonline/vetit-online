# Expo loading investigation — 3 December 2026

Preserved checkpoint: 5ddfd8f, feature branch codex/marketplace-accounts-2026-11-06. No Windows terminal is attached to this task. The cloud machine is Linux, so the running laptop Metro, Windows firewall, phone routing, client versions and native execution cannot be observed remotely. A definitive root cause for the two reported device spinners is not yet established; network or SDK guesses are not reported as findings.

## Confirmed results

- Started the existing fixture/Expo launcher on a non-system cloud test port (8090), using SDK 57 and Expo Go mode, with generated Metro cache cleared. No source files were deleted and no dependency or SDK version changed.
- Read-only fixture health passed with database/provider access and writes disabled.
- Metro's actual iOS development bundle compiled and returned JavaScript (about 4.2 MB).
- Metro's actual Android development bundle compiled and returned JavaScript (about 4.3 MB).
- Both manifests identify Vetit Online / SDK 57.0.0. The existing mobile/index.js -> App.tsx entry was retained.
- Cloud Metro generated a QR, but its private cloud address is not a home-phone connection. No reachable phone QR is claimed from this machine. Manifest asset resolution also emitted aborted-operation warnings on this cloud route; icons/font retrieval on the phones remains unverified.
- Optional React Native DevTools failed because of the Linux Chromium sandbox. Metro and both HTTP bundle checks passed despite that optional debugger failure. No sandbox controls were weakened.

Cloud network status still excludes Expo/ngrok and has no HTTP preview. No failed tunnel attempts were repeated. Smoke-test services were stopped after validation.

## Prepared diagnostic improvements

The read-only Node checker verifies the isolated fixture, Metro status, manifest identity and SDK, assigned private advertised address, matching bundle host and both live development bundles. Only loopback URLs are fetched, with redirects rejected and credentials omitted; advertised bundle origins are never followed. A stale IP failure remains distinct from a JavaScript build failure. Output includes the exact private Metro/status/API URLs only when they match the computer's assigned address.

Confirmed configuration gap fixed: explicit --host values previously accepted private IPs no longer assigned to the computer. Startup now refuses such stale addresses before starting either server; --check still supports hypothetical dry-run plans. This is a validated code issue, not proof that it caused the reported phone failures.

The existing Windows launcher now accepts -CheckConnection to gather local evidence, and -ClearMetroCache for an explicit fresh-QR restart after the old terminal is stopped. Firewall/network commands are read-only. Effective inbound permission and phone reachability still require opening the printed URLs from the phones. The check's phoneReachabilityVerified value remains false regardless of local success.

Focused connection tests cover both-platform success, server absence, per-platform build failures, wrong project/SDK, redirects, non-isolated API, stale/private/loopback IPs and mismatched bundle hosts. Existing launcher and Windows script logic checks remain included. Full procedure and an embedded-JavaScript signed-build alternative are in WINDOWS-ONE-SCRIPT-PREVIEW.md.

## Remaining evidence required

Run the updated Windows script with -CheckConnection while the laptop's current server is running, and provide the output plus the last Metro error lines. That is required before claiming the actual device-loading root cause has been fixed. Phone client/OS compatibility and native startup execution are not certified by local compilation. No production database, deployment, payment, store submission or signing was changed.
