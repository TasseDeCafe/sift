# Sift

A small WXT extension for Chrome and Firefox. Keep the native websites, set an end to the feed and open links that friends send you.

![Sift popup with feed controls](docs/popup.png)

## Install from source

Use Node 24 and pnpm. Run `pnpm install --frozen-lockfile`, then build for your browser.

- **Chrome** — Run `pnpm build`. Open `chrome://extensions`, enable Developer mode, select **Load unpacked** and choose `build/chrome-mv3`. [Chrome instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
- **Firefox** — Run `pnpm build:firefox`. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `build/firefox-mv2/manifest.json`. This installation lasts until Firefox restarts. A persistent installation on standard Firefox requires Mozilla signing. [Firefox instructions](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Your_first_WebExtension#installing)

Refresh existing tabs after installation. After editing the source, rebuild, reload the add-on and refresh the page. Pin Sift to see today’s allowance. No account or API key is needed for local filtering.

## How to use it

The popup lets you switch each site between **Filtered**, **Blocked** and **Original**. Instagram supports the latter two. Open **Filters and limits** to change the rules. Press **Save changes**. Changes apply to open feeds.

| Site        | Where Sift runs                                                | What stays available                                   |
| ----------- | -------------------------------------------------------------- | ------------------------------------------------------ |
| X / Twitter | Home, Explore indexes and Lists                                | Individual posts, profiles, search and messages        |
| Reddit      | Front page, listing sorts, communities and custom feeds        | Post discussions, shared links, search, chat and inbox |
| Hacker News | Front page, newest, best, Ask, Show, jobs and related listings | Stories and discussion pages                           |
| LinkedIn    | Main feed                                                      | Updates, profiles, direct links and messaging          |
| Instagram   | Home, Reels and Explore indexes, Following and Favorites       | Individual reels, posts, stories, profiles and Direct  |

Use native X Lists, Reddit custom feeds, follows and mutes to select your sources. Sift filters what each page delivers. It does not retrieve a complete timeline, reorder the site, replace the player, or change account preferences. A direct link keeps the site's own controls, including recommendations it may show on the detail page.

### Daily allowance

By default, the four filtered sites share 20 posts per local calendar day. You can set separate limits. Profiles start with independent counts. Connect profiles with **Sync on this Mac** to use one allowance across browsers. A card counts when it comes into view on the active page and passes your filters. Several posts can fit on one screen. Scrolling past one quickly can still count. Repeated post IDs are free. Sift can also skip repeated external links when the site supplies a usable URL.

Pin Sift to see the number of posts left today on its toolbar icon. For separate limits, the badge and popup show the combined remaining allowance of filtered sites. The badge shows **0** at the limit, **!** if Mac sync is unavailable, and disappears when no sites are metered.

**Reddit** waits briefly for scrolling to settle in a focused tab. By default, only the first three new matching Reddit posts of the day appear automatically. Select **Show up to 3 more** to continue in that listing. Reloading, navigating to another listing or using Never Ending Reddit does not grant another automatic group. Earlier posts can still appear for free while you have daily allowance left. Change **Filters and limits → Pause Reddit after** to 1, 2, 3, 5 or 10 posts, or **No pauses**. This preference stays in this browser. The daily limit still applies.

After the final slot, the current selection stays readable and subsequent feed visits show the end screen. A direct post or message always bypasses the allowance. Original mode opts that site out of Sift entirely. There is also a stop after 60 distinct exclusions on a page so a very selective rule cannot keep consuming lazy-loaded posts indefinitely.

### Reading list

On an article, open Sift and choose **Save for later**, or right-click a link and choose **Save link to Sift**. Open **Reading list** in the popup to search, edit titles and notes, or remove articles with the pencil button. A saved page also has **Mark as read** and a pencil in the popup.

After your last post or on any blocked feed, including Instagram, Sift suggests up to three saved articles. The same daily selection appears across sites. It mixes older and newer saves and can bring back something you started. Opening a suggestion opens the original site in a new tab and marks the article **Reading**. **Mark as read** takes it out of suggestions until you choose **Mark unread**. **Maybe later** hides it until local midnight. You can restore it sooner from **Snoozed**. Reading never changes the feed allowance. If nothing is available, the usual end screen stays in place.

Use **Reading list → Add articles** to paste one HTTP or HTTPS link per line, optionally followed by a space and a note. You can also import a text file or a Sift JSON export. Existing entries keep their notes and status. Sift skips feed indexes and strips common tracking parameters. For unopened links Sift uses available link text or a title derived from the URL. It never fetches article contents. **Export** downloads all titles, URLs, notes, timestamps and reading states as JSON. The list is limited to 512 KiB of compact JSON so it fits in a Mac helper message.

### Sync on this Mac

Google Chrome, Firefox and Firefox Developer Edition can share one set of rules, allowance, reading list, classification cache and filter review on a single macOS user account. Sync is optional and needs no cloud account or API key.

1. With the Xcode command line tools installed, run `pnpm build:both` and `pnpm keychain:install` from the project root. If you installed an earlier helper, run the installer again to add reading list sync and coordinate Reddit pauses. Reload both browser extensions and refresh open feed tabs.
2. Start in the browser with the settings you want to keep. Open **Filters and limits → Sync on this Mac → Connect this browser**. Allow communication with the Mac helper.
3. Connect the other browser the same way. The first connection creates the shared rules. Later connections adopt them and merge today’s existing usage and eligible review entries. The same post ID on the same site counts once. Connecting merges local articles into the shared list. For duplicates the existing shared copy wins. If the combined usage already meets the limit, the feeds close for the rest of the day. Shared links still open.

The Mac checks the remaining allowance before revealing each new batch, even when both browsers are open. The badge refreshes when the browser regains focus. Active feeds and settings pages refresh on focus and about every ten seconds. **Sync now** requests a fresh copy immediately. The popup shows **Shared on this Mac** when linked.

Changes to site modes, limits, topics, muted phrases, reading preferences and filter switches apply to linked profiles. The same model and reading instructions can reuse cached decisions across browsers. Each profile chooses its own AI provider, permissions and key access. Connecting a browser does not turn on cloud classification. Review still requires the 12-second pause. Clearing or disabling review clears the shared history.

If the helper is unavailable, filtered feeds pause and retry. Direct links and messages still work. **Disconnect sync** keeps the last known rules, count and reading list in this browser, and leaves shared history in the Mac database. Disconnecting sync and disconnecting Keychain are separate actions.

### Filters

- Enter comma-separated or newline-separated words and phrases. An empty topic list accepts all topics. Sift matches whole phrases literally, ignoring capitalization. Mutes and common engagement-bait patterns take priority. Try the keyword tester without saving anything.
- Optionally accept Cyrillic captions. This is a script heuristic and can include several languages. Sift reads available post text, titles and captions. It does not transcribe audio, inspect images or read linked articles.
- On devices with the [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api), you can set up the browser model in settings. This can involve a large initial download. When enabled it evaluates written preferences in place of keyword inclusion. Manual exclusions still apply. If the model is unavailable, times out or returns an invalid response, keyword filtering takes over. Firefox can use the keyword rules independently.
- **Filter review** is near the bottom of settings. Press **Review hidden posts**, keep the tab visible for 12 seconds, then choose **Open today’s review**. It shows five excerpts at a time, with reasons and original links when available. Choose **Test with my filters** to move an excerpt into the keyword tester. The tester never calls an AI service. Clear review history or disable it at any time.

### Optional Claude Haiku

The default is **Keywords only**. To enable the paid classifier, open **Filters and limits → Reading preferences** and select **Claude Haiku 5.5**. Enter your preferences and choose how to store your [Anthropic API key](https://platform.claude.com/settings/keys).

- **This browser session** keeps the key in [browser session storage](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/storage/session). Enter it again after restarting or reloading. The extension requests access to the Anthropic API. **Forget key and disconnect** clears this browser’s key.
- **macOS Keychain** uses a separate helper shared by Google Chrome, Firefox and Firefox Developer Edition on the same Mac user account. The extension requests Native Messaging permission. The native helper collects the key in a secure password field and sends requests to Anthropic. It returns decisions and status information to the extension. The key stays out of the browser. Keychain and sync can be enabled independently.

**What leaves your Mac** — Haiku receives your written preferences and up to eight excerpts per request. Excerpts can contain names, article domains, links and other personal information from signed-in or restricted feeds. The API key authenticates requests. There is no Sift server. Direct messages, Instagram, review history, browser cookies, images and full page HTML are excluded. Your API plan, provider terms and [pricing](https://platform.claude.com/docs/en/about-claude/pricing) apply. The post allowance limits what you see. More posts may be evaluated and billed to find those matches. Keyword rules take over if the key, permission, helper or service is unavailable.

#### Set up Keychain

1. Install the Xcode command line tools if needed. From the project root, run `pnpm build:both` and then `pnpm keychain:install` once. The installer uses your macOS account and needs no administrator privileges. It registers the store and local Chrome IDs and the Firefox ID in the manifest.
2. Reload Sift in the browser after updating its build. In **Reading preferences**, choose **Claude Haiku 5.5 → API key storage → macOS Keychain** and click **Save and connect Keychain**. Approve the browser permission, then enter your key in the native Mac dialog. An earlier session key is never copied automatically.
3. Enable Keychain in the other browser the same way. An existing item is reused. **Replace key** affects both browsers. **Disconnect this browser** removes that browser’s access. **Delete from Keychain** asks for confirmation and removes the shared local item. To revoke the actual API key, use Anthropic’s dashboard.

The helper lives in `~/Library/Application Support/Sift` and runs only on demand. The browser registrations are named `app.sift.keychain.json` in the user-level [Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) and [Firefox](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_manifests) native messaging directories. If you move the checkout, rerun the installer. The installer registers the Chrome Web Store ID and, when available, your local Chrome build ID. If moving to a store installation, rerun `pnpm keychain:install` once. Disable the unpacked copy before using the store copy to avoid duplicate filtering. Connect the new installation to Mac sync to import the shared rules. Enable AI access separately in each profile. Firefox uses the same fixed add-on ID.

Run `pnpm keychain:uninstall` to remove Sift’s helper and its registrations. This leaves the Keychain item and sync database intact. To remove the item too, use Sift’s delete control first or find **Sift — Anthropic API key** in Keychain Access.

### Privacy and limits

With cloud classification off, all filtering happens locally. The extension uses browser local storage. Connected profiles also use `~/Library/Application Support/Sift/sync.sqlite3`, a local SQLite file with macOS user-only permissions. The database is not separately encrypted. It contains rules, saved articles with full URLs and notes, post and link hashes, up to 400 classification hashes and labels, and optional review excerpts. It never contains an API key. The helper expires the daily records on the first operation of the next local day. Today’s count stores truncated SHA-256 digests of post identifiers and external links. Optional local review stores up to 100 filtered excerpts of up to 480 characters, reasons and reconstructed post links. Older days are excluded from review and cleared at background startup, day rollover or the next relevant write. No messages, blocked Instagram items or entire timelines are collected for review. There is no telemetry.

This is a desktop web extension. Feed markup varies with website experiments, language and login state. A site change can make cards escape detection. Report the site, route pattern, browser and a sanitized example of the post container. Keep private messages, login cookies and personal content out of issue reports.

## Development

- `pnpm dev` or `pnpm dev:firefox` starts WXT development mode.
- `pnpm build:both` rebuilds the two local extensions in place. `pnpm zip` and `pnpm zip:firefox` produce generic production packages in separate output directories.
- `pnpm test:sync:browsers` rebuilds both targets and checks sharing in disposable Chrome and Firefox profiles with a temporary sync-only helper and database. It creates a uniquely named Firefox native messaging registration for the test and removes it on exit.
- `pnpm test:keychain` uses a disposable Keychain item across two processes on macOS, then deletes it. After installing the helper and building both targets, `pnpm test:keychain:browsers` checks the native connection in fresh browser profiles. These tests make no Anthropic requests.
- `pnpm check` generates WXT types and checks TypeScript.
- `pnpm test` exercises the policy, URL routing, history and model response validation. On macOS it also tests the Swift store in concurrent processes, including races for the last slot and reuse of AI classifications.
- `pnpm exec playwright install chromium` sets up the Chromium test browser if needed. `pnpm test:e2e` builds the real Chrome extension and runs local website fixtures in a temporary profile.
- `pnpm build:firefox && node scripts/firefox-smoke.mjs` temporarily installs the build into a fresh Firefox profile and checks the public Hacker News site. Set `FIREFOX_BIN` to a custom executable if needed. The test requires internet access.
- `pnpm format` formats source files. `node scripts/icons.mjs` regenerates PNGs from the vector mark.

For a personal build you can put a partial settings object in `preferences.local.json` at the project root. See `Settings` in [lib/policy.ts](lib/policy.ts). It is ignored by Git but **compiled into your local extension**. Use only non-secret preferences. Rebuild and use **Restore starting preferences** then **Save changes** to apply new defaults to a previously configured profile. Packaging excludes this file from the source ZIP and compiled defaults. Always verify distribution artifacts in a clean checkout.

See [CONTRIBUTING.md](CONTRIBUTING.md) for a map of the code, testing guidance and update notes.

## Privacy and license

Read the [privacy policy](PRIVACY.md) for data use, retention and deletion options. Sift’s source code is subject to the [Mozilla Public License, version 2.0](LICENSE). Third-party fonts and libraries retain their own licenses in [public/licenses](public/licenses).

Maintainers can use [the release guide](RELEASING.md) to submit a version to both browser stores.
