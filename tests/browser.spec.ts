import { chromium, test, expect, type BrowserContext, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { defaults, type Settings } from '../lib/policy';

declare const chrome: typeof import('wxt/browser').browser;
let context: BrowserContext;
let options: Page;
let origin: string;
const path = resolve('build/chrome-mv3');
test.beforeAll(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + path, '--load-extension=' + path],
  });
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  origin = 'chrome-extension://' + worker.url().split('/')[2];
  options = await context.newPage();
  await options.goto(origin + '/options.html');
  await expect(options.locator('h1')).toBeVisible();
});
test.afterAll(async () => {
  await context?.close();
});
async function reset(patch: Partial<Settings> = {}) {
  await options.evaluate(
    async (settings) => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ settings });
    },
    { ...defaults, ...patch },
  );
}
async function pageAt(url: string, html: string) {
  const page = await context.newPage();
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset=utf-8><body>' + html + '</body>',
    }),
  );
  await page.goto(url);
  return page;
}
const row = (id: number, title: string) =>
  '<tr class="athing" id="' +
  id +
  '"><td><span class="titleline"><a href="https://example.com/' +
  id +
  '">' +
  title +
  '</a></span></td></tr><tr><td class="subtext">comments</td></tr><tr class="spacer"></tr>';
const stories =
  '<table><tr id="bigbox"><td><table>' +
  row(1, 'ignored') +
  row(2, 'Two') +
  row(3, 'Three') +
  row(4, 'Four') +
  '</table></td></tr></table>';
const tweet = (i: number, text: string) =>
  '<article data-testid="tweet"><a href="/abc/status/' +
  i +
  '"><time>now</time></a><p data-testid="tweetText">' +
  text +
  '</p></article>';

test('popup and options persist controls, including topic rules', async () => {
  await reset();
  await options.setViewportSize({ width: 1180, height: 940 });
  await options.getByLabel('Posts per day').fill('13');
  await options.getByLabel('Muted phrases').fill('ignored');
  await options.getByRole('button', { name: 'Save changes' }).click();
  await expect(options.getByText('Saved', { exact: true })).toBeVisible();
  await options.reload();
  await expect(options.getByLabel('Muted phrases')).toHaveValue('ignored');
  await options.evaluate(() => scrollTo(0, 0));
  await options.screenshot({ path: 'test-results/preferences.png' });
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 380, height: 600 });
  await popup.goto(origin + '/popup.html');
  await expect(popup.locator('.number')).toContainText('13');
  await popup.evaluate(() => document.fonts.ready);
  await popup.screenshot({ path: 'test-results/popup.png' });
  expect(await popup.locator('body').evaluate((el) => el.scrollHeight)).toBeLessThanOrEqual(600);
  await popup.getByLabel('Reddit feed').selectOption('block');
  await expect(options.getByLabel('Reddit feed')).toHaveValue('block');
  await popup.close();
});

test('save from popup, manage notes and read state, export and re-import', async () => {
  await reset();
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 380, height: 600 });
  await popup.addInitScript(() => {
    chrome.tabs.query = async () =>
      [
        { url: 'https://example.org/forest?utm_source=feed', title: 'A walk in the forest' },
      ] as import('wxt/browser').Browser.tabs.Tab[];
  });
  await popup.goto(origin + '/popup.html');
  await popup.getByText('Save for later').click();
  await expect(popup.getByText('Mark as read')).toBeVisible();
  expect(await popup.locator('body').evaluate((el) => el.scrollHeight)).toBeLessThanOrEqual(600);
  await popup.screenshot({ path: 'test-results/popup-saved.png' });
  const next = context.waitForEvent('page');
  await popup.getByRole('button', { name: 'Edit saved article and note' }).click();
  const reading = await next;
  await reading.getByLabel('Personal note').fill('Remember the map.');
  await reading.getByText('Save changes').click();
  await expect(reading.getByText('Remember the map.')).toBeVisible();
  await popup.getByText('Mark as read').click();
  await expect(reading.getByText('Mark unread')).toBeVisible();
  await reading.getByText('Mark unread').click();
  await expect(popup.getByText('Mark as read')).toBeVisible();
  await reading.getByText('Add articles').click();
  await reading
    .getByLabel('Links', { exact: true })
    .fill(
      'https://example.org/forest\nhttps://books.example.org/why-the-sky-is-blue\nhttps://math.example.org/solving-an-old-puzzle Revisit the diagrams\nhttps://www.example.net/a-long-history-of-clocks',
    );
  await reading.getByText('Add to reading list').click();
  await expect(reading.getByRole('status')).toContainText('3 articles added. 1 already saved.');
  await expect(reading.locator('article')).toHaveCount(4);
  await reading.getByLabel('Dismiss').click();
  await reading.getByLabel('Search articles').fill('diagram');
  await expect(reading.locator('article')).toHaveCount(1);
  await reading.getByLabel('Search articles').fill('');
  await reading.evaluate(() => document.fonts.ready);
  await reading.screenshot({ path: 'test-results/reading.png' });
  await reading.setViewportSize({ width: 375, height: 720 });
  expect(await reading.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  const downloading = reading.waitForEvent('download');
  await reading.getByText('Export').click();
  const file = await downloading;
  await reading.getByLabel('Edit or remove').first().click();
  await reading.getByText('Remove', { exact: true }).click();
  await reading.getByText('Remove article', { exact: true }).click();
  await expect(reading.locator('article')).toHaveCount(3);
  await reading.getByText('Add articles').click();
  await reading.locator('input[type=file]').setInputFiles(await file.path());
  await reading.getByText('Add to reading list').click();
  await expect(reading.locator('article')).toHaveCount(4);
  await reading.close();
  await popup.close();
});

