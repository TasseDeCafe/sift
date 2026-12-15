import type { Metered, Site } from './sites.ts';

export type Mode = 'limit' | 'block' | 'off';
export type KeyStorage = 'session' | 'keychain';
export type Settings = {
  keyStorage?: KeyStorage;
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

export const defaults: Settings = {
  modes: { x: 'limit', reddit: 'limit', hn: 'limit', linkedin: 'limit', instagram: 'block' },
  limit: 20,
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

export type Verdict = 'show' | 'duplicate' | 'end';
export function admit(settings: Settings, ledger: Ledger, site: Metered, batch: Candidate[]) {
  const seen = [...ledger.seen];
  let left = remaining(settings, ledger, site);
  const verdicts = batch.map(({ id, link }): Verdict => {
    if (seen.some((item) => item.site === site && item.id === id)) return 'show';
    if (settings.deduplicate && link && seen.some((item) => item.link === link)) return 'duplicate';
    if (left <= 0) return 'end';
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
