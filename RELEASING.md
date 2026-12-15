# Releasing Sift

From a clean checkout of main with the changes committed, run `pnpm release:extension`. Review the version, commit and destinations, then confirm. The command publishes the tested commit and version tag together and requests review in each store. Chrome retains its existing **private** distribution. Firefox uses the **listed** channel. Store approval and automatic updates happen later.

If the package version is newer than the latest release tag, the command uses it. Otherwise it increments the patch version. The version is stamped into the clean build and reviewer sources only. A specific version also works, for example `pnpm release:extension 0.5.0`.

## Where to check the listings

- [Chrome developer dashboard](https://chrome.google.com/webstore/devconsole/136c3cd8-26ff-4dd6-a225-92fe45292697/fjgeeegfiekbeaohhogbehdfaopkimpe/edit/status) and [private install link](https://chromewebstore.google.com/detail/fjgeeegfiekbeaohhogbehdfaopkimpe). Use a trusted tester account. The tester list applies across this publisher's private items.
- [Firefox Developer Hub](https://addons.mozilla.org/en-US/developers/addon/sift-daily-feed-limits/versions) and [public install link](https://addons.mozilla.org/en-US/firefox/addon/sift-daily-feed-limits/).

The initial submissions were version 0.4.0. Install links may be unavailable until the first approval. To move from a local build, enable Mac sync first, then disable the unpacked copy and install the store version. Connect sync and explicitly enable the desired AI mode in the store installation. The Keychain item can be reused.

## Local setup

Use Node 24 or 26, pnpm 12.4.1, Git, tar and unzip. Install dependencies with `pnpm install --frozen-lockfile`. For browser tests, run `pnpm exec playwright install chromium` once. Use a Mac with the Swift compiler to include native database tests.

The release command runs locally. No new Doppler project, build credentials, repository secrets or CI write token are needed. The publishing account needs rights to both Sift listings. The command reads the following account credentials only at submission or status time.

- Chrome uses `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET` and `CHROME_REFRESH_TOKEN`.
- Firefox uses `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`.

Use an authenticated Doppler CLI and a per-user configuration at `~/.config/sift/release.json`. Set `dopplerDirectory` to an absolute directory with the correct CLI login scope, and set `project` and `config` to the existing publishing configuration. Keep all credential values out of this file and the repository. The command also supports an existing account environment. Store item IDs are pinned in [ids.mjs](scripts/release/ids.mjs). An extension ID from Doppler is never used.

## Checks and recovery

- `pnpm release:extension --status` checks the existing listings without uploading a package.
- `pnpm release:extension --dry-run` builds and tests the committed revision without using publisher credentials, pushing a tag or submitting a build.
- `pnpm release:extension 0.5.0 --resubmit=firefox` rebuilds the exact tag for a failed store. Choose `chrome` or `both` as appropriate. Check status first. A version already received by a store needs inspection before another upload. A missing reviewer source archive can be attached in the Mozilla dashboard.
- `--confirm` is the noninteractive equivalent of approving the live release. Use it only for an authorized release.
- The initial Chrome listing, visibility and privacy declarations are managed in the Chrome Web Store dashboard. The initial Firefox submission includes the metadata in [store](store). Update listings, privacy disclosures, reviewer notes or screenshots when the product changes. Regenerate screenshots with `pnpm zip && pnpm store:screenshots` in a clean checkout.

Packages are built in an isolated Git export. Personal settings and runtime credentials stay out of distribution. The Firefox source ZIP is submitted with the extension. Never submit the Mac helper as part of a browser package. Updates to the Swift code still require `pnpm keychain:install` on the Mac.
