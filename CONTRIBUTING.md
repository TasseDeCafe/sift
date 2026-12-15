# Working on Sift

Sift uses WXT, React and TypeScript. It leaves native timelines and interactions in place and gates individual feed cards on desktop. The background keeps accounting consistent across tabs. There is no feed crawler.

## Code map

- [lib/sites.ts](lib/sites.ts) defines the hosts and routes. Use an explicit allowlist of feed indexes. An unknown path must stay accessible. Add both feed and direct-link cases to the routing tests when changing this file.
- [entrypoints/feed.content](entrypoints/feed.content) runs at document start. It adds root markers for CSS, observes dynamic navigation and cleans up old work with an abort signal. A feed route can turn into a direct message or post without a page reload.
- [lib/posts.ts](lib/posts.ts) extracts stable keys, short text, external links and safe permalinks. Keep site-specific markup here. Update pre-paint selectors in the content stylesheet in the same change. Treat all site text as untrusted.
- [lib/meter.ts](lib/meter.ts) uses intersection events to process visible cards in batches. It checks recycled nodes before applying results. [lib/notice.ts](lib/notice.ts) supplies isolated block and end screens.
- [lib/policy.ts](lib/policy.ts) contains settings, literal filters, link normalization and pure daily admission logic. [lib/model.ts](lib/model.ts) handles optional built-in AI. Preserve the deterministic fallback. [lib/cloud.ts](lib/cloud.ts) runs in the background and rechecks consent, the current mode and the limit. [lib/haiku.ts](lib/haiku.ts) owns the shared prompt, labels and session-key transport. Keep the model ID, API version, request limits and response schema consistent with [native/Protocol.swift](native/Protocol.swift).
- [lib/keychain.ts](lib/keychain.ts) and [native/Host.swift](native/Host.swift) exchange one length-prefixed JSON request and reply per process. The host checks browser signatures and the browsers enforce extension ID allowlists. The only operations are status, interactive setup, replacement, confirmed deletion and classification. Keep key entry in the secure Mac dialog. Never add a key export operation or put keys in content scripts, browser local storage, build variables, preferences, logs or test fixtures. The helper uses a fixed Anthropic endpoint, rejects redirects and returns only typed labels or status codes.
- [scripts/keychain.mjs](scripts/keychain.mjs) builds and registers the per-user helper. It skips recompilation when the Swift sources and installed binary match. A changed local binary may require renewed Keychain approval. The optional helper is shared by browsers. All non-credential state currently remains per browser profile.
- [entrypoints/background.ts](entrypoints/background.ts) serializes ledger and history updates. Keep the read/check/write sequence together. [lib/review.ts](lib/review.ts) bounds and expires the review records.
- [entrypoints/popup](entrypoints/popup) contains the compact daily overview. [entrypoints/options](entrypoints/options) contains the full settings form, keyword tester and delayed review. [ui](ui) shares presentation between them.

## Before publishing

Run the checks in the README and test the public build without any local preferences. Test one actual site if available. Use a disposable profile for extension tests. Never push personal defaults, local builds, website captures, browser profile data or credentials. Public examples should be synthetic.

When updating a selector, cover one matching page, an individual post, a messaging or login route if applicable, and in-page navigation between them. Check that the last allowance slot cannot be spent twice and that hiding a card also hides the metadata that belongs to it. Check native navigation and login controls after blocking a feed.

The DOM fixtures are regression tests. They cannot establish compatibility with every signed-in variation of a website. Keep the review delay intentional. A visible tab and a second action are part of the design.

## Updates

For a feed selector or UI change, run `pnpm check`, `pnpm test`, `pnpm test:e2e` and `pnpm build:firefox`. Reload the unpacked extension and refresh existing tabs. There is no need to change the helper for normal extension-only fixes.

After editing Swift, run `pnpm test:keychain`, `pnpm keychain:install` and `pnpm test:keychain:browsers` on macOS. Helper upgrades are independent of browser store updates. Keep the protocol backward-compatible, and preserve the session and keyword options for users who haven’t installed the helper.

For a candidate release, use `pnpm zip` and `pnpm zip:firefox`. Check the packaged manifests, extension JS and Firefox sources ZIP for private files and values. Release artifacts use generic settings. Keep a separate unpacked test installation for immediate validation. No store upload is part of the build scripts. A future Chrome Web Store install will have its own ID, browser settings and native host registration. Plan for preference migration before switching.
