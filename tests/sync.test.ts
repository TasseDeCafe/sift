import { test, before, after } from 'node:test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { defaults, dayKey, digest } from '../lib/policy.ts';
import { cachedBatch } from '../lib/shared-cache.ts';
import type { MacResult, CacheCommand } from '../lib/sync-types.ts';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sift-sync-')));
const exe = join(dir, 'sync-test');
const now = new Date(2026, 1, 7, 12).getTime() / 1000;
const day = dayKey(new Date(now * 1000));
const macTest = process.platform === 'darwin' ? test : test.skip;
before(() => {
  if (process.platform === 'darwin')
    execFileSync('/usr/bin/xcrun', [
      'swiftc',
      'native/SyncStore.swift',
      'native/Protocol.swift',
      'native/Keychain.swift',
      'tests/SyncHarness.swift',
      '-o',
      exe,
    ]);
});
after(() => rmSync(dir, { recursive: true, force: true }));

function client(database: string) {
  return (sync: object, time = now) =>
    new Promise<MacResult>((resolve, reject) => {
      const child = spawn(exe, [join(dir, database), String(time)]);
      const body = Buffer.from(JSON.stringify({ operation: 'sync', sync }));
      const header = Buffer.alloc(4);
      header.writeUInt32LE(body.length);
      child.stdin.end(Buffer.concat([header, body]));
      const output: Buffer[] = [];
      child.stdout.on('data', (part) => output.push(part));
      child.on('error', reject);
      child.on('close', (code) => {
        try {
          assert.equal(code, 0);
          const data = Buffer.concat(output);
          assert.equal(data.readUInt32LE(), data.length - 4);
          const result = JSON.parse(data.subarray(4).toString());
          if (result.error) throw Error(result.error);
          resolve(result.sync);
        } catch (error) {
          reject(error);
        }
      });
    });
}
const candidate = async (n: number, site = 'x') => ({ site, id: await digest(String(n)) });

macTest('separate browser processes cannot both spend the final slot', async () => {
  const chrome = client('race'),
    firefox = client('race');
  const { version } = await chrome({ action: 'join', rules: { ...defaults, limit: 1 } });
  const inputs = await Promise.all(Array.from({ length: 10 }, (_, i) => candidate(i)));
  const decisions = await Promise.all(
    inputs.map((item, i) =>
      (i % 2 ? chrome : firefox)({ action: 'admit', batch: [item], day, version }),
    ),
  );
  assert.equal(decisions.filter((r) => r.verdicts?.[0] === 'show').length, 1);
  assert.equal(decisions.filter((r) => r.verdicts?.[0] === 'end').length, 9);
  assert.equal((await chrome({ action: 'read' })).ledger.seen.length, 1);
});

macTest(
  'joining imports once, keeps first rules, rejects stale writes and deduplicates links',
  async () => {
    const browser = client('merge');
    const first = { ...(await candidate(1)), link: await digest('article') };
    const other = await candidate(2, 'hn');
    const { version } = await browser({
      action: 'join',
      rules: { ...defaults, exclude: 'mutes' },
      ledger: { seen: [first], day },
    });
    const shared = await browser({
      action: 'join',
      rules: defaults,
      ledger: { seen: [first, other], day },
    });
    assert.equal(shared.ledger.seen.length, 2);
    assert.equal(shared.rules.exclude, 'mutes');
    assert.ok(!('engine' in shared.rules));
    assert.deepEqual(
      (
        await browser({
          action: 'admit',
          version,
          day,
          batch: [first, { ...first, site: 'reddit' }],
        })
      ).verdicts,
      ['show', 'duplicate'],
    );
    const changed = await browser({
      action: 'update',
      version,
      rules: { ...defaults, separate: true, limits: { ...defaults.limits, x: 1 } },
    });
    assert.equal((await browser({ action: 'update', version, rules: defaults })).conflict, true);
    assert.equal(
      (await browser({ action: 'admit', version, day, batch: [await candidate(3)] })).conflict,
      true,
    );
    assert.deepEqual(
      (
        await browser({
          action: 'admit',
          version: changed.version,
          day,
          batch: [await candidate(3), await candidate(4, 'hn')],
        })
      ).verdicts,
      ['end', 'show'],
    );
    await assert.rejects(
      browser({
        action: 'admit',
        version: changed.version,
        day,
        batch: [await candidate(5, 'hn'), { site: 'x', id: 'invalid' }],
      }),
    );
    assert.equal((await browser({ action: 'read' })).ledger.seen.length, 3);
    const tomorrow = await browser({ action: 'read' }, now + 86400);
    assert.equal(tomorrow.ledger.seen.length, 0);
    assert.equal(tomorrow.rules.separate, true);
  },
);

macTest(
  'review is bounded and shared, and clearing or disabling history keeps it empty',
  async () => {
    const one = client('history'),
      two = client('history');
    const items = await Promise.all(
      Array.from({ length: 102 }, async (_, i) => ({
        ...(await candidate(i)),
        text: String(i),
        reason: 'muted',
      })),
    );
    const { version } = await one({
      action: 'join',
      rules: defaults,
      day,
      items: items.slice(0, 20),
    });
    await two({ action: 'hide', day, items: items.slice(10), version });
    const review = await one({ action: 'review' });
    assert.equal(review.items?.length, 100);
    assert.equal(review.items?.[0]?.text, '2');
    assert.equal((await two({ action: 'read' })).items, undefined);
    await two({ action: 'clear' });
    assert.deepEqual((await one({ action: 'review' })).items, []);
    await one({ action: 'hide', version, day, items });
    const changed = await two({
      action: 'update',
      version,
      rules: { ...defaults, history: false },
    });
    await one({ action: 'hide', version: changed.version, day, items });
    await two({ action: 'update', version: changed.version, rules: defaults });
    assert.deepEqual((await two({ action: 'review' })).items, []);
  },
);