// The host page can't walk Sift's closed shadow tree. Use the browser's
// accessibility tree to locate its controls and send real pointer clicks.
async function controls(page: Page) {
  const session = await context.newCDPSession(page);
  const buttons = async () =>
    (await session.send('Accessibility.getFullAXTree')).nodes.filter(
      (node) => node.role?.value === 'button',
    );
  return {
    titles: async () =>
      (await buttons())
        .map((node) => node.name?.value as string)
        .filter((label) => label?.match(/solar system|living in|night sky/i)),
    click: async (name: string) => {
      await page.bringToFront();
      const backendNodeId = (await buttons()).find(
        (node) => node.name?.value === name,
      )?.backendDOMNodeId;
      expect(backendNodeId).toBeTruthy();
      await session.send('DOM.scrollIntoViewIfNeeded', { backendNodeId });
      const {
        model: { border },
      } = await session.send('DOM.getBoxModel', { backendNodeId });
      await page.mouse.click((border[0]! + border[4]!) / 2, (border[1]! + border[5]!) / 2);
    },
  };
}

const oldPost = (id: number, title = 'Story ' + id) =>
  '<div class="thing link" id="thing_t3_' +
  id +
  '" data-fullname="t3_' +
  id +
  '"><a class="title" href="https://example.test/' +
  id +
  '">' +
  title +
  '</a></div>';
const loader =
  '<div id="progressIndicator" class="neverEndingReddit">Load more <a id="NERStaticLink" href="/r/news/best/?count=25&after=t3_25">or open next page</a></div>';
const badge = () => options.evaluate(() => chrome.action.getBadgeText({}));
const used = () =>
  options.evaluate(
    async () =>
      ((await chrome.storage.local.get('ledger')).ledger as { seen: unknown[] } | undefined)?.seen
        .length ?? 0,
  );

test('Reddit pauses dense listings and RES pages, and only a click releases the next group', async () => {
  await reset({ limit: 7, exclude: 'skip' });
  const page = await pageAt(
    'https://old.reddit.com/r/news/',
    '<div id="siteTable" class="sitetable linklisting">' +
      oldPost(1) +
      oldPost(2, 'Skip') +
      loader +
      '</div>',
  );
  const shown = page.locator('[data-sift-post=show]');
  await expect(shown).toHaveCount(1);
  await expect(page.locator('#NERStaticLink')).toBeVisible();
  const extra =
    '<div class="NERPageMarker"><a href="?count=25&after=t3_2">Page 2</a></div><div>' +
    oldPost(3, 'Skip') +
    Array.from({ length: 12 }, (_, i) => oldPost(i + 4)).join('') +
    loader +
    '</div>';
  await page.evaluate((html) => {
    document.querySelector('#progressIndicator')!.remove();
    document.querySelector('#siteTable')!.insertAdjacentHTML('beforeend', html);
    history.replaceState(null, '', '#res:ner-page=2');
  }, extra);
  await expect(page.locator('#thing_t3_3')).toHaveAttribute('data-sift-post', 'hide');
  await expect(shown).toHaveCount(3);
  await expect(page.locator('html')).toHaveAttribute('data-sift-finished', 'pause');
  await expect(page.locator('#progressIndicator')).toBeHidden();
  await expect(page.locator('#NERStaticLink')).toBeHidden();
  await expect(page.locator('.NERPageMarker')).toBeHidden();
  await expect(page.locator('#thing_t3_6')).toBeHidden();
  await expect.poll(badge).toBe('4');
  await page.screenshot({ path: 'test-results/reddit-paused.png' });
  const panel = await controls(page);
  await panel.click('Show up to 3 more');
  await expect(shown).toHaveCount(6);
  await expect.poll(badge).toBe('1');
  await expect(page.locator('html')).toHaveAttribute('data-sift-finished', 'pause');
  await panel.click('Show next post');
  await expect(shown).toHaveCount(7);
  await expect(page.locator('html')).toHaveAttribute('data-sift-finished', 'end');
  await expect(page.locator('#NERStaticLink')).toBeHidden();
  await expect.poll(badge).toBe('0');
  await page.evaluate(
    (html) => document.body.insertAdjacentHTML('beforeend', html),
    '<div class="neverEndingReddit">Late loader</div><div class="nav-buttons">Next</div>',
  );
  await expect(page.getByText('Late loader')).toBeHidden();
  await expect(page.locator('.nav-buttons')).toBeHidden();
  await page.goto('https://old.reddit.com/r/news/best/?count=25&after=t3_25');
  await expect(page.locator('#siteTable')).toBeHidden();
  await expect(page.locator('#sift-notice')).toBeVisible();
  await page.evaluate(() => history.pushState(null, '', '/r/news/comments/25/story/'));
  await expect(page.locator('#NERStaticLink')).toBeVisible();
  await expect(page.locator('#sift-notice')).toHaveCount(0);
  await page.close();
});

