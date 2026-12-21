import { sites, type Metered, type Site } from './sites.ts';

export type Mode = 'limit' | 'block' | 'off';
export type KeyStorage = 'session' | 'keychain';
export type Settings = {
  keyStorage?: KeyStorage;
  redditBatch?: number;
  modes: Record<Site, Mode>;
  limit: number;
  separate: boolean;
  limits: Record<Metered, number>;
  include: string;
  exclude: string;
  quiet: boolean;
  deduplicate: boolean;
  bait: boolean;
  russian: boolean;
  history: boolean;
  engine: 'keywords' | 'local' | 'haiku';
  instructions: string;
};

export const defaultRedditBatch = 3;

export const defaults: Settings = {
  modes: { x: 'limit', reddit: 'limit', hn: 'limit', linkedin: 'limit', instagram: 'block' },
  limit: 20,
  redditBatch: defaultRedditBatch,
  separate: false,
  limits: { x: 5, reddit: 5, hn: 5, linkedin: 5 },
  include: '',
  exclude: '',
  quiet: true,
  deduplicate: true,
  bait: true,
  russian: false,
  history: true,
  engine: 'keywords',
  instructions: '',
};

export function dayKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
}

export type Candidate = { id: string; link?: string };
export type Ledger = { day: string; seen: (Candidate & { site: Metered })[] };
export function today(ledger?: Ledger, day = dayKey()): Ledger {
  return ledger?.day === day ? ledger : { day, seen: [] };
}

export function remaining(settings: Settings, ledger: Ledger, site: Metered) {
  return settings.separate
    ? settings.limits[site] - ledger.seen.filter((record) => record.site === site).length
    : settings.limit - ledger.seen.length;
}

// The badge and the popup must count the same sites, including after a mode change.
export function allowance(settings: Settings, ledger: Ledger) {
  const limited = sites.filter(
    (site): site is Metered => site !== 'instagram' && settings.modes[site] === 'limit',
  );
  if (!limited.length) return { total: 0, left: 0 };
  if (!settings.separate)
    return { total: settings.limit, left: Math.max(0, settings.limit - ledger.seen.length) };
  return {
    total: limited.reduce((sum, site) => sum + settings.limits[site], 0),
    left: limited.reduce((sum, site) => sum + Math.max(0, remaining(settings, ledger, site)), 0),
  };
}

export function redditCount(ledger: Ledger) {
  return ledger.seen.filter((entry) => entry.site === 'reddit').length;
}

export type Verdict = 'show' | 'duplicate' | 'end' | 'pause';
export function admit(
  settings: Settings,
  ledger: Ledger,
  site: Metered,
  batch: Candidate[],
  redditThrough?: number,
) {
  const seen = [...ledger.seen];
  let left = remaining(settings, ledger, site);
  let room =
    site === 'reddit' && redditThrough !== undefined
      ? redditThrough - redditCount(ledger)
      : Infinity;
  let paused = false;
  const verdicts = batch.map(({ id, link }): Verdict => {
    if (paused) return 'pause';
    if (seen.some((item) => item.site === site && item.id === id)) return 'show';
    if (settings.deduplicate && link && seen.some((item) => item.link === link)) return 'duplicate';
    if (left <= 0) return 'end';
    if (room <= 0) {
      paused = true;
      return 'pause';
    }
    room--;
    left--;
    seen.push({ site, id, link });
    return 'show';
  });
  return { ledger: { day: ledger.day, seen }, verdicts };
}

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function terms(raw: string) {
  return raw
    .split(/[,\n]/)
    .map(normalize)
    .filter(Boolean)
    .map((term) => {
      const safe = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return {
        term,
        pattern: new RegExp('(?:^|[^\\p{L}\\p{N}])' + safe + '(?=$|[^\\p{L}\\p{N}])', 'u'),
      };
    });
}

const bait =
  /\bagree\?\s*$|\b(?:repost (?:this )?if you|comment [“"'‘]?\w+[”"'’]? (?:below )?(?:and i(?:’|'| wi)ll|to (?:get|receive))|you won.t believe what|like (?:and|&) (?:share|retweet|repost)|follow (?:me )?for more)\b/i;

export function matchingTerm(raw: string, value: string) {
  const text = normalize(value);
  return terms(raw).find(({ pattern }) => pattern.test(text))?.term;
}

export function makeFilter(settings: Settings) {
  const include = terms(settings.include);
  const exclude = terms(settings.exclude);
  return (raw: string, semantic = false) => {
    const text = normalize(raw);
    if (exclude.some(({ pattern }) => pattern.test(text))) return 'muted';
    if (settings.bait && bait.test(text)) return 'bait';
    if (!semantic && include.length && !include.some(({ pattern }) => pattern.test(text))) {
      // Short clips often provide only a caption. This is a script hint, not language detection.
      const cyrillic = settings.russian && (text.match(/[а-яё]/gu)?.length ?? 0) >= 5;
      if (!cyrillic) return 'off-topic';
    }
    return 'keep';
  };
}

// Only deduplicate external article links. Never merge different posts on a platform.
export function canonicalLink(href: string) {
  try {
    const url = new URL(href);
    if (
      !/^https?:$/.test(url.protocol) ||
      /(^|\.)(x\.com|twitter\.com|t\.co|reddit\.com|redd\.it|linkedin\.com|instagram\.com|news\.ycombinator\.com)$/.test(
        url.hostname,
      )
    )
      return;
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_.*|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.hostname.replace(/^www\./, '') + url.pathname.replace(/\/$/, '') + url.search;
  } catch {
    return;
  }
}

export async function digest(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash, 0, 16), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}
