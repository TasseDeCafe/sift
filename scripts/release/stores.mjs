import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { account, amo, oauth } from './auth.mjs';
import { chromeID, firefoxID, publisher } from './ids.mjs';

const item = 'publishers/' + publisher + '/items/' + chromeID;
const chromeBase = 'https://chromewebstore.googleapis.com/';
const amoBase = '/addons/addon/' + firefoxID + '/';

async function chromeRequest(token, action, options = {}) {
  const response = await fetch(
    chromeBase + (action === 'upload' ? 'upload/' : '') + 'v2/' + item + ':' + action,
    {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(90000),
      headers: { ...options.headers, authorization: 'Bearer ' + token },
    },
  );
  const result = await response.json();
  if (!response.ok)
    throw Error(
      'Chrome ' +
        action +
        ' returned HTTP ' +
        response.status +
        ': ' +
        (result.error?.message ?? 'see the store dashboard'),
    );
  if (result.name !== item || result.itemId !== chromeID)
    throw Error('Unexpected Chrome response identity.');
  return result;
}

export async function chromeStatus(token) {
  const data = await chromeRequest(token ?? (await oauth()), 'fetchStatus');
  const revision = (s) =>
    s ? { state: s.state, versions: s.distributionChannels?.map((c) => c.crxVersion) ?? [] } : null;
  return {
    live: revision(data.publishedItemRevisionStatus),
    submitted: revision(data.submittedItemRevisionStatus),
    lastUpload: data.lastAsyncUploadState,
    blocked: !!(data.takenDown || data.warned),
  };
}
export async function firefoxStatus(keys = account('firefox')) {
  const accountCheck = await amo('/accounts/profile/', {}, keys);
  if (!accountCheck.ok)
    throw Error('Mozilla account authentication failed, HTTP ' + accountCheck.status);
  const r = await amo(amoBase + '?filter=all', {}, keys);
  if (r.status === 404) return { exists: false };
  if (!r.ok || r.data.guid !== firefoxID) throw Error('Check Firefox ownership, HTTP ' + r.status);
  const versions = await amo(amoBase + 'versions/?filter=all', {}, keys);
  if (!versions.ok) throw Error('Unable to verify Firefox versions, HTTP ' + versions.status);
  return {
    exists: true,
    url: r.data.url,
    slug: r.data.slug,
    status: r.data.status,
    policy: r.data.has_privacy_policy,
    versions: versions.data.results
      .map((v) => ({
        version: v.version,
        channel: v.channel,
        status: v.file?.status,
        hasSource: !!v.source,
        id: v.id,
      }))
      .slice(0, 4),
  };
}

export async function submitChrome(dir, version, { draft = false } = {}) {
  const token = await oauth();
  const status = await chromeStatus(token);
  if (status.blocked) throw Error('Resolve the Chrome dashboard warning before publishing.');
  if (status.live?.versions.includes(version) || status.submitted?.versions.includes(version))
    return 'Already published or submitted.';
  if (status.submitted && !['REJECTED', 'CANCELLED'].includes(status.submitted.state))
    throw Error('Check the existing Chrome submission before uploading another version.');
  if (!draft) {
    if (!status.live)
      throw Error(
        'Finish the first private Chrome listing in the dashboard before submitting updates.',
      );
    const upload = await chromeRequest(token, 'upload', {
      method: 'POST',
      headers: { 'content-type': 'application/zip' },
      body: readFileSync(join(dir, 'build', 'sift-' + version + '-chrome.zip')),
    });
    let state = upload.uploadState;
    for (let i = 0; state === 'UPLOAD_IN_PROGRESS' && i < 30; i++) {
      await sleep(2500);
      state = (await chromeStatus(token)).lastUpload;
    }
    if (state !== 'SUCCEEDED' && state !== 'UPLOAD_SUCCESS' && state !== 'UPLOAD_SUCCEEDED')
      throw Error(
        'Chrome package upload state: ' + state + '. Inspect the dashboard before retrying.',
      );
    if (upload.crxVersion && upload.crxVersion !== version)
      throw Error('Chrome reported a different version.');
  }
  const result = await chromeRequest(token, 'publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ publishType: 'DEFAULT_PUBLISH', blockOnWarnings: true }),
  });
  return result.state;
}