test('Reddit pacing survives reload and pagination, and does not count the same card on old and new Reddit twice', async () => {
  await reset({ limit: 12 });
  await options.reload();
  await options.getByLabel('Pause Reddit after').selectOption('2');
  await options.getByText('Save changes').click();
  await expect(options.getByText('Saved', { exact: true })).toBeVisible();
  const posts = Array.from(
    { length: 12 },
    (_, i) =>
      '<shreddit-post style="display:block" id="t3_' +
      i +
      '" post-title="Post ' +
      i +
      '">Post ' +
      i +
      '</shreddit-post>',
  ).join('');
  const page = await pageAt(
    'https://www.reddit.com/',
    '<shreddit-feed>' + posts + '</shreddit-feed>',
  );
  await expect(page.locator('html')).toHaveAttribute('data-sift-finished', 'pause');
  await expect(page.locator('[data-sift-post=show]')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-sift-finished', 'pause');
  await expect(page.locator('[data-sift-post=show]')).toHaveCount(2);
  expect(await used()).toBe(2);
  const old = await pageAt(
    'https://old.reddit.com/?count=25&after=t3_25',
    '<div id="siteTable">' + oldPost(1) + oldPost(25) + loader + '</div>',
  );
  await expect(old.locator('html')).toHaveAttribute('data-sift-finished', 'pause');
  await expect(old.locator('#thing_t3_1')).toBeVisible();
  await expect(old.locator('#thing_t3_25')).toBeHidden();
  expect(await used()).toBe(2);
  await (await controls(old)).click('Show up to 2 more');
  await expect(old.locator('#thing_t3_25')).toBeVisible();
  expect(await used()).toBe(3);
  await expect(page.locator('[data-sift-post=show]')).toHaveCount(2);
  await old.close();
  await page.close();
});

test('Reddit ignores posts swept past during scrolling, unfinished shells and offscreen posts', async () => {
  await reset({ limit: 10 });
  const page = await pageAt(
    'https://old.reddit.com/',
    '<div id="siteTable">' +
      oldPost(9) +
      '<div style="height:1300px"></div><div class="thing link" data-fullname="t3_10"></div>' +
      oldPost(11) +
      '</div>',
  );
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.locator('#thing_t3_11')).toHaveAttribute('data-sift-post', 'show');
  await expect(page.locator('#thing_t3_9')).toHaveAttribute('data-sift-post', 'wait');
  expect(await used()).toBe(1);
  await page
    .locator('[data-fullname=t3_10]')
    .evaluate((el) => (el.innerHTML = '<a class="title">Now ready</a>'));
  await expect(page.locator('[data-fullname=t3_10]')).toHaveAttribute('data-sift-post', 'show');
  expect(await used()).toBe(2);
  await page.close();
});

test('toolbar badge matches shared and separate limits and clears when no feeds are metered', async () => {
  await reset({ limit: 14 });
  await expect.poll(badge).toBe('14');
  const alarm = await options.evaluate(() => chrome.alarms.get('sift-midnight'));
  expect(alarm?.scheduledTime).toBe(new Date().setHours(24, 0, 0, 0));
  const page = await pageAt('https://news.ycombinator.com/', stories);
  await expect.poll(badge).toBe('10');
  await page.close();
  await options.evaluate(() =>
    chrome.runtime.sendMessage({
      type: 'save',
      patch: {
        separate: true,
        modes: { x: 'block', linkedin: 'off' },
        limits: { hn: 2, reddit: 7 },
      },
    }),
  );
  await expect.poll(badge).toBe('7');
  await expect(options.locator('.number')).toContainText('7 / 9');
  await options.evaluate(() => chrome.storage.local.remove('ledger'));
  await expect.poll(badge).toBe('9');
  await options.evaluate(() =>
    chrome.runtime.sendMessage({ type: 'save', patch: { modes: { hn: 'off', reddit: 'block' } } }),
  );
  await expect.poll(badge).toBe('');
});

