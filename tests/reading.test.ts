import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  article,
  articleUrl,
  changeReading,
  parseLinks,
  readingState,
  suggestions,
  type Article,
} from '../lib/reading.ts';

const today = new Date(2026, 6, 4, 15);
const now = today.getTime();
const list = Array.from({ length: 10 }, (_, i) =>
  article({ url: 'https://example.org/post-' + i }, now - i * 86400000)!,
);

test('article addresses reject feeds, credentials, internal and unsafe URLs', () => {
  for (const url of [
    'https://x.com/home',
    'https://www.instagram.com/reels/',
    'javascript:alert(1)',
    'file:///tmp/file',
    'chrome://settings',
    'https://user:pass@example.org',
    'garbage',
  ]) {
    assert.equal(articleUrl(url), undefined);
  }
  assert.equal(
    articleUrl('https://example.org/?utm_medium=twitter&p=42#chapter'),
    'https://example.org/?p=42#chapter',
  );
  assert.equal(
    articleUrl('https://news.ycombinator.com/item?id=23'),
    'https://news.ycombinator.com/item?id=23',
  );
});

test('bulk import keeps notes, survives export, and skips duplicates without resetting read state', () => {
  const { items, skipped } = parseLinks(
    'Maths\nhttps://example.org/linear-algebra  Try this\nhttps://example.org/x?a=2&b=3\nhttps://example.org/x?b=3&a=2&utm_source=s#section\nhttps://x.com/home',
  );
  assert.equal(skipped, 2);
  assert.equal(items[0]!.title, 'Linear algebra');
  assert.equal(items[0]!.note, 'Try this');
  const added = changeReading([], { action: 'add', items });
  assert.equal(added.length, 2);
  const read = changeReading(added, { action: 'read', url: added[0]!.url }, now);
  assert.deepEqual(parseLinks(JSON.stringify(read)).items, read);
  assert.equal(changeReading(read, { action: 'add', items }), read);
  assert.equal(parseLinks('[null,{},{"url":"javascript:alert(1)"}]').items.length, 0);
});

test('daily selection mixes ages, resumes unfinished articles and stays stable after opening', () => {
  const started = changeReading(list, { action: 'open', url: list[8]!.url }, now - 86400000);
  const picks = suggestions(started, today);
  assert.equal(picks.length, 3);
  assert.equal(picks[0]?.url, list[8]!.url);
  assert.ok(picks.some((item) => list.indexOf(item) >= 0 && list.indexOf(item) < 5));
  const opened = changeReading(started, { action: 'open', url: picks[1]!.url }, now);
  assert.deepEqual(
    suggestions(opened, today).map((a) => a.url),
    picks.map((a) => a.url),
  );
  assert.equal(readingState(opened.find((a) => a.url === picks[1]!.url)!), 'Reading');
  assert.notDeepEqual(suggestions(list, today), suggestions(list, new Date(now + 86400000)));
});

test('read and snoozed articles leave suggestions, until explicitly restored or local midnight', () => {
  const one = list.slice(0, 1);
  const url = one[0]!.url;
  const apply = (items: Article[], action: 'read' | 'unread' | 'open' | 'snooze' | 'remove') =>
    changeReading(items, { action, url }, now);
  const snoozed = apply(one, 'snooze');
  assert.equal(suggestions(snoozed, today).length, 0);
  assert.equal(suggestions(snoozed, new Date(2026, 6, 5)).length, 1);
  const read = apply(apply(one, 'open'), 'read');
  assert.equal(readingState(apply(read, 'open')[0]!), 'Read');
  assert.equal(suggestions(read, today).length, 0);
  assert.equal(readingState(apply(read, 'unread')[0]!), 'Unread');
  assert.equal(apply(one, 'remove').length, 0);
});
