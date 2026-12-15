import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHmac, randomUUID } from 'node:crypto';

// No credentials are needed to build, test, or use Sift. Read only the account
// credentials requested by a local maintainer, never any other extension's ID.
export function account(store) {
  const names =
    store === 'chrome'
      ? ['CHROME_CLIENT_ID', 'CHROME_CLIENT_SECRET', 'CHROME_REFRESH_TOKEN']
      : ['AMO_JWT_ISSUER', 'AMO_JWT_SECRET'];
  if (names.every((key) => process.env[key]))
    return Object.fromEntries(names.map((k) => [k, process.env[k]]));
  const file = join(homedir(), '.config', 'sift', 'release.json');
  if (!existsSync(file)) throw Error('Missing local release configuration. See RELEASING.md.');
  const { dopplerDirectory, project, config } = JSON.parse(readFileSync(file, 'utf8'));
  let values;
  try {
    values = JSON.parse(
      execFileSync(
        'doppler',
        [
          'secrets',
          'get',
          ...names,
          '--project',
          project,
          '--config',
          config,
          '--json',
          '--no-read-env',
        ],
        { cwd: dopplerDirectory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      ),
    );
  } catch {
    throw Error('Could not read the selected ' + store + ' publishing credentials from Doppler.');
  }
  if (names.some((k) => !values[k]?.computed)) throw Error('Incomplete ' + store + ' credentials.');
  return Object.fromEntries(names.map((k) => [k, values[k].computed]));
}

export async function oauth() {
  const keys = account('chrome');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: keys.CHROME_CLIENT_ID,
      client_secret: keys.CHROME_CLIENT_SECRET,
      refresh_token: keys.CHROME_REFRESH_TOKEN,
    }),
  });
  const result = await res.json();
  if (!res.ok || !result.access_token)
    throw Error(
      'Chrome OAuth failed (' + res.status + ', ' + (result.error || 'no access token') + ').',
    );
  return result.access_token;
}

export function amoToken(keys) {
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const payload =
    encode({ alg: 'HS256', typ: 'JWT' }) +
    '.' +
    encode({ iss: keys.AMO_JWT_ISSUER, jti: randomUUID(), iat, exp: iat + 90 });
  return (
    'JWT ' +
    payload +
    '.' +
    createHmac('sha256', keys.AMO_JWT_SECRET).update(payload).digest('base64url')
  );
}
export async function amo(path, options = {}, keys = account('firefox')) {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('..'))
    throw Error('Invalid AMO path');
  const res = await fetch('https://addons.mozilla.org/api/v5' + path, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
    headers: { ...options.headers, authorization: amoToken(keys) },
  });
  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data };
}