test('blocked Instagram and exhausted feeds share suggestions without changing usage', async () => {
  await reset({ limit: 1 });
  const reading = await context.newPage();
  await reading.goto(origin + '/reading.html');
  await reading.getByText('Add articles').click();
  await reading
    .getByLabel('Links', { exact: true })
    .fill(
      'https://books.example.test/the-solar-system Try out the interactive figures\nhttps://blog.example.test/living-in-the-alps\nhttps://example.test/understanding-the-night-sky',
    );
  await reading.getByText('Add to reading list').click();
  await expect(reading.locator('article')).toHaveCount(3);
  const instagram = await pageAt('https://www.instagram.com/', '<main>Videos</main>');
  const hn = await pageAt('https://news.ycombinator.com/', stories);
  await expect(hn.locator('[data-sift-post=show]')).toHaveCount(1);
  const x = await pageAt('https://x.com/home', '<main>More posts</main>');
  const igButtons = await controls(instagram),
    hnButtons = await controls(hn),
    xButtons = await controls(x);
  await expect.poll(igButtons.titles).toHaveLength(3);
  const picks = await igButtons.titles();
  await expect.poll(hnButtons.titles).toEqual(picks);
  await expect.poll(xButtons.titles).toEqual(picks);
  await instagram.screenshot({ path: 'test-results/instagram-reading.png', fullPage: true });
  await expect(instagram.locator('main')).toBeHidden();
  await context.route('https://*.example.test/**', (r) => r.fulfill({ body: 'An article' }));
  await context.route('https://example.test/**', (r) => r.fulfill({ body: 'An article' }));
  const next = context.waitForEvent('page');
  await igButtons.click('Read article ↗');
  const opened = await next;
  await opened.waitForURL(/example\.test\//);
  await opened.close();
  await expect(reading.locator('article .Reading')).toHaveCount(1);
  await igButtons.click('Maybe later');
  await expect.poll(xButtons.titles).toHaveLength(2);
  await expect(reading.locator('article .Snoozed')).toHaveCount(1);
  await xButtons.click('Mark as read');
  await expect.poll(igButtons.titles).toHaveLength(1);
  await expect(reading.locator('article .Read')).toHaveCount(1);
  await reading.getByLabel('Restore now').click();
  await expect.poll(igButtons.titles).toHaveLength(2);
  await hn.reload();
  await expect.poll(hnButtons.titles).toHaveLength(2);
  await expect(hn.locator('html')).toHaveAttribute('data-sift-block', 'hn');
  expect(
    await reading.evaluate(
      async () =>
        ((await chrome.storage.local.get('ledger')).ledger as { seen: unknown[] }).seen.length,
    ),
  ).toBe(1);
  await instagram.evaluate(() => history.pushState(null, '', '/direct/inbox/'));
  await expect(instagram.locator('#sift-notice')).toHaveCount(0);
  await Promise.all([instagram, hn, x, reading].map((p) => p.close()));
});

test('a saved article appears on blocked Reddit and LinkedIn but leaves permitted routes alone', async () => {
  await reset({ modes: { ...defaults.modes, reddit: 'block', linkedin: 'block' } });
  await options.evaluate(() =>
    chrome.runtime.sendMessage({
      type: 'reading',
      edit: {
        action: 'add',
        items: [{ url: 'https://example.test/article', title: 'One saved article' }],
      },
    }),
  );
  for (const [url, html, route] of [
    [
      'https://www.reddit.com/r/science/',
      '<shreddit-feed>Hidden</shreddit-feed>',
      '/r/science/comments/1/title/',
    ],
    ['https://www.linkedin.com/feed/', '<main>Hidden</main>', '/messaging/'],
  ] as const) {
    const page = await pageAt(url, html);
    const session = await context.newCDPSession(page);
    await expect
      .poll(async () =>
        (await session.send('Accessibility.getFullAXTree')).nodes.some(
          (node) => node.name?.value === 'One saved article',
        ),
      )
      .toBe(true);
    await page.evaluate((path) => history.pushState(null, '', path), route);
    await expect(page.locator('#sift-notice')).toHaveCount(0);
    await expect(page.getByText('Hidden')).toBeVisible();
    await page.close();
  }
  const x = await pageAt('https://x.com/home', '<main>' + tweet(7, 'Allowed') + '</main>');
  await expect(x.locator('article')).toHaveAttribute('data-sift-post', 'show');
  await expect(x.locator('#sift-notice')).toHaveCount(0);
  await x.close();
});

test('Instagram indexes are blocked while a shared reel and messages open on SPA navigation', async () => {
  await reset();
  const page = await pageAt('https://www.instagram.com/', '<nav>Inbox</nav><main>Videos</main>');
  await expect(page.locator('main')).toBeHidden();
  await expect(page.locator('#sift-notice')).toBeVisible();
  await expect(page.locator('nav')).toBeVisible();
  for (const url of [
    '/reel/1/?utm_medium=share',
    '/reels/',
    '/direct/inbox/',
    '/explore/',
    '/p/2/',
  ]) {
    await page.evaluate((path) => history.pushState(null, '', path), url);
    await expect(page.locator('main')).toBeVisible({
      visible: !['/explore/', '/reels/'].includes(url),
    });
  }
  await page.close();
});

test('a shared daily limit survives refresh and keeps HN metadata paired', async () => {
  await reset({ limit: 2, exclude: 'ignored' });
  const page = await pageAt('https://news.ycombinator.com/', stories);
  await expect(page.locator('[data-sift-post="show"]')).toHaveCount(2);
  await expect(page.locator('[id="1"] + tr')).toBeHidden();
  await expect(page.locator('[id="4"]')).toBeHidden();
  await expect(page.locator('#sift-notice')).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-sift-block', 'hn');
  await expect(page.locator('#sift-notice')).toBeVisible();
  await page.close();
  const x = await pageAt(
    'https://x.com/home',
    '<main data-testid="primaryColumn">' + tweet(11, 'Another') + '</main>',
  );
  await expect(x.locator('html')).toHaveAttribute('data-sift-block', 'x');
  await expect(x.locator('article')).toBeHidden();
  await x.evaluate(() => history.pushState(null, '', '/abc/status/11'));
  await expect(x.locator('article')).toBeVisible();
  await x.close();
});

// X's current web client uses a labelled wrapper inside an absolutely positioned row.
// Generated IDs do not identify the post and can be reused by the next render.
function xRow(index: number, id: number, text: string, attachment = '') {
  const prefix = 'label-' + index;
  return `<li data-index="${index}" style="position:absolute;top:0;transform:translateY(${index * 90}px);width:100%">
    <div role="article" data-navigation-stop tabindex="0" data-href="/writer/status/${id}" aria-labelledby="${prefix}-promoted ${prefix}-author ${prefix}-time ${prefix}-text ${prefix}-attachments ${prefix}-counts">
      <a aria-hidden="true" href="/writer/status/${id}"></a>
      <article role="none">
        <span id="${prefix}-author">Writer</span><a id="${prefix}-time" href="/writer/status/${id}">5m</a>
        <div dir="auto" lang="en"><span id="${prefix}-text">${text}</span></div>
        <div id="${prefix}-attachments">${attachment}</div><span id="${prefix}-counts">100 likes</span>
      </article>
    </div></li>`;
}

test('X Home filters labelled virtual rows and restores them on a direct post or chat', async () => {
  await reset({ include: 'oranges', exclude: 'ignored' });
  const page = await pageAt(
    'https://x.com/home',
    '<main><ul style="position:relative;height:1000px">' +
      xRow(0, 123, 'Ignored oranges') +
      xRow(1, 124, 'Fresh oranges', tweet(125, 'Ignored quote')) +
      xRow(2, 126, 'Apples') +
      '</ul><div role="dialog">' +
      xRow(3, 127, 'ignored dialog') +
      '</div></main>',
  );
  const cards = page.locator('main ul li > [role="article"]');
  await expect(cards.first()).toHaveAttribute('data-sift-post', 'hide');
  await expect(cards.nth(1)).toHaveAttribute('data-sift-post', 'show');
  await expect(cards.nth(1).locator('article[data-testid=tweet]')).toBeVisible();
  await expect(cards.nth(2)).toHaveAttribute('data-sift-post', 'hide');
  await expect(page.locator('li[data-index="0"]')).toHaveCSS('height', '1px');
  await expect(page.locator('[role="dialog"] [role="article"]')).toBeVisible();
  await expect(page.locator('[data-sift-post]')).toHaveCount(3);
  await expect
    .poll(() =>
      options.evaluate(async () => {
        const { review } = await chrome.storage.local.get('review');
        return (
          review as { items: { reason: string; url: string; text: string }[] } | undefined
        )?.items.map(({ reason, url, text }) => [reason, url, text]);
      }),
    )
    .toEqual([
      ['muted', 'https://x.com/i/status/123', 'Writer Ignored oranges'],
      ['off-topic', 'https://x.com/i/status/126', 'Writer Apples'],
    ]);
  for (const path of ['/writer/status/123', '/i/chat/1', '/messages/1']) {
    await page.evaluate((url) => history.pushState(null, '', url), path);
    await expect(cards.first()).toBeVisible();
    await expect(page.locator('[data-sift-post]')).toHaveCount(0);
  }
  await page.evaluate(() => history.pushState(null, '', '/home'));
  await expect(cards.first()).toHaveAttribute('data-sift-post', 'hide');
  await expect(cards.nth(1)).toHaveAttribute('data-sift-post', 'show');
  expect(
    await options.evaluate(
      async () =>
        ((await chrome.storage.local.get('ledger')).ledger as { seen: unknown[] }).seen.length,
    ),
  ).toBe(1);
  await page.close();
});

test('X only skips actual promoted labels and rechecks recycled cards before counting', async () => {
  await reset({ limit: 2 });
  const ad = xRow(0, 400, 'Fresh oranges').replace(
    '<article role="none">',
    '<article role="none"><a id="label-0-promoted">Anuncio</a>',
  );
  const page = await pageAt(
    'https://x.com/home',
    '<main><ul>' + ad + xRow(1, 401, 'Regular oranges') + '</ul></main>',
  );
  const card = page.locator('li[data-index="0"] > [role="article"]');
  await expect(card).toHaveAttribute('data-sift-post', 'hide');
  await expect(page.locator('li[data-index="1"] > [role="article"]')).toHaveAttribute(
    'data-sift-post',
    'show',
  );
  await expect
    .poll(() =>
      options.evaluate(async () => {
        const { review } = await chrome.storage.local.get('review');
        return (review as { items: { reason: string }[] } | undefined)?.items[0]?.reason;
      }),
    )
    .toBe('promoted');
  await card.evaluate((el) => {
    el.setAttribute('data-href', '/writer/status/402');
    el.querySelector('[id$="-promoted"]')?.remove();
  });
  await expect(card).toHaveAttribute('data-sift-post', 'show');
  await expect(page.locator('html')).toHaveAttribute('data-sift-finished', 'end');
  await page.close();
});

test('a recycled X card is checked again, and posts below the viewport do not spend a slot', async () => {
  await reset({ limit: 2, exclude: 'ignored' });
  const page = await pageAt(
    'https://x.com/home',
    '<main>' +
      tweet(1, 'Hello') +
      '<div style="height:1800px"></div>' +
      tweet(2, 'Other') +
      '</main>',
  );
  await expect(page.locator('article').first()).toHaveAttribute('data-sift-post', 'show');
  await expect(page.locator('article').last()).toHaveAttribute('data-sift-post', 'wait');
  await page
    .locator('article')
    .first()
    .evaluate((el) => {
      el.querySelector('p')!.textContent = 'Ignored';
      el.querySelector('a')!.href = '/someone/status/77';
    });
  await expect(page.locator('article').first()).toHaveAttribute('data-sift-post', 'hide');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.locator('article').last()).toHaveAttribute('data-sift-post', 'show');
  await page.close();
});
// X unmounts rows that leave the screen and measures each new one as it is inserted.
async function rebuild(page: Page, index: number, html: string) {
  return page.evaluate(
    async ({ index, html }) => {
      const list = document.querySelector('main ul')!;
      list.querySelector(`li[data-index="${index}"]`)?.remove();
      await new Promise(requestAnimationFrame);
      list.insertAdjacentHTML('beforeend', html);
      const row = list.querySelector<HTMLElement>(`li[data-index="${index}"]`)!;
      const height = row.offsetHeight;
      // Sift marks the row in the first frame. Look at the start of the next one,
      // well before a reply from the background.
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const card = row.querySelector<HTMLElement>(':scope > [role="article"]')!;
      return { height, state: card.dataset.siftPost };
    },
    { index, html },
  );
}

