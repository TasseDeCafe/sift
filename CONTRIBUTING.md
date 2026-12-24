# Working on Sift

Sift uses WXT, React and TypeScript. It leaves native timelines and interactions in place and gates individual feed cards on desktop. The background keeps accounting consistent across tabs. There is no feed crawler.

## Code map

- [lib/sites.ts](lib/sites.ts) defines the hosts and routes. Use an explicit allowlist of feed indexes. An unknown path must stay accessible. Add both feed and direct-link cases to the routing tests when changing this file.
- [entrypoints/feed.content](entrypoints/feed.content) runs at document start. It adds root markers for CSS, observes dynamic navigation and cleans up old work with an abort signal. A feed route can turn into a direct message or post without a page reload.
- [lib/posts.ts](lib/posts.ts) extracts stable keys, short text, external links and safe permalinks. Keep site-specific markup here. Update pre-paint selectors in the content stylesheet in the same change. Treat all site text as untrusted.
- [lib/meter.ts](lib/meter.ts) uses intersection events to process visible cards in batches. It checks recycled nodes before applying results. X discards rows that leave the screen, so verdicts are remembered for the life of the feed and filtered rows are collapsed by a style rule before X measures them. [lib/notice.ts](lib/notice.ts) supplies isolated block and end screens.
- [lib/policy.ts](lib/policy.ts) contains settings, literal filters, link normalization and pure daily admission logic. [lib/model.ts](lib/model.ts) handles optional built-in AI. Preserve the deterministic fallback. [lib/cloud.ts](lib/cloud.ts) runs in the background and rechecks consent, the current mode and the limit. [lib/haiku.ts](lib/haiku.ts) owns the shared prompt, labels and session-key transport. Keep the model ID, API version, request limits and response schema consistent with [native/Protocol.swift](native/Protocol.swift).
- [lib/keychain.ts](lib/keychain.ts) and [native/Host.swift](native/Host.swift) exchange one length-prefixed JSON request and reply per process. The host checks browser signatures and the browsers enforce extension ID allowlists. Credential operations and sync share the native transport but have independent consent. Keep key entry in the secure Mac dialog. Never add a key export operation or put keys in content scripts, browser local storage, build variables, preferences, logs or test fixtures. The classification operation uses a fixed Anthropic endpoint, rejects redirects and returns only typed labels or status codes.
- [scripts/keychain.mjs](scripts/keychain.mjs) builds and registers the per-user helper. It skips recompilation when the Swift sources and installed binary match. A changed local binary may require renewed Keychain approval. The helper runs on demand. A browser can use sync, Keychain, both or neither. Both features depend on Native Messaging. Keep sync connected when dropping AI consent and avoid granting AI consent when turning on sync.
- [entrypoints/background.ts](entrypoints/background.ts) serializes ledger and history updates. Keep the read/check/write sequence together. [lib/review.ts](lib/review.ts) bounds and expires the review records.
- [lib/reading.ts](lib/reading.ts) validates saved links, imports notes and selects daily suggestions. [lib/library.ts](lib/library.ts) handles serialized local and Mac edits. Keep the list separate from daily cleanup and the classifier. [entrypoints/reading](entrypoints/reading) manages the full list and [lib/suggestion-panel.ts](lib/suggestion-panel.ts) renders picks in the closed feed notice.
- [entrypoints/popup](entrypoints/popup) contains the compact daily overview. [entrypoints/options](entrypoints/options) contains the full settings form, keyword tester and delayed review. [ui](ui) shares presentation between them.

## Same-Mac sync

- [lib/sync.ts](lib/sync.ts) sends only shared fields. The first browser to join seeds the rules. Other profiles import the shared rules and merge their current-day usage and review entries. Browser local storage holds a snapshot of the rules and ledger. A missing helper must never silently issue another allowance. Preserve the opt-out path even when the helper is offline.
- [native/SyncStore.swift](native/SyncStore.swift) owns the local SQLite store. Each request runs in a short immediate transaction across helper processes. Keep admission and deduplication semantics aligned with [lib/policy.ts](lib/policy.ts). A rules version guards stale classifications and edits. The background retries a conflicting save with only the edited fields. The last committed edit to the same field wins.
- [lib/shared-cache.ts](lib/shared-cache.ts) keys decisions by model, prompt and post digest. Reservations expire after 23 seconds. Never hold the database lock during a model call. The review list is read by the options page after its delay, separately from the settings and ledger.
- [tests/sync.test.ts](tests/sync.test.ts) tests independent processes against a scratch database. [scripts/sync-smoke.mjs](scripts/sync-smoke.mjs) verifies browser integration with a temporary registration. Do not point automated tests at the user's production sync database.

## Before publishing

Run the checks in the README and test the public build without any local preferences. Test one actual site if available. Use a disposable profile for extension tests. Never push personal defaults, local builds, website captures, browser profile data or credentials. Public examples should be synthetic.

When updating a selector, cover one matching page, an individual post, a messaging or login route if applicable, and in-page navigation between them. Check that the last allowance slot cannot be spent twice and that hiding a card also hides the metadata that belongs to it. Check native navigation and login controls after blocking a feed.

The DOM fixtures are regression tests. They cannot establish compatibility with every signed-in variation of a website. Keep the review delay intentional. A visible tab and a second action are part of the design.

## Updates

For a feed selector or UI change, run `pnpm check`, `pnpm test`, `pnpm test:e2e` and `pnpm build:firefox`. Reload the unpacked extension and refresh existing tabs. There is no need to change the helper for normal extension-only fixes.

After editing Swift, run `pnpm test:sync:browsers`, `pnpm test:keychain`, `pnpm keychain:install` and `pnpm test:keychain:browsers` on macOS. Helper upgrades are independent of browser store updates. Keep the protocol backward-compatible, and preserve the session and keyword options for users who haven’t installed the helper.

For a candidate release, use `pnpm zip` and `pnpm zip:firefox`. Check the packaged manifests, extension JS and Firefox sources ZIP for private files and values. Release artifacts use generic settings. Keep a separate unpacked test installation for immediate validation. No store upload is part of the build scripts. The helper installer registers both the Chrome store ID and the local build ID. Only run the [live release command](RELEASING.md) when a release is requested. The local script runs tests and submits the same tagged version to each store. Check both stores with `pnpm release:extension --status` and avoid duplicate submissions during review.
