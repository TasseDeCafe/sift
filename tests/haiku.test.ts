import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askHaiku, parseHaiku, HaikuError } from '../lib/haiku.ts';

const result = {
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: '{"decisions":["keep","thin"]}' }],
};
test('Haiku uses the fixed endpoint and only the instructed excerpts', async () => {
  const texts = ['A study', 'Like and share'];
  const labels = await askHaiku(texts, 'Prefer research', 'dummy', async (url, options) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.credentials, 'omit');
    const request = JSON.parse(String(options?.body));
    assert.deepEqual(JSON.parse(request.messages[0].content), texts);
    assert.ok(request.system.includes('Prefer research'));
    assert.equal(request.model, 'claude-haiku-5-5');
    assert.equal(request.output_config.format.type, 'json_schema');
    assert.equal(request.tools, undefined);
    assert.equal(String(options?.body).includes('dummy'), false);
    return Response.json(result);
  });
  assert.deepEqual(labels, ['keep', 'thin']);
});
test('Haiku rejects unknown reasons, incomplete output and service errors', async () => {
  assert.throws(() => parseHaiku({ ...result, stop_reason: 'max_tokens' }, 2));
  assert.throws(() => parseHaiku(result, 1));
  assert.throws(() =>
    parseHaiku({ ...result, content: [{ type: 'text', text: '{"decisions":["unknown"]}' }] }, 1),
  );
  await assert.rejects(
    askHaiku(['title'], 'prefs', 'dummy', async () => new Response(null, { status: 401 })),
    HaikuError,
  );
});