test('rebuilt X rows keep their verdict without a blank gap or another request', async () => {
  await reset({ exclude: 'ignored' });
  const good = xRow(0, 501, 'Fresh oranges');
  const bad = xRow(1, 502, 'Ignored oranges');
  const page = await pageAt('https://x.com/home', '<main><ul>' + good + bad + '</ul></main>');
  const card = (index: number) => page.locator(`li[data-index="${index}"] > [role="article"]`);
  await expect(card(0)).toHaveAttribute('data-sift-post', 'show');
  await expect(card(1)).toHaveAttribute('data-sift-post', 'hide');
  // A stalled background makes any repeated check visible.
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    const local = chrome.storage.local;
    const get = local.get.bind(local);
    Object.assign(globalThis, { restore: () => (local.get = get) });
    local.get = (async (...args: Parameters<typeof get>) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return get(...args);
    }) as typeof get;
  });
  try {
    expect((await rebuild(page, 0, good)).state).toBe('show');
    expect(await rebuild(page, 1, bad)).toEqual({ height: 1, state: 'hide' });
    // The same row number with another post still needs its own check.
    expect((await rebuild(page, 0, xRow(0, 503, 'New oranges'))).state).toBe('wait');
    expect((await rebuild(page, 1, xRow(1, 504, 'Ignored too'))).height).toBeGreaterThan(1);
  } finally {
    await worker.evaluate(() => (globalThis as unknown as { restore: () => void }).restore());
  }
  await expect(card(0)).toHaveAttribute('data-sift-post', 'show');
  await expect(card(1)).toHaveAttribute('data-sift-post', 'hide');
  expect(await used()).toBe(2);
  await page.evaluate(() => history.pushState(null, '', '/writer/status/502'));
  await expect(page.locator('[data-sift-post]')).toHaveCount(0);
  await page.evaluate((html) => {
    document.querySelector('main ul')!.innerHTML = html;
  }, bad);
  await expect(card(1)).toBeVisible();
  expect(
    await page.locator('li[data-index="1"]').evaluate((el) => (el as HTMLElement).offsetHeight),
  ).toBeGreaterThan(1);
  await page.close();
});

