import { chromium, expect } from '@playwright/test';
import { mkdtemp, cp, rm, writeFile, readFile, mkdir, realpath } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
const dir = await mkdtemp(join(tmpdir(), 'sift-chrome-smoke-'));
const profile = join(dir, 'profile'),
  app = join(dir, 'app');
let ctx;
try {
  // Only install this copy into a new, empty profile. Exercise real Native
  // Messaging with the signed Chrome app, without touching saved credentials.
  await cp(resolve('build/chrome-mv3'), app, { recursive: true });
  const m = JSON.parse(await readFile(join(app, 'manifest.json'), 'utf8'));
  m.permissions.push('nativeMessaging');
  m.optional_permissions = m.optional_permissions?.filter((p) => p !== 'nativeMessaging');
  await writeFile(join(app, 'manifest.json'), JSON.stringify(m));
  const folder = join(profile, 'NativeMessagingHosts');
  await mkdir(folder, { recursive: true });
  const hostFile = 'app.sift.keychain.json';
  const registration = JSON.parse(
    await readFile(
      join(homedir(), 'Library/Application Support/Google/Chrome/NativeMessagingHosts', hostFile),
      'utf8',
    ),
  );
  const hash = (x) =>
    createHash('sha256')
      .update(x)
      .digest('hex')
      .slice(0, 32)
      .replace(/./g, (x) => String.fromCharCode(97 + parseInt(x, 16)));
  registration.allowed_origins = [app, await realpath(app)].map(
    (p) => 'chrome-extension://' + hash(p) + '/',
  );
  await writeFile(join(folder, hostFile), JSON.stringify(registration));
  ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-extension-debugging'],
    ignoreDefaultArgs: ['--disable-extensions'],
  });
  const cdp = await ctx.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: app });
  expect(registration.allowed_origins).toContain('chrome-extension://' + id + '/');
  const worker =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 4500 }));
  console.log('Chrome loaded test extension');
  const status = await worker.evaluate(async () => {
    const r = await chrome.runtime.sendNativeMessage('app.sift.keychain', { operation: 'status' });
    return typeof r.present === 'boolean' ? 'ready' : r.error;
  });
  console.log('Chrome helper status', status);
  expect(status).toEqual('ready');
} finally {
  await ctx?.close();
  await rm(dir, { recursive: true, force: true });
}
