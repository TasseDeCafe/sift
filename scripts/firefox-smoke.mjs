import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const exe =
  process.env.FIREFOX_BIN ??
  (process.platform === 'darwin' ? '/Applications/Firefox.app/Contents/MacOS/firefox' : 'firefox');
const profile = await mkdtemp(join(tmpdir(), 'sift-ff-'));
const uuid = crypto.randomUUID();
const uuids = JSON.stringify({ 'sift@local.invalid': uuid });
await writeFile(
  join(profile, 'user.js'),
  'user_pref("extensions.webextensions.uuids", ' +
    JSON.stringify(uuids) +
    ');\nuser_pref("browser.shell.checkDefaultBrowser",false);\n',
);
const proc = spawn(
  exe,
  ['-headless', '-no-remote', '-profile', profile, '--remote-debugging-port=0', 'about:blank'],
  { stdio: ['ignore', 'pipe', 'pipe'] },
);
const timeout = AbortSignal.timeout(60000);
const exit = once(proc, 'exit');
let socket;
try {
  const server = await new Promise((ok, fail) => {
    proc.on('error', fail);
    proc.on('exit', () => fail(Error('Firefox exited')));
    for (const stream of [proc.stderr, proc.stdout])
      stream.on('data', (data) => {
        const match = String(data).match(/WebDriver BiDi listening on (ws:\/\/[^\s]+)/);
        if (match) ok(match[1]);
      });
    timeout.addEventListener('abort', () => fail(Error('Firefox startup timed out')));
  });
  socket = new WebSocket(server + '/session');
  await once(socket, 'open', { signal: timeout });
  let id = 0;
  async function send(method, params = {}) {
    socket.send(JSON.stringify({ id: ++id, method, params }));
    for (;;) {
      const [msg] = await once(socket, 'message', { signal: timeout });
      const data = JSON.parse(msg.data);
      if (data.id !== id) continue;
      if (data.type !== 'success') throw Error(method + ' ' + data.message);
      return data.result;
    }
  }
  await send('session.new', { capabilities: { alwaysMatch: {} } });
  const addon = await send('webExtension.install', {
    extensionData: { type: 'path', path: resolve('build/firefox-mv2') },
  });
  assert.equal(addon.extension, 'sift@local.invalid');
  console.log('Firefox installed the temporary build.');
  const { context } = await send('browsingContext.create', { type: 'tab' });
  const navigate = (url) => send('browsingContext.navigate', { context, url, wait: 'complete' });
  const evaluate = async (expression) =>
    (await send('script.evaluate', { target: { context }, expression, awaitPromise: true })).result
      ?.value;
  await navigate('moz-extension://' + uuid + '/options.html');
  await evaluate('new Promise(resolve=>setTimeout(resolve,300))');
  assert.equal(await evaluate('document.querySelector("h1")?.textContent'), 'Feed settings');
  console.log('Options page rendered.');
  await navigate('https://news.ycombinator.com/');
  await evaluate('new Promise(resolve=>setTimeout(resolve,2000))');
  const count = await evaluate(
    'document.querySelectorAll("[data-sift-post=show], [data-sift-post=hide]").length',
  );
  assert.ok(count > 0, 'Expected at least one processed story, got ' + count);
  console.log('Processed ' + count + ' stories on the public Hacker News front page.');
  await navigate('https://news.ycombinator.com/item?id=1');
  assert.equal(
    await evaluate(
      'document.querySelectorAll("[data-sift-post], [data-sift-limit], [data-sift-block]").length',
    ),
    0,
  );
  console.log('Direct discussion untouched.');
  await send('webExtension.uninstall', { extension: addon.extension });
} finally {
  socket?.close();
  proc.kill();
  await exit.catch(() => {});
  await rm(profile, { recursive: true, force: true });
}