test('approved X posts stay readable after the limit and the notice returns with the end', async () => {
  await reset({ limit: 1 });
  const good = xRow(0, 511, 'First');
  const late = xRow(1, 512, 'Second');
  const page = await pageAt('https://x.com/home', '<main><ul>' + good + late + '</ul></main>');
  const notice = page.locator('#sift-notice');
  await expect(page.locator('html')).toHaveAttribute('data-sift-finished', 'end');
  await expect(page.locator('li[data-index="1"] > #sift-notice')).toBeVisible();
  await page.locator('li[data-index="1"]').evaluate((el) => el.remove());
  await expect(notice).toHaveCount(0);
  expect((await rebuild(page, 0, good)).state).toBe('show');
  await expect(notice).toHaveCount(0);
  expect((await rebuild(page, 1, late)).state).toBe('end');
  await expect(page.locator('li[data-index="1"] > #sift-notice')).toBeVisible();
  await expect(page.locator('li[data-index="0"] > [role="article"]')).toBeVisible();
  expect(await used()).toBe(1);
  await page.close();
});

test('Reddit and LinkedIn filter native post nodes and exempt discussions', async () => {
  await reset({ include: 'oranges', russian: true });
  const page = await pageAt(
    'https://www.reddit.com/r/food/',
    '<main><shreddit-post id="t3_1" post-title="Fruit">Fruit</shreddit-post><shreddit-post id="t3_2" post-title="Привет мир">Привет мир</shreddit-post></main>',
  );
  await expect(page.locator('#t3_1')).toHaveAttribute('data-sift-post', 'hide');
  await expect(page.locator('#t3_2')).toHaveAttribute('data-sift-post', 'show');
  await page.evaluate(() => history.pushState(null, '', '/r/food/comments/1/fruit/'));
  await expect(page.locator('#t3_1')).toBeVisible();
  await page.close();
  const linked = await pageAt(
    'https://www.linkedin.com/feed/',
    '<main><div data-id="urn:li:activity:123"><div class="feed-shared-update-v2"><p>Oranges</p></div></div></main>',
  );
  await expect(linked.locator('[data-sift-post="show"]')).toHaveCount(1);
  await expect(linked.locator('p')).toBeVisible();
  await linked.close();
});
test('the delayed review lists filtered excerpts and clears history', async () => {
  await reset({ exclude: 'ignored' });
  const page = await pageAt('https://news.ycombinator.com/', stories);
  await expect(page.locator('[data-sift-post="hide"]')).toHaveCount(1);
  await page.close();
  await options.bringToFront();
  await options.getByRole('button', { name: 'Review hidden posts' }).click();
  await expect(options.locator('dialog')).not.toBeVisible();
  await expect(options.getByText('Wait 12s')).toBeDisabled();
  await options.getByText('Open today’s review').click({ timeout: 15500 });
  await expect(options.locator('dialog article')).toHaveCount(1);
  await expect(options.locator('dialog')).toContainText('Muted phrase');
  await options.getByText('Test with my filters').click();
  await expect(options.getByLabel('Sample post')).toHaveValue('ignored');
  await expect(options.locator('output')).toContainText('“ignored”');
  await options.getByText('Clear history').click();
  await expect(options.getByText('History cleared.')).toBeVisible();
});
test('model unavailability falls back to the topic list and site settings update live', async () => {
  await reset({ include: 'oranges', engine: 'local', instructions: 'Prefer fresh fruit.' });
  const page = await pageAt(
    'https://x.com/home',
    '<main data-testid="primaryColumn">' + tweet(101, 'Cars') + tweet(102, 'Oranges') + '</main>',
  );
  await expect(page.locator('html')).toHaveAttribute('data-sift-fallback', 'true');
  await expect(page.locator('article').first()).toHaveAttribute('data-sift-post', 'hide');
  await expect(page.locator('article').last()).toHaveAttribute('data-sift-post', 'show');
  await reset({ modes: { ...defaults.modes, x: 'off' } });
  await expect(page.locator('article').first()).toBeVisible();
  await page.close();
});
test('Instagram login stays open, and full feeds stay out of filter review', async () => {
  await reset({ limit: 1, exclude: 'ignored' });
  const login = await pageAt('https://www.instagram.com/', '<main><input type="password"></main>');
  await expect(login.locator('input')).toBeVisible();
  await login.close();
  const page = await pageAt(
    'https://news.ycombinator.com/',
    '<table><tr id="bigbox"><td><table>' +
      row(1, 'One') +
      row(2, 'ignored') +
      '</table></td></tr></table>',
  );
  await expect(page.locator('html')).toHaveAttribute('data-sift-finished', 'end');
  await expect(page.locator('[id="2"]')).toHaveAttribute('data-sift-post', 'end');
  await page.close();
  expect(
    await options.evaluate(async () => (await chrome.storage.local.get('review')).review),
  ).toBeUndefined();
});

