# Sift privacy policy

Effective December 21, 2026. This policy covers Sift – Daily Feed Limits for Chrome and Firefox and its optional Sift Mac helper.

## What Sift reads

Sift runs on supported pages of X (Twitter), Reddit, Hacker News, LinkedIn and Instagram. It checks the current URL to distinguish feed pages from individual posts, messages and other destinations. On supported feeds it reads available post identifiers, text, author names, captions, titles and links to apply your filters, suppress duplicates and count posts. It hides Instagram feed indexes without classifying Instagram posts. Sift does not read your browser history, scrape message inboxes, follow links to read articles or transcribe videos.

## Reading list

When you open the popup, Sift uses temporary access to the active tab to match its URL against your reading list and offer to save the page with its title. The right-click command uses the selected link. Sift saves only articles you add or import. Your list includes full URLs, titles, optional notes, dates and reading status. Links can contain private information. Check them before saving or sharing exports.

Sift displays up to three suggestions, including notes, in a closed panel on blocked feeds and when you reach your allowance. Opening an article from Sift visits the original site and records that you started it. Sift does not monitor how far you scroll through an article, prefetch articles or send the list to an AI service. Articles persist until removed. Use **Reading list** to edit or delete individual entries, or export the list to a JSON file that you control.

## What stays on your device

By default, Sift filters locally. Your browser stores your reading list, preferences, settings and a daily record of hashed post identifiers and links. If filter review is enabled, Sift stores up to 100 hidden excerpts of up to 480 characters, along with reasons and available post links. These can contain personal information or content from signed-in feeds. Review can be disabled or cleared in settings.

Optional Mac sync uses a separate helper and a local SQLite database shared by connected profiles on your macOS account. The database holds your reading list (including URLs and notes), filtering settings, reading preferences, daily count records, optional review entries, and up to 400 classification hashes and results. The database has user-only file permissions and is not separately encrypted. Browser permissions, AI provider selection and key access remain per profile. No Sift cloud account is used.

Daily records expire at local midnight and are removed on the next applicable use. Preferences remain until changed or removed. Disconnecting sync leaves the shared data on your Mac. To erase it, first disconnect all browsers, then remove the sync.sqlite3 database and any sidecar files in the Sift folder under your user Library’s Application Support folder. Uninstalling the extension removes its browser-local storage. It does not remove the Mac helper, shared database or Keychain entry.

## Optional AI features

Chrome’s on-device model can evaluate text locally on supported devices. Chrome may download model files. Sift does not send your posts to an external AI service in this mode.

If you explicitly enable Claude Haiku, Sift sends your written reading preferences and batches of up to eight feed excerpts to Anthropic’s Messages API for classification. Each excerpt may contain up to 2,000 characters, including names, handles, personal information and links. This may include content from private or restricted feeds you are authorized to view. Anthropic receives your API key for authentication and normal connection information such as your IP address. Sift does not send browser cookies, private messages, review history, images or whole pages. Anthropic processes the requests under your API account terms and its [privacy policy](https://www.anthropic.com/legal/privacy). API charges may apply.

With session storage, the key is held in browser memory and cleared on browser restart or extension reload. If you choose macOS Keychain, a native secure field collects the key and the helper makes the request directly to Anthropic. The extension receives classification labels or status information. The key stays in Keychain until replaced or deleted. You can turn off cloud classification, disconnect the browser, remove the shared key in Sift settings, or revoke it with Anthropic.

## Use and sharing

Sift has no developer-operated data collection server, advertising, analytics or tracking. Data is used only to provide the filtering, limits, review and optional features you choose. We do not sell user data, use it for advertising or credit decisions, or transfer it for purposes unrelated to Sift’s single purpose. Sift’s use and transfer of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data), including its Limited Use requirements.

## Contact

For questions, use the [Sift issue tracker](https://github.com/TasseDeCafe/sift/issues). Issues are public. Do not include API keys, private feed content, profile data or credentials. Policy updates will be posted here with a revised effective date.