macTest(
  'cache claims coordinate browsers, expire across crashes, and reset at midnight',
  async () => {
    const rpc = client('cache');
    const { version } = await rpc({ action: 'join', rules: defaults });
    const keys = [await digest('input')];
    const first = { action: 'claim', keys, day, version, owner: randomUUID() };
    const second = { ...first, owner: randomUUID() };
    assert.deepEqual((await rpc(first)).hits, {});
    assert.equal((await rpc(second)).waiting, true);
    await rpc({ ...first, action: 'release' });
    assert.deepEqual((await rpc(second)).hits, {});
    assert.deepEqual((await rpc(first, now + 25)).hits, {});
    await rpc({ ...second, action: 'finish', results: ['thin'] }, now + 26);
    await rpc({ ...first, action: 'finish', results: ['keep'] }, now + 27);
    assert.deepEqual((await rpc(second, now + 28)).hits, { [keys[0]!]: 'keep' });
    const next = await rpc({ action: 'read' }, now + 86400);
    assert.deepEqual((await rpc({ ...second, day: next.ledger.day }, now + 86400)).hits, {});
  },
);

macTest(
  'matching concurrent batches share one model call, scoped to model and preferences',
  async () => {
    const chrome = client('model'),
      firefox = client('model');
    const { version } = await chrome({ action: 'join', rules: defaults });
    let calls = 0;
    const classify = async (texts: string[]) => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 80));
      return texts.map((t) => (t === 'One' ? ('keep' as const) : ('thin' as const)));
    };
    const use = (rpc: ReturnType<typeof client>, model: string, prompt: string) =>
      cachedBatch(
        version,
        ['One', 'Two', 'One'],
        model,
        prompt,
        (request: CacheCommand) => rpc({ ...request, day }),
        classify,
      );
    const [a, b] = await Promise.all([use(chrome, 'A', 'p'), use(firefox, 'A', 'p')]);
    assert.deepEqual(a, ['keep', 'thin', 'keep']);
    assert.deepEqual(a, b);
    assert.equal(calls, 1);
    await use(firefox, 'A', 'new rules');
    await use(chrome, 'B', 'p');
    assert.equal(calls, 3);
  },
);

macTest(
  'reading list survives midnight, isolates rule versions and detects concurrent writes',
  async () => {
    const chrome = client('articles'),
      firefox = client('articles');
    const { version, readingVersion } = await chrome({ action: 'join', rules: defaults });
    assert.equal(readingVersion, '0');
    const item = { url: 'https://example.org/post', title: 'Sample', note: 'Try this', savedAt: 1 };
    const saved = await chrome({ action: 'library', version: readingVersion, articles: [item] });
    assert.equal(saved.version, version);
    assert.notEqual(saved.readingVersion, readingVersion);
    const stale = await firefox({ action: 'library', version: readingVersion, articles: [] });
    assert.equal(stale.conflict, true);
    assert.deepEqual(stale.articles, [item]);
    assert.equal((await chrome({ action: 'read' })).articles, undefined);
    await assert.rejects(
      firefox({
        action: 'library',
        version: saved.readingVersion,
        articles: [{ ...item, url: 'javascript:alert(1)' }],
      }),
    );
    const tomorrow = await firefox({ action: 'library' }, now + 86400);
    assert.deepEqual(tomorrow.articles, [item]);
    assert.equal(tomorrow.readingVersion, saved.readingVersion);
  },
);

macTest('Chrome and Firefox share the same ceiling for a group of new Reddit posts', async () => {
  const chrome = client('reddit'),
    firefox = client('reddit');
  const { version } = await chrome({ action: 'join', rules: { ...defaults, limit: 8 } });
  const inputs = await Promise.all(Array.from({ length: 6 }, (_, i) => candidate(i, 'reddit')));
  const request = { action: 'admit', version, day, redditThrough: 3 };
  const results = await Promise.all([
    chrome({ ...request, batch: inputs.slice(0, 3) }),
    firefox({ ...request, batch: inputs.slice(3) }),
  ]);
  assert.equal(results.flatMap((r) => r.verdicts).filter((v) => v === 'show').length, 3);
  assert.equal(results.flatMap((r) => r.verdicts).filter((v) => v === 'pause').length, 3);
  const seen = (await chrome({ action: 'read' })).ledger.seen;
  assert.equal(seen.length, 3);
  const unseen = inputs.filter((item) => !seen.some((entry) => entry.id === item.id));
  const resumed = await firefox({ ...request, redditThrough: 5, batch: [seen[0], ...unseen] });
  assert.deepEqual(resumed.verdicts, ['show', 'show', 'show', 'pause']);
  assert.equal(resumed.ledger.seen.length, 5);
  const other = await chrome({ ...request, batch: [await candidate(100, 'x')] });
  assert.deepEqual(other.verdicts, ['show']);
});