test('Keychain setup is opt-in and cancelled setup preserves existing filtering', async () => {
  await reset({ include: 'oranges' });
  await options.reload();
  await options.getByLabel('Filter with').selectOption('haiku');
  await options.getByLabel('API key storage').selectOption('keychain');
  await options.getByLabel('What is worth reading?').fill('Keep original analysis');
  await expect(options.locator('input[type="password"]')).toHaveCount(0);
  await options.evaluate(() => {
    chrome.permissions.request = async () => false;
    chrome.runtime.sendNativeMessage = async () => {
      throw Error('Unexpected request');
    };
  });
  await options.getByRole('button', { name: 'Save and connect Keychain' }).click();
  await expect(options.getByRole('alert')).toContainText('Permission declined');
  await options.evaluate(() => {
    chrome.permissions.request = async () => true;
    chrome.permissions.remove = async () => true;
    chrome.runtime.sendNativeMessage = async () => ({ error: 'cancelled' });
  });
  await options.getByRole('button', { name: 'Save and connect Keychain' }).click();
  await expect(options.getByRole('alert')).toContainText('cancelled');
  expect(
    await options.evaluate(
      async () => ((await chrome.storage.local.get('settings')).settings as Settings).engine,
    ),
  ).toBe('keywords');
  await options.getByText('Discard', { exact: true }).click();
});

test('Keychain mode survives lost session data and forwards only classification inputs', async () => {
  await reset({ include: 'oranges', exclude: 'ignored' });
  await options.reload();
  await options.evaluate(async () => {
    await chrome.storage.session.set({ haikuKey: 'temporary-old-value' });
    chrome.permissions.request = async (p) =>
      p.permissions?.[0] === 'nativeMessaging' && !p.origins?.length;
    chrome.permissions.contains = async () => true;
    chrome.permissions.remove = async () => true;
    let stored = false;
    chrome.runtime.sendNativeMessage = async (host, m) => {
      const action = (m as { operation: string }).operation;
      if (
        host !== 'app.sift.keychain' ||
        !['setup', 'status', 'replace', 'delete'].includes(action)
      )
        throw Error('Unexpected host operation');
      if (action !== 'status') stored = action !== 'delete';
      return { present: stored };
    };
  });
  await options.getByLabel('Filter with').selectOption('haiku');
  await options.getByLabel('API key storage').selectOption('keychain');
  await options.getByLabel('What is worth reading?').fill('Keep original analysis');
  await options.getByRole('button', { name: 'Save and connect Keychain' }).click();
  await expect(options.getByText('Saved', { exact: true })).toBeVisible();
  expect(
    await options.evaluate(async () => (await chrome.storage.session.get('haikuKey')).haikuKey),
  ).toBeUndefined();
  expect(
    await options.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))),
  ).not.toContain('temporary-old-value');
  await options.evaluate(async () => chrome.storage.session.clear());
  await expect(options.getByText(/A key is saved in this Mac/)).toBeVisible();
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    chrome.permissions.contains = async (p) => p.permissions?.[0] === 'nativeMessaging';
    chrome.runtime.sendNativeMessage = async (host, m) => {
      const msg = m as { operation: string; texts: string[]; system: string };
      if (
        host !== 'app.sift.keychain' ||
        msg.operation !== 'classify' ||
        Object.keys(msg).sort().join(',') !== 'operation,system,texts' ||
        !msg.system.includes('Keep original analysis') ||
        msg.texts.some((t) => t.includes('ignored'))
      )
        throw Error('Unexpected payload');
      return { decisions: msg.texts.map((t) => (t === 'Beyond keywords' ? 'keep' : 'thin')) };
    };
    globalThis.fetch = async () => {
      throw Error('Must not call Anthropic from the extension');
    };
  });
  const page = await pageAt(
    'https://x.com/home',
    '<main>' +
      tweet(871, 'Beyond keywords') +
      tweet(872, 'Oranges') +
      tweet(873, 'ignored') +
      '</main>',
  );
  await expect(page.locator('article').first()).toHaveAttribute('data-sift-post', 'show');
  await expect(page.locator('article').last()).toHaveAttribute('data-sift-post', 'hide');
  await expect(page.locator('article').nth(1)).toHaveAttribute('data-sift-post', 'hide');
  await page.close();
  await worker.evaluate(() => {
    chrome.runtime.sendNativeMessage = async () => {
      throw Error('Unavailable');
    };
  });
  const fallback = await pageAt(
    'https://x.com/home',
    '<main>' + tweet(874, 'More oranges') + tweet(875, 'Something else') + '</main>',
  );
  await expect(fallback.locator('html')).toHaveAttribute('data-sift-fallback', 'true');
  await expect(fallback.locator('article').first()).toHaveAttribute('data-sift-post', 'show');
  await expect(fallback.locator('article').last()).toHaveAttribute('data-sift-post', 'hide');
  await fallback.close();
  await options.bringToFront();
  await expect(options.getByRole('alert')).toContainText('Mac helper');
  await options.getByText('Replace key…').click();
  await expect(options.getByRole('alert')).toHaveCount(0);
  await options.getByText('Disconnect this browser').click();
  await expect(options.getByText('Save and connect Keychain')).toBeVisible();
  await options.getByText('Save and connect Keychain').click();
  await options.getByText('Delete from Keychain…').click();
  await expect(options.getByText('Save and connect Keychain')).toBeVisible();
});