export async function submitFirefox(dir, version, { first = false } = {}) {
  const keys = account('firefox');
  const status = await firefoxStatus(keys);
  if (status.versions?.some((v) => v.version === version))
    return 'Already submitted. Check the version and source in Developer Hub.';
  if (!status.exists && !first) throw Error('Could not find the existing Sift Firefox listing.');
  if (status.exists && first)
    throw Error('The Firefox listing already exists. Refusing to replace its metadata.');
  const metadata = JSON.parse(readFileSync(join(dir, 'store/amo-metadata.json'), 'utf8'));
  metadata.description = {
    'en-US': readFileSync(join(dir, 'store/description.txt'), 'utf8').trim(),
  };
  const metaFile = join(dir, 'build', 'amo-upload.json');
  writeFileSync(metaFile, JSON.stringify(first ? metadata : { version: metadata.version }));
  const source = join(dir, 'build', 'sift-' + version + '-sources.zip');
  if (!existsSync(source)) throw Error('Missing Firefox reviewer archive');
  const args = [
    join(dir, 'node_modules/web-ext/bin/web-ext.js'),
    'sign',
    '--no-input',
    '--no-config-discovery',
    '--channel',
    'listed',
    '--source-dir',
    join(dir, 'build/firefox-mv2-release'),
    '--approval-timeout',
    '0',
    '--amo-metadata',
    metaFile,
    '--upload-source-code',
    source,
  ];
  const run = spawnSync(process.execPath, args, {
    cwd: dir,
    encoding: 'utf8',
    timeout: 390000,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      WEB_EXT_API_KEY: keys.AMO_JWT_ISSUER,
      WEB_EXT_API_SECRET: keys.AMO_JWT_SECRET,
    },
  });
  if (run.status !== 0) {
    const log = (run.stdout + '\n' + run.stderr)
      .replaceAll(keys.AMO_JWT_ISSUER, '[redacted]')
      .replaceAll(keys.AMO_JWT_SECRET, '[redacted]');
    throw Error(
      'Mozilla submission failed. Verify the dashboard before retrying.\n' + log.slice(-1800),
    );
  }
  return 'Submitted as listed with reviewer source. Approval is asynchronous.';
}

export async function firefoxListing(dir) {
  const keys = account('firefox');
  const status = await firefoxStatus(keys);
  if (status.slug !== 'sift-daily-feed-limits')
    throw Error('Confirm the Sift listing slug before updating its assets.');
  const checked = async (path, options) => {
    const response = await amo(amoBase + path, options, keys);
    if (!response.ok)
      throw Error(
        'Mozilla ' +
          path +
          ' returned HTTP ' +
          response.status +
          ': ' +
          JSON.stringify(response.data).slice(0, 440),
      );
    return response.data;
  };
  const policy = readFileSync(join(dir, 'PRIVACY.md'), 'utf8').trim();
  await checked('eula_policy/', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ privacy_policy: { 'en-US': policy } }),
  });
  const image = (name, path, field) => {
    const form = new FormData();
    form.set(field, new Blob([readFileSync(path)], { type: 'image/png' }), name);
    return form;
  };
  await checked('', {
    method: 'PATCH',
    body: image('icon.png', join(dir, 'public/icon/128.png'), 'icon'),
  });
  const current = await checked('?filter=all', {});
  for (const [i, name] of ['01-limits.png', '02-filters.png'].entries()) {
    if (current.previews?.length > i) continue;
    const body = image(name, join(dir, 'build/store', name), 'image');
    body.set('position', String(i + 1));
    await checked('previews/', { method: 'POST', body });
  }
  const saved = await checked('?filter=all', {});
  return {
    guid: saved.guid,
    policy: saved.has_privacy_policy,
    previews: saved.previews?.length,
    url: saved.url,
  };
}
