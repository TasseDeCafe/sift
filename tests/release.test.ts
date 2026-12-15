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