test('optional cloud filtering uses a session key, handles reasons, skips muted posts and can disconnect', async () => {
  await reset({ include: 'oranges', exclude: 'ignored' });
  await options.reload();
  await options.getByLabel('Filter with').selectOption('haiku');
  await options.getByLabel('Anthropic API key').fill('dummy-session-only');
  await options.getByLabel('What is worth reading?').fill('Keep original analysis');
  // Stub the browser consent dialog and external transport. Only synthetic content is used.
  await options.evaluate(() => {
    chrome.permissions.request = async () => true;
    chrome.permissions.contains = async () => true;
    chrome.permissions.remove = async () => true;
  });
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    chrome.permissions.contains = async () => true;
    globalThis.fetch = async (_, options) => {
      const body = JSON.parse(String(options?.body));
      const texts = JSON.parse(body.messages[0].content);
      return Response.json({
        stop_reason: 'end_turn',
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              decisions: texts.map((text: string) =>
                text === 'Beyond keywords' ? 'keep' : 'thin',
              ),
            }),
          },
        ],
      });
    };
  });
  await options.getByRole('button', { name: 'Save changes' }).click();
  await expect(options.getByText('Forget key and disconnect')).toBeVisible();
  expect(
    await options.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))),
  ).not.toContain('dummy-session-only');
  expect(
    await options.evaluate(async () => (await chrome.storage.session.get('haikuKey')).haikuKey),
  ).toBe('dummy-session-only');
  const page = await pageAt(
    'https://x.com/home',
    '<main data-testid="primaryColumn">' +
      tweet(91, 'Beyond keywords') +
      tweet(92, 'Oranges') +
      tweet(93, 'ignored') +
      '</main>',
  );
  const cards = page.locator('article');
  await expect(cards.first()).toHaveAttribute('data-sift-post', 'show');
  await expect(cards.nth(1)).toHaveAttribute('data-sift-post', 'hide');
  await expect
    .poll(() =>
      options.evaluate(async () =>
        JSON.stringify((await chrome.storage.local.get('review')).review),
      ),
    )
    .toContain('"reason":"thin"');
  expect(
    await options.evaluate(async () =>
      JSON.stringify((await chrome.storage.local.get('review')).review),
    ),
  ).toContain('"reason":"muted"');
  await page.close();
  await options.bringToFront();
  await options.getByText('Forget key and disconnect').click();
  await expect
    .poll(() =>
      options.evaluate(async () => (await chrome.storage.session.get('haikuKey')).haikuKey),
    )
    .toBeUndefined();
});

test('a first sync retries a transient worker failure without requesting permission twice', async () => {
  await reset();
  await options.reload();
  await options.evaluate(() => {
    let granted = false;
    chrome.permissions.contains = async () => granted;
    chrome.permissions.request = async () => {
      if (granted) throw Error('Second permission prompt');
      return (granted = true);
    };
  });
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    let first = true;
    let shared: unknown;
    chrome.runtime.sendNativeMessage = async (_host, payload) => {
      const { sync } = payload as { sync: { action: string; rules: unknown; ledger: unknown } };
      if (sync.action === 'join') {
        if (first) {
          first = false;
          throw new Error('Native host has exited.');
        }
        shared = { version: 'v1', rules: sync.rules, ledger: sync.ledger };
      }
      return { sync: shared };
    };
  });
  await options.getByRole('button', { name: 'Connect this browser' }).click();
  await expect(options.getByText('Disconnect sync')).toBeVisible();
  expect(
    await options.evaluate(async () => (await chrome.storage.local.get('macVersion')).macVersion),
  ).toBe('v1');
});

test('a rejected sync explains the reason without leaking native errors or retrying imports', async () => {
  await reset();
  await options.reload();
  await options.evaluate(() => {
    chrome.permissions.contains = async () => true;
    chrome.permissions.request = async () => true;
  });
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    let attempts = 0;
    chrome.runtime.sendNativeMessage = async () => {
      attempts++;
      return { error: attempts === 1 ? 'storage' : 'invalid', message: 'sensitive detail' };
    };
  });
  const panel = options.locator('.mac-sync');
  await panel.getByRole('button', { name: 'Connect this browser' }).click();
  await expect(panel.getByRole('status')).toContainText('shared database');
  await expect(panel).not.toContainText('sensitive detail');
  await expect(panel.getByText('Off', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Connect this browser' }).click();
  await expect(panel.getByRole('status')).toContainText('rejected the sync data');
  await worker.evaluate(() => {
    chrome.runtime.sendNativeMessage = async () => {
      throw Error('Specified native messaging host not found. sensitive detail');
    };
  });
  await panel.getByRole('button', { name: 'Connect this browser' }).click();
  await expect(panel.getByRole('status')).toContainText('keychain:install');
  await expect(panel).not.toContainText('sensitive detail');
});
