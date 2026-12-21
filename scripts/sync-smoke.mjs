// Exercise the built extensions and Swift database with two real browsers.
// This temporary host only implements sync, has no Keychain code and never
// reads the production database. Remove both registrations on exit.
import { chromium, expect } from '@playwright/test';
import { mkdtemp, cp, rm, rename, writeFile, readFile, mkdir, realpath } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const dir = await realpath(await mkdtemp(join(tmpdir(), 'sift-sync-smoke-')));
const profile = join(dir, 'profile'),
  app = join(dir, 'extension');
const name = 'app.sift.test_' + randomBytes(12).toString('hex');
const ffDir = join(homedir(), 'Library/Application Support/Mozilla/NativeMessagingHosts');
const ffFile = join(ffDir, name + '.json');
const host = join(dir, 'syncHost');
let ctx,
  registered = false;
try {
  const entry = join(dir, 'SyncTest.swift');
  await writeFile(
    entry,
    `
  import Foundation
  @main struct Host {
    static func main() throws {
      let db=try SyncStore(file:URL(fileURLWithPath:CommandLine.arguments[0]).deletingLastPathComponent().appendingPathComponent("test.sqlite"))
      let command=try readCommand(.standardInput)
      guard command.operation == .sync, let input=command.sync else {throw Failure.invalid}
      try writeReply(Reply(sync:try db.run(input)),to:.standardOutput)
    }
  }`,
  );
  execFileSync('/usr/bin/xcrun', [
    'swiftc',
    'native/SyncStore.swift',
    'native/Protocol.swift',
    'native/Keychain.swift',
    entry,
    '-o',
    host,
  ]);
  const registration = { name, type: 'stdio', description: 'Temporary Sift sync test', path: host };
  await mkdir(ffDir, { recursive: true });
  await writeFile(
    ffFile,
    JSON.stringify({ ...registration, allowed_extensions: ['sift@local.invalid'] }),
    { flag: 'wx', mode: 0o600 },
  );
  registered = true;
  await cp(resolve('build/chrome-mv3'), app, { recursive: true });
  const m = JSON.parse(await readFile(join(app, 'manifest.json'), 'utf8'));
  m.permissions.push('nativeMessaging');
  m.optional_permissions = m.optional_permissions.filter((p) => p !== 'nativeMessaging');
  await writeFile(join(app, 'manifest.json'), JSON.stringify(m));
  const bgFile = join(app, m.background.service_worker);
  const bg = await readFile(bgFile, 'utf8');
  expect(bg).toContain('app.sift.keychain');
  await writeFile(bgFile, bg.replaceAll('app.sift.keychain', name));
  const folder = join(profile, 'NativeMessagingHosts');
  await mkdir(folder, { recursive: true });
  const hash = createHash('sha256')
    .update(app)
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (x) => String.fromCharCode(97 + parseInt(x, 16)));
  await writeFile(
    join(folder, name + '.json'),
    JSON.stringify({ ...registration, allowed_origins: ['chrome-extension://' + hash + '/'] }),
  );
  ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-extension-debugging'],
    ignoreDefaultArgs: ['--disable-extensions'],
  });
  const cdp = await ctx.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: app });
  expect(id).toBe(hash);
  const options = await ctx.newPage();
  await options.goto('chrome-extension://' + id + '/options.html');
  await options.getByLabel('Posts per day').fill('11');
  await options.getByLabel('Muted phrases').fill('synthetic mute');
  await options.getByLabel('Topics to keep').fill('');
  await options.getByLabel('What is worth reading?').fill('Sample preference');
  await options.getByRole('button', { name: 'Save changes' }).click();
  await expect(options.getByText('Saved', { exact: true })).toBeVisible();
  await options.getByText('Connect this browser', { exact: true }).click();
  await expect(options.getByText('Disconnect sync')).toBeVisible();
  const saved = await options.evaluate(() =>
    chrome.runtime.sendMessage({
      type: 'reading',
      edit: {
        action: 'add',
        items: [{ url: 'https://example.org/shared', title: 'Shared article', note: 'One note' }],
      },
    }),
  );
  expect(saved.added).toBe(1);
  const page = await ctx.newPage();
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<main>
    <article data-testid="tweet"><a href="/abc/status/1001"></a><p data-testid="tweetText">synthetic mute</p></article>
    <article data-testid="tweet"><a href="/abc/status/1002"></a><p data-testid="tweetText">An ordinary post</p></article>
    </main>`,
    }),
  );
  await page.goto('https://x.com/home');
  await expect(page.locator('[data-sift-post="show"]')).toHaveCount(1);
  await expect(page.locator('[data-sift-post="hide"]')).toHaveCount(1);
  const readReview = () => options.evaluate(() => chrome.runtime.sendMessage({ type: 'review' }));
  await expect.poll(async () => (await readReview())?.items.length).toBe(1);
  await page.close();
  console.log('Chrome linked, counted one post and stored a hidden excerpt.');
  execFileSync(process.execPath, ['scripts/firefox-smoke.mjs'], {
    env: { ...process.env, SIFT_SYNC_TEST_HOST: name },
    stdio: 'inherit',
  });
  await options.getByText('Sync now').click();
  await expect(options.getByLabel('Posts per day')).toHaveValue('13');
  await expect.poll(() => options.evaluate(() => chrome.action.getBadgeText({}))).toBe('12');
  await expect(options.getByLabel('LinkedIn feed')).toHaveValue('block');
  await expect(options.getByLabel('Topics to keep')).toHaveValue('oranges');
  expect((await readReview()).items).toHaveLength(0);
  const articles = await options.evaluate(
    async () => (await chrome.storage.local.get('readingList')).readingList,
  );
  expect(articles).toHaveLength(2);
  expect(articles.find((a) => a.url.endsWith('/shared')).readAt).toBeTruthy();
  expect(articles.find((a) => a.url.endsWith('/local')).title).toBe('Firefox article');
  console.log('Firefox imported the Chrome article, merged a local link and synced read status.');
  console.log(
    'Firefox imported Chrome’s state, changed the shared rules and cleared history. Chrome reflected both changes.',
  );
  // Simulate a Keychain disconnect without accessing real credentials. The
  // shared native permission must still work for the local allowance.
  await options.evaluate(async () => {
    chrome.runtime.sendNativeMessage = async () => ({ present: true });
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({
      settings: { ...settings, keyStorage: 'keychain', engine: 'haiku' },
    });
  });
  await options.getByText('Disconnect this browser').click();
  await expect(options.getByText('Save and connect Keychain')).toBeVisible();
  expect(
    await options.evaluate(
      async () => (await chrome.storage.local.get('keychainDisconnected')).keychainDisconnected,
    ),
  ).toBe(true);
  await options.getByText('Sync now').click();
  await expect(options.getByText('Up to date.')).toBeVisible();
  await rename(host, host + '.offline');
  await options.getByText('Sync now').click();
  await expect(options.getByText('Paused', { exact: true })).toBeVisible();
  await expect.poll(() => options.evaluate(() => chrome.action.getBadgeText({}))).toBe('!');
  const offline = await ctx.newPage();
  await offline.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<main><article data-testid="tweet"><a href="/abc/status/1003"></a><p data-testid="tweetText">oranges</p></article></main>',
    }),
  );
  await offline.goto('https://x.com/home');
  await expect(offline.locator('html')).toHaveAttribute('data-sift-block', 'x');
  await offline.evaluate(() => history.pushState(null, '', '/abc/status/1003'));
  await expect(offline.locator('article')).toBeVisible();
  await offline.close();
  await rename(host + '.offline', host);
  await options.getByText('Retry', { exact: true }).click();
  await expect(options.getByText('Sync now')).toBeVisible();
  await rm(host);
  await options.getByText('Disconnect sync').click();
  await expect(options.getByText('Connect this browser', { exact: true })).toBeVisible();
  await expect(options.getByLabel('Posts per day')).toHaveValue('13');
  console.log(
    'Keychain disconnect preserved sync. Offline feeds paused, direct links worked and retry recovered.',
  );
} finally {
  await ctx?.close();
  if (registered) await rm(ffFile, { force: true });
  await rm(dir, { recursive: true, force: true });
}
