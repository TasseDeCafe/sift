import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm, cp, readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const exe =
  process.env.FIREFOX_BIN ??
  (process.platform === 'darwin' ? '/Applications/Firefox.app/Contents/MacOS/firefox' : 'firefox');
const profile = await mkdtemp(join(tmpdir(), 'sift-ff-'));
const checkKeychain = process.argv.includes('--keychain');
const syncTest = process.env.SIFT_SYNC_TEST_HOST;
if (syncTest) assert.match(syncTest, /^app\.sift\.test_[a-f0-9]+$/);
// Test a copy. Let Firefox open its own extension page so the test doesn't
// rely on a preset UUID or WebDriver access to privileged extension pages.
const extension = join(profile, 'test-extension');
await cp(resolve('build/firefox-mv2'), extension, { recursive: true });
const manifestFile = join(extension, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
if (syncTest) {
  const background = join(extension, manifest.background.scripts[0]);
  const code = await readFile(background, 'utf8');
  assert.ok(code.includes('app.sift.keychain'));
  await writeFile(background, code.replaceAll('app.sift.keychain', syncTest));
}
if (checkKeychain || syncTest) {
  manifest.permissions.push('nativeMessaging');
  manifest.optional_permissions = manifest.optional_permissions.filter(
    (p) => p !== 'nativeMessaging',
  );
}
manifest.background.scripts.push('smoke-start.js');
await writeFile(manifestFile, JSON.stringify(manifest));
await writeFile(join(extension, 'smoke-start.js'), 'browser.runtime.openOptionsPage();');
const optionsFile = join(extension, 'options.html');
await writeFile(
  optionsFile,
  (await readFile(optionsFile, 'utf8')).replace(
    '</body>',
    '<script src="smoke.js"></script></body>',
  ),
);
await writeFile(
  join(extension, 'smoke.js'),
  `
  window.addEventListener('load',async()=>{
    try {
      if(!document.querySelector('h1')){
        await new Promise(resolve=>{
          const observer=new MutationObserver(()=>{
            if(document.querySelector('h1')) {observer.disconnect(); resolve()}
          });
          observer.observe(document.body,{childList:true,subtree:true});
        });
      }
      if(document.querySelector('h1').textContent!=='Feed settings') throw Error();
      if(${!!syncTest}){
        const send=message=>browser.runtime.sendMessage(message);
        await send({type:'reading',edit:{action:'add',items:[{url:'https://example.org/local',title:'Firefox article'}]}});
        if(!await send({type:'join'})){location.hash='join-failed';return}
        const {settings,ledger}=await browser.storage.local.get(['settings','ledger']);
        if(settings.limit!==11 || settings.exclude!=='synthetic mute' || ledger.seen.length!==1){
          location.hash='import-failed';return
        }
        for(let i=0;i<30 && await browser.browserAction.getBadgeText({})!=='10';i++){
          await new Promise(resolve=>setTimeout(resolve,50));
        }
        if(await browser.browserAction.getBadgeText({})!=='10'){location.hash='badge-failed';return}
        const {readingList}=await browser.storage.local.get('readingList');
        if(readingList?.length!==2 || !readingList.some(a=>a.note==='One note')){
          location.hash='reading-import-failed';return
        }
        await send({type:'reading',edit:{action:'read',url:'https://example.org/shared'}});
        const history=await send({type:'review'});
        if(history?.items?.length!==1 || history.items[0].reason!=='muted'){location.hash='review-failed';return}
        if(!await send({type:'clearReview'}) ||
           !await send({type:'save',patch:{limit:13,include:'oranges',modes:{linkedin:'block'}}})){
          location.hash='save-failed';return
        }
      }
      if(${checkKeychain}){
        const result=await browser.runtime.sendNativeMessage('app.sift.keychain',{operation:'status'});
        if(typeof result.present!=='boolean') {location.hash='helper-error';return}
      }
      location.hash='ready';
    } catch {location.hash='failed'}
  });
`,
);
await writeFile(
  join(profile, 'user.js'),
  'user_pref("browser.shell.checkDefaultBrowser",false);\n',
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
    extensionData: { type: 'path', path: extension },
  });
  assert.equal(addon.extension, 'sift@local.invalid');
  console.log('Firefox installed the temporary build.');
  let status;
  for (let i = 0; i < 80 && !status; i++) {
    const { contexts } = await send('browsingContext.getTree', { maxDepth: 0 });
    const options = contexts.find(
      (t) => t.url.startsWith('moz-extension://') && t.url.includes('/options.html#'),
    );
    status = options?.url.split('#')[1];
    if (!status) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(status, 'ready', 'Firefox options smoke check returned ' + status);
  console.log('Options page rendered.');
  if (checkKeychain) console.log('Firefox reached the installed Keychain helper.');
  if (!syncTest) {
    const { context } = await send('browsingContext.create', { type: 'tab' });
    const navigate = (url) => send('browsingContext.navigate', { context, url, wait: 'complete' });
    const evaluate = async (expression) =>
      (await send('script.evaluate', { target: { context }, expression, awaitPromise: true }))
        .result?.value;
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
  }
  await send('webExtension.uninstall', { extension: addon.extension });
} finally {
  socket?.close();
  proc.kill();
  await exit.catch(() => {});
  await rm(profile, { recursive: true, force: true });
}
