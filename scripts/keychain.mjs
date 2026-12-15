import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromeID as storeID, firefoxID } from './release/ids.mjs';

if (process.platform !== 'darwin') throw Error('Sift Keychain requires macOS.');
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
process.umask(0o077);
const name = 'app.sift.keychain';
const support = join(homedir(), 'Library/Application Support');
const app = join(support, 'Sift');
const binary = join(app, 'sift-keychain');
const stamp = join(app, 'build.json');
const modules = ['native/Keychain.swift', 'native/Protocol.swift', 'native/SyncStore.swift'];
const source = [...modules, 'native/Host.swift'];
const hash = (value) => createHash('sha256').update(value).digest('hex');
const run = (exe, args) => execFileSync(exe, args, { stdio: 'inherit' });
const manifestPath = (dir) => join(support, dir, 'NativeMessagingHosts', name + '.json');
const chromeFile = manifestPath('Google/Chrome');
const firefoxFile = manifestPath('Mozilla');

function register(path, data) {
  if (existsSync(path)) {
    const old = JSON.parse(readFileSync(path, 'utf8'));
    if (old.name !== name || old.path !== binary) throw Error('Another installation owns ' + path);
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const fresh = path + '.' + process.pid + '.tmp';
  writeFileSync(
    fresh,
    JSON.stringify(
      { name, description: 'Sift Keychain', type: 'stdio', path: binary, ...data },
      null,
      2,
    ) + '\n',
    { mode: 0o600, flag: 'wx' },
  );
  renameSync(fresh, path);
}

function install() {
  const build = resolve('build/chrome-mv3');
  const ids = new Set([storeID]);
  if (process.argv[3]) {
    if (!/^[a-p]{32}$/.test(process.argv[3])) throw Error('Expected the Chrome extension ID.');
    ids.add(process.argv[3]);
  } else if (existsSync(build)) {
    ids.add(
      hash(realpathSync(build))
        .slice(0, 32)
        .replace(/./g, (x) => String.fromCharCode(97 + parseInt(x, 16))),
    );
  }
  mkdirSync(app, { recursive: true, mode: 0o700 });
  const signature = hash(source.map((path) => hash(readFileSync(path))).join(':'));
  const last = existsSync(stamp) ? JSON.parse(readFileSync(stamp, 'utf8')) : null;
  if (
    !existsSync(binary) ||
    signature !== last?.source ||
    hash(readFileSync(binary)) !== last?.binary
  ) {
    const staging = mkdtempSync(join(app, '.build-'));
    try {
      const output = join(staging, 'sift-keychain');
      run('/usr/bin/xcrun', ['swiftc', '-O', ...source, '-o', output]);
      run('/usr/bin/codesign', [
        '--force',
        '--sign',
        '-',
        '--identifier',
        name,
        '--options',
        'runtime',
        output,
      ]);
      run('/usr/bin/codesign', ['--verify', '--strict', output]);
      chmodSync(output, 0o700);
      renameSync(output, binary);
      writeFileSync(
        stamp,
        JSON.stringify({ source: signature, binary: hash(readFileSync(binary)) }),
        { mode: 0o600 },
      );
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  register(chromeFile, { allowed_origins: [...ids].map((id) => 'chrome-extension://' + id + '/') });
  register(firefoxFile, { allowed_extensions: [firefoxID] });
  console.log('Registered Sift for ' + ids.size + ' Chrome ID(s) and Firefox ' + firefoxID + '.');
  console.log('No API key was read or written during installation.');
}

function test() {
  const dir = mkdtempSync(join(tmpdir(), 'sift-keychain-'));
  try {
    const exe = join(dir, 'test-vault');
    run('/usr/bin/xcrun', ['swiftc', ...modules, 'tests/VaultTests.swift', '-o', exe]);
    run(exe, []);
    const host = join(dir, 'sift-keychain');
    run('/usr/bin/xcrun', ['swiftc', ...source, '-o', host]);
    const denied = execFileSync(host, ['chrome-extension://' + 'a'.repeat(32) + '/'], {
      input: '',
    });
    assert.equal(denied.readUInt32LE(0), denied.length - 4);
    assert.deepEqual(JSON.parse(denied.subarray(4).toString()), { error: 'denied' });
    console.log('Rejected a non-browser process claiming to be an extension.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function uninstall() {
  for (const path of [chromeFile, firefoxFile]) {
    if (existsSync(path) && JSON.parse(readFileSync(path, 'utf8')).path === binary) rmSync(path);
  }
  if (existsSync(stamp)) {
    if (
      existsSync(binary) &&
      hash(readFileSync(binary)) === JSON.parse(readFileSync(stamp, 'utf8')).binary
    )
      rmSync(binary);
    rmSync(stamp);
  }
  console.log('Removed Sift registrations. Your Keychain item, if any, was left in place.');
}
switch (process.argv[2]) {
  case 'install':
    install();
    break;
  case 'uninstall':
    uninstall();
    break;
  case 'test':
    test();
    break;
  default:
    throw Error('Use install, uninstall or test.');
}
