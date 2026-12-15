import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Release tooling is plain Node ESM.
import { parts, compare, nextVersion } from '../scripts/release/version.mjs';
test('store release versions increase numerically and use the newer project version', () => {
  assert.ok(compare('1.10.0', '1.9.9') > 0);
  assert.equal(nextVersion('0.4.0', undefined), '0.4.0');
  assert.equal(nextVersion('0.4.0', '0.4.0'), '0.4.1');
  assert.equal(nextVersion('0.4.0', '0.4.9'), '0.4.10');
  assert.equal(nextVersion('0.5.0', '0.4.9'), '0.5.0');
  for (const version of ['v3', '0.0.0', '03.4.2', '2.3.4-beta', '3.4.65536', '3.4.5/other'])
    assert.throws(() => parts(version));
});

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error Release tooling is plain Node ESM.
import { submitChrome, firefoxStatus } from '../scripts/release/stores.mjs';
// @ts-expect-error Release tooling is plain Node ESM.
import { chromeID, publisher, firefoxID } from '../scripts/release/ids.mjs';

test('Chrome update targets only Sift and never cancels a pending submission', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sift-store-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'build'));
  writeFileSync(join(dir, 'build', 'sift-1.0.1-chrome.zip'), 'synthetic package');
  const account = [
    'CHROME_CLIENT_ID',
    'CHROME_CLIENT_SECRET',
    'CHROME_REFRESH_TOKEN',
    'CHROME_EXTENSION_ID',
  ];
  for (const name of account) {
    const original = process.env[name];
    process.env[name] = 'synthetic';
    t.after(() => {
      if (original === undefined) delete process.env[name];
      else process.env[name] = original;
    });
  }
  const item = 'publishers/' + publisher + '/items/' + chromeID;
  let pending = true;
  const actions: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    if (url === 'https://oauth2.googleapis.com/token')
      return Response.json({ access_token: 'dummy' });
    const action = url.split(':').at(-1)!;
    actions.push(action);
    assert.equal(
      url,
      'https://chromewebstore.googleapis.com/' +
        (action === 'upload' ? 'upload/' : '') +
        'v2/' +
        item +
        ':' +
        action,
    );
    const identity = { name: item, itemId: chromeID };
    if (action === 'fetchStatus')
      return Response.json({
        ...identity,
        publishedItemRevisionStatus: {
          state: 'PUBLISHED',
          distributionChannels: [{ crxVersion: '1.0.0' }],
        },
        submittedItemRevisionStatus: pending
          ? { state: 'PENDING_REVIEW', distributionChannels: [{ crxVersion: '1.0.2' }] }
          : undefined,
      });
    assert.equal(options.method, 'POST');
    if (action === 'upload') {
      assert.equal(String(options.body), 'synthetic package');
      return Response.json({ ...identity, uploadState: 'SUCCEEDED', crxVersion: '1.0.1' });
    }
    assert.equal(action, 'publish');
    assert.deepEqual(JSON.parse(String(options.body)), {
      publishType: 'DEFAULT_PUBLISH',
      blockOnWarnings: true,
    });
    return Response.json({ ...identity, state: 'PENDING_REVIEW' });
  });
  await assert.rejects(submitChrome(dir, '1.0.1'), /existing Chrome submission/);
  assert.deepEqual(actions, ['fetchStatus']);
  pending = false;
  assert.equal(await submitChrome(dir, '1.0.1'), 'PENDING_REVIEW');
  assert.deepEqual(actions.slice(1), ['fetchStatus', 'upload', 'publish']);
});

test('Firefox status includes pending listed versions and source receipt', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/accounts/profile/')) return Response.json({});
    assert.ok(path.includes('/addon/' + firefoxID + '/'));
    if (!path.endsWith('/versions/'))
      return Response.json({ guid: firefoxID, status: 'nominated' });
    assert.equal(new URL(url).searchParams.get('filter'), 'all_without_unlisted');
    return Response.json({
      results: [
        { version: '1.0.0', channel: 'listed', file: { status: 'unreviewed' }, source: 'uploaded' },
      ],
    });
  });
  const result = await firefoxStatus({ AMO_JWT_ISSUER: 'fake', AMO_JWT_SECRET: 'synthetic' });
  assert.equal(result.versions[0].status, 'unreviewed');
  assert.equal(result.versions[0].hasSource, true);
});
