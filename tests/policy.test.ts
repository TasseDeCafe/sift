import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  admit,
  canonicalLink,
  defaults,
  makeFilter,
  dayKey,
  today,
  digest,
} from '../lib/policy.ts';
import { feedFor } from '../lib/sites.ts';
import { updateReview } from '../lib/review.ts';
import { parseDecisions } from '../lib/model.ts';

test('limits are shared, repeat visits are free, and a new local day resets the count', () => {
  const config = { ...defaults, limit: 2 };
  const first = admit(config, today(), 'hn', [{ id: 'one', link: 'abc' }]);
  const next = admit(config, first.ledger, 'reddit', [
    { id: 'one', link: 'abc' },
    { id: 'two' },
    { id: 'three' },
  ]);
  assert.deepEqual(next.verdicts, ['duplicate', 'show', 'end']);
  assert.deepEqual(admit(config, next.ledger, 'hn', [{ id: 'one' }, { id: 'four' }]).verdicts, [
    'show',
    'end',
  ]);
  assert.equal(today(next.ledger, 'tomorrow').seen.length, 0);
  assert.equal(dayKey(new Date(2026, 1, 1, 0, 1)), '2026-2-1');
});
test('separate limits and optional deduplication', () => {
  const config = {
    ...defaults,
    separate: true,
    limits: { ...defaults.limits, x: 1 },
    deduplicate: false,
  };
  const first = admit(config, today(), 'x', [{ id: '1', link: 'a' }, { id: '2' }]);
  assert.deepEqual(first.verdicts, ['show', 'end']);
  assert.deepEqual(admit(config, first.ledger, 'hn', [{ id: '2', link: 'a' }]).verdicts, ['show']);
});
test('keyword matches are literal, case insensitive, word bounded and vetoes beat preferences', () => {
  const filter = makeFilter({
    ...defaults,
    include: 'art, Vue.js\nDeep learning, C++',
    exclude: 'contests, $1',
    russian: true,
  });
  assert.equal(filter('Art!'), 'keep');
  assert.equal(filter('An article'), 'off-topic');
  assert.equal(filter('Modern C++'), 'keep');
  assert.equal(filter('VueXjs'), 'off-topic');
  assert.equal(filter('Vue.js contests!'), 'muted');
  assert.equal(filter('Deep     LEARNING with $1'), 'muted');
  assert.equal(filter('Deep learning. Agree?'), 'bait');
  assert.equal(filter('Привет мир!'), 'keep');
  assert.equal(filter('Unrelated text', true), 'keep');
  assert.equal(filter('Contests', true), 'muted');
});
test('deduplication strips known tracking params but preserves meaningful ones', async () => {
  assert.equal(
    canonicalLink('https://www.example.org/item/?utm_id=a&x=3#title'),
    'example.org/item?x=3',
  );
  assert.equal(canonicalLink('https://x.com/person/status/1'), undefined);
  assert.notEqual(await digest('a'), await digest('b'));
});
test('feeds include the native indexes', () => {
  for (const path of [
    'www.instagram.com/',
    'instagram.com/reels/',
    'www.instagram.com/explore/',
    'x.com/home',
    'x.com/i/lists/123',
    'www.linkedin.com/feed/',
    'news.ycombinator.com/newest',
    'www.reddit.com/r/all',
    'old.reddit.com/r/science/top/',
    'old.reddit.com/?count=25&after=t3_example',
    'www.reddit.com/r/science/best/?count=25&after=t3_example#res:ner-page=2',
    'www.reddit.com/user/me/m/news/',
  ]) {
    assert.ok(feedFor(new URL('https://' + path)), path);
  }
});
test('messages, accounts, shared links, login and deep links always pass', () => {
  for (const path of [
    'www.instagram.com/reel/abc/',
    'instagram.com/reels/abc/',
    'www.instagram.com/p/abc/',
    'www.instagram.com/direct/t/7/',
    'www.instagram.com/share/reel/xyz/',
    'www.instagram.com/stories/me/1/',
    'www.instagram.com/accounts/login/',
    'x.com/a/status/4',
    'x.com/i/status/2',
    'x.com/messages',
    'x.com/search?q=hello',
    'www.linkedin.com/feed/update/urn:li:activity:6/',
    'www.linkedin.com/messaging/',
    'news.ycombinator.com/item?id=9',
    'www.reddit.com/r/test/comments/ab/feed/',
    'www.reddit.com/r/foo/s/bar',
    'reddit.com/message/messages',
    'reddit.com/chat',
    'example.com/home',
  ]) {
    assert.equal(feedFor(new URL('https://' + path)), undefined, path);
  }
});
test('review history is bounded, deduplicated and expires', () => {
  const entries = Array.from({ length: 110 }, (_, i) => ({
    site: 'x' as const,
    id: String(i),
    text: 'example',
    reason: 'muted' as const,
  }));
  const log = updateReview(undefined, entries);
  assert.equal(log.items.length, 100);
  assert.equal(log.items[0]?.id, '10');
  assert.deepEqual(updateReview(log, [entries[109]!]), log);
  assert.equal(updateReview(log, [], 'tomorrow').items.length, 0);
});
test('malformed model output is rejected', () => {
  assert.deepEqual(parseDecisions('[true,false]', 2), [true, false]);
  assert.throws(() => parseDecisions('[true]', 2));
  assert.throws(() => parseDecisions('["yes"]', 1));
});

test('Reddit groups count only new posts and cannot reopen an exhausted allowance', () => {
  const settings = { ...defaults, limit: 4 };
  const shared = admit(settings, today(), 'hn', [{ id: 'story', link: 'shared' }]);
  const first = admit(
    settings,
    shared.ledger,
    'reddit',
    [{ id: '1' }, { id: '1' }, { id: '2', link: 'shared' }, { id: '3' }, { id: '4' }, { id: '5' }],
    2,
  );
  assert.deepEqual(first.verdicts, ['show', 'show', 'duplicate', 'show', 'pause', 'pause']);
  assert.equal(first.ledger.seen.length, 3);
  assert.deepEqual(
    admit(settings, first.ledger, 'reddit', [{ id: '3' }, { id: '4' }], 2).verdicts,
    ['show', 'pause'],
  );
  assert.deepEqual(
    admit(settings, first.ledger, 'reddit', [{ id: '4' }, { id: '5' }], 4).verdicts,
    ['show', 'end'],
  );
  assert.deepEqual(admit(settings, first.ledger, 'x', [{ id: 'x' }]).verdicts, ['show']);
});
