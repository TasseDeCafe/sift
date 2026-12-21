import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { createHash } from 'node:crypto';
import { firefoxID, repository } from './release/ids.mjs';
import { chromeStatus, firefoxStatus, submitChrome, submitFirefox } from './release/stores.mjs';
import { parts, compare, nextVersion } from './release/version.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const run = (cwd, bin, args) => execFileSync(bin, args, { cwd, stdio: 'inherit' });
const digest = (data) => createHash('sha256').update(data).digest('hex');
const help =
  'pnpm release:extension [X.Y.Z] [--dry-run | --status | --resubmit=chrome|firefox|both] [--confirm]';

function build(dir, ref, version) {
  const source = execFileSync('git', ['archive', '--format=tar', ref], {
    maxBuffer: 64 * 1024 * 1024,
  });
  execFileSync('tar', ['-xf', '-', '-C', dir], { input: source });
  if (existsSync(join(dir, 'preferences.local.json')))
    throw Error('Personal defaults found in Git.');
  const pkg = join(dir, 'package.json');
  writeFileSync(pkg, JSON.stringify({ ...read(pkg), version }, null, 2) + '\n');
  const pnpm = (...args) => run(dir, 'pnpm', args);
  pnpm('install', '--frozen-lockfile');
  pnpm('check');
  pnpm('test');
  pnpm('test:e2e');
  pnpm('zip');
  pnpm('zip:firefox');
  pnpm('exec', 'web-ext', 'lint', '--source-dir', 'build/firefox-mv2-release');
  for (const name of ['chrome', 'firefox', 'sources']) {
    const zip = join(dir, 'build', 'sift-' + version + '-' + name + '.zip');
    const files = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trim().split('\n');
    if (
      files.some((f) =>
        /(^|\/)(preferences\.local\.json|\.env(?:\.|$)|\.git\/|\.wxt-native\/|node_modules\/)/.test(
          f,
        ),
      )
    )
      throw Error('Private or generated file in ' + name + ' archive');
    if (name === 'sources') {
      for (const path of [
        'pnpm-lock.yaml',
        'package.json',
        'wxt.config.ts',
        'entrypoints/background.ts',
        'entrypoints/reading/main.tsx',
        'lib/reading.ts',
        'lib/storage.ts',
      ])
        if (!files.includes(path)) throw Error('Missing source file ' + path);
    } else {
      const data = JSON.parse(
        execFileSync('unzip', ['-p', zip, 'manifest.json'], { encoding: 'utf8' }),
      );
      if (
        data.version !== version ||
        data.name !== 'Sift – Daily Feed Limits' ||
        (name === 'chrome'
          ? data.manifest_version !== 3
          : data.browser_specific_settings?.gecko?.id !== firefoxID)
      )
        throw Error('Unexpected package identity');
      const pages = ['popup.html', 'options.html', 'reading.html'];
      if (pages.some((page) => !files.includes(page)))
        throw Error('Missing extension page in ' + name);
      if (
        files.some(
          (f) =>
            !pages.includes(f) &&
            !/^((icon|licenses|assets|chunks|content-scripts)\/|manifest\.json$|background\.js$|mark\.svg$)/.test(
              f,
            ),
        )
      )
        throw Error('Unexpected runtime file in ' + name);
    }
    console.log(name, digest(readFileSync(zip)));
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) return console.log(help);
  const retry = args.find((a) => a.startsWith('--resubmit='))?.split('=')[1];
  const first = args.includes('--first-firefox');
  const flags = args.filter((a) => a.startsWith('--'));
  const positional = args.filter((a) => !a.startsWith('--'));
  if (
    positional.length > 1 ||
    flags.some(
      (a) =>
        ![
          '--confirm',
          '--dry-run',
          '--status',
          '--first-firefox',
          '--resubmit=chrome',
          '--resubmit=firefox',
          '--resubmit=both',
        ].includes(a),
    ) ||
    (retry && !positional.length) ||
    (first && retry)
  )
    throw Error(help);
  const targets = first ? ['firefox'] : retry && retry !== 'both' ? [retry] : ['chrome', 'firefox'];
  if (args.includes('--status')) {
    for (const name of targets) {
      try {
        console.log(
          name,
          JSON.stringify(await (name === 'chrome' ? chromeStatus() : firefoxStatus()), null, 2),
        );
      } catch (e) {
        process.exitCode = 1;
        console.error(name, e.message);
      }
    }
    return;
  }
  const localOnly = args.includes('--dry-run');
  if (!localOnly) {
    const remote = git('remote', 'get-url', '--push', 'origin');
    if (
      ![
        'https://github.com/' + repository,
        'git@github.com:' + repository,
        'ssh://git@github.com/' + repository,
      ].includes(remote.replace(/\.git$/, ''))
    )
      throw Error('Unexpected Git remote');
    git('fetch', '--tags', 'origin', 'main');
  }
  const tags = git('tag', '--list', 'v*')
    .split('\n')
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
    .map((t) => t.slice(1))
    .sort(compare);
  const latest = tags.at(-1);
  const version = positional[0] ?? nextVersion(read('package.json').version, latest);
  parts(version);
  const tag = 'v' + version;
  if (retry && !tags.includes(version)) throw Error('Unknown release tag ' + tag);
  if (!retry && latest && compare(version, latest) <= 0)
    throw Error('Choose a version newer than ' + latest + ' or use --resubmit.');
  const ref = git('rev-parse', retry ? 'refs/tags/' + tag + '^{commit}' : 'HEAD');
  if (!retry && !localOnly) {
    if (git('branch', '--show-current') !== 'main' || git('status', '--porcelain'))
      throw Error('Commit changes on a clean main branch first.');
    git('merge-base', '--is-ancestor', 'origin/main', ref);
    if (latest && git('rev-parse', 'refs/tags/v' + latest + '^{commit}') === ref)
      throw Error('No new commits since v' + latest + '.');
  }
  if (retry && !localOnly) git('merge-base', '--is-ancestor', ref, 'origin/main');
  console.log('Preparing ' + tag + ' at ' + ref + ' for ' + targets.join(' and '));
  const dir = mkdtempSync(join(tmpdir(), 'sift-release-'));
  try {
    build(dir, ref, version);
    if (localOnly) return console.log('Checks passed. No tag or store changes.');
    if (targets.includes('chrome')) {
      const status = await chromeStatus();
      if (!status.live && !status.submitted)
        throw Error('Complete the first private Chrome listing before automated updates.');
      if (
        status.blocked ||
        (status.submitted &&
          !['REJECTED', 'CANCELLED'].includes(status.submitted.state) &&
          !status.submitted.versions.includes(version))
      )
        throw Error('The previous Chrome submission needs attention or is still under review.');
    }
    if (targets.includes('firefox')) {
      const status = await firefoxStatus();
      if (status.exists === first)
        throw Error('Unexpected Firefox listing status. Check --status.');
    }
    if (!args.includes('--confirm')) {
      if (!process.stdin.isTTY)
        throw Error('Review the targets and pass --confirm for a non-interactive release.');
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await prompt.question(
        'Submit Sift ' +
          tag +
          ' to ' +
          targets.join(' and ') +
          ' for publication after review? [y/N] ',
      );
      prompt.close();
      if (!/^y(es)?$/i.test(answer.trim())) return console.log('Cancelled.');
    }
    if (!retry) {
      if (git('rev-parse', 'HEAD') !== ref) throw Error('HEAD moved during the build.');
      // Publish exactly the tested commit. A rejected push cannot move a previous tag.
      run(process.cwd(), 'git', [
        'push',
        '--atomic',
        'origin',
        ref + ':refs/heads/main',
        ref + ':refs/tags/' + tag,
      ]);
      git('fetch', 'origin', 'refs/tags/' + tag + ':refs/tags/' + tag);
    }
    for (const name of targets) {
      try {
        const state = await (name === 'chrome'
          ? submitChrome(dir, version)
          : submitFirefox(dir, version, { first }));
        console.log(name, state);
      } catch (e) {
        process.exitCode = 1;
        console.error(name, e.message);
        console.error(
          'After verifying store status: pnpm release:extension ' + version + ' --resubmit=' + name,
        );
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((e) => {
  process.exitCode = 1;
  console.error(e.message);
});
