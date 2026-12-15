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

By default, the four filtered sites share 20 posts per local calendar day. You can set separate limits. Each browser profile has its own local count. A card counts when it comes into view on the active page and passes your filters. Several posts can fit on one screen. Scrolling past one quickly can still count. Repeated post IDs are free. Sift can also skip repeated external links when the site supplies a usable URL.

After the final slot, the current selection stays readable and subsequent feed visits show the end screen. A direct post or message always bypasses the allowance. Original mode opts that site out of Sift entirely. There is also a stop after 60 distinct exclusions on a page so a very selective rule cannot keep consuming lazy-loaded posts indefinitely.

### Filters

- Enter comma-separated or newline-separated words and phrases. An empty topic list accepts all topics. Sift matches whole phrases literally, ignoring capitalization. Mutes and common engagement-bait patterns take priority. Try the keyword tester without saving anything.
- Optionally accept Cyrillic captions. This is a script heuristic and can include several languages. Sift reads available post text, titles and captions. It does not transcribe audio, inspect images or read linked articles.
- On devices with the [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api), you can set up the browser model in settings. This can involve a large initial download. When enabled it evaluates written preferences in place of keyword inclusion. Manual exclusions still apply. If the model is unavailable, times out or returns an invalid response, keyword filtering takes over. Firefox can use the keyword rules independently.
- **Filter review** is near the bottom of settings. Press **Review hidden posts**, keep the tab visible for 12 seconds, then choose **Open today’s review**. It shows five excerpts at a time, with reasons and original links when available. Choose **Test with my filters** to move an excerpt into the keyword tester. The tester never calls an AI service. Clear review history or disable it at any time.

### Optional Claude Haiku

The default is **Keywords only**. To enable the paid classifier on either browser, open **Filters and limits**, find **Reading preferences**, select **Claude Haiku 5.5**, and enter your [Anthropic API key](https://platform.claude.com/settings/keys) and reading preferences. Save and grant the optional browser permission. Only enable this if you are comfortable sending excerpts to Anthropic, including text from signed-in or restricted feeds.

The extension sends up to eight excerpts per request to the [Anthropic Messages API](https://platform.claude.com/docs/en/api/messages/create), using the [Haiku 5.5 model](https://platform.claude.com/docs/en/models/haiku-5-5/overview). Excerpts can contain names, article domains, links and other personal information. The written preferences go with each request. The API key is used for authentication. There is no Sift server. Direct messages, Instagram, review history, browser cookies, images and full page HTML are excluded. Your API plan, provider terms and [pricing](https://platform.claude.com/docs/en/about-claude/pricing) apply. The post allowance limits what you see. More posts may be evaluated and billed to find those matches.

Keys stay in [browser session storage](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/storage/session). Re-enter the key in each browser after restarting it. Choose **Forget key and disconnect** to revoke access, or switch back to keywords and save. Sift uses keyword filtering if the key, permission or service is unavailable. The extension cannot guarantee that a model will correctly distinguish reliable reporting from hype. Avoid putting secrets in preference text.

### Privacy and limits

With cloud classification off, all filtering happens locally. The extension uses browser local storage. Today’s count stores truncated SHA-256 digests of post identifiers and external links. Optional local review stores up to 100 filtered excerpts of up to 480 characters, reasons and reconstructed post links. Older days are excluded from review and cleared at background startup, day rollover or the next relevant write. No messages, blocked Instagram items or entire timelines are collected for review. There is no telemetry.

This is a desktop web extension. Feed markup varies with website experiments, language and login state. A site change can make cards escape detection. Report the site, route pattern, browser and a sanitized example of the post container. Keep private messages, login cookies and personal content out of issue reports.

## Development

- `pnpm dev` or `pnpm dev:firefox` starts WXT development mode.
- `pnpm check` generates WXT types and checks TypeScript.
- `pnpm test` exercises the policy, URL routing, history and model response validation.
- `pnpm exec playwright install chromium` sets up the Chromium test browser if needed. `pnpm test:e2e` builds the real Chrome extension and runs local website fixtures in a temporary profile.
- `pnpm build:firefox && node scripts/firefox-smoke.mjs` temporarily installs the build into a fresh Firefox profile and checks the public Hacker News site. Set `FIREFOX_BIN` to a custom executable if needed. The test requires internet access.
- `pnpm format` formats source files. `node scripts/icons.mjs` regenerates PNGs from the vector mark.

For a personal build you can put a partial settings object in `preferences.local.json` at the project root. See `Settings` in [lib/policy.ts](lib/policy.ts). It is ignored by Git but **compiled into your local extension**. Use only non-secret preferences. Rebuild and use **Restore starting preferences** then **Save changes** to apply new defaults to a previously configured profile. Only distribute builds made from a clean checkout without this file.

See [CONTRIBUTING.md](CONTRIBUTING.md) for a map of the code and testing guidance.
