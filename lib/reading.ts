import { feedFor } from './sites.ts';

export type Article = {
  url: string;
  title: string;
  note: string;
  savedAt: number;
  openedAt?: number;
  readAt?: number;
  snoozedUntil?: number;
};
export type ReadingEdit =
  | { action: 'add'; items: Article[] }
  | { action: 'edit'; url: string; title: string; note: string }
  | { action: 'open' | 'read' | 'unread' | 'snooze' | 'restore' | 'remove'; url: string };

export const listLimit = 512 * 1024;
export const titleLimit = 300;
export const noteLimit = 1000;

export function articleUrl(raw: string) {
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || feedFor(url)) return;
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.*|fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    if (url.href.length <= 4096) return url.href;
  } catch {
    return;
  }
}

// Keep the actual destination (including a section anchor) separate from the duplicate key.
export function articleKey(href: string) {
  const url = new URL(href);
  url.hash = '';
  url.searchParams.sort();
  return url.href;
}

export function domain(href: string) {
  return new URL(href).hostname.replace(/^www\./, '');
}

function guessTitle(href: string) {
  const url = new URL(href);
  const slug = url.pathname.split('/').filter(Boolean).pop();
  if (!slug || /^\d+$/.test(slug)) return domain(href) + url.search;
  let title = slug;
  try {
    title = decodeURIComponent(slug);
  } catch {
    // A literal percent in a slug is fine.
  }
  title = title.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ');
  return title.charAt(0).toUpperCase() + title.slice(1);
}

function clean(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().slice(0, limit).toWellFormed() : '';
}

function timestamp(value: unknown) {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 8640000000000000
    ? value
    : undefined;
}

export function article(input: Partial<Article>, now = Date.now()): Article | undefined {
  const url = typeof input?.url === 'string' && articleUrl(input.url);
  if (!url) return;
  const readAt = timestamp(input.readAt);
  return {
    url,
    title: clean(input.title, titleLimit) || clean(guessTitle(url), titleLimit) || domain(url),
    note: clean(input.note, noteLimit),
    savedAt: timestamp(input.savedAt) ?? now,
    openedAt: timestamp(input.openedAt),
    readAt,
    snoozedUntil: readAt ? undefined : timestamp(input.snoozedUntil),
  };
}

export function parseLinks(text: string) {
  const input = text.trim();
  const items: Article[] = [];
  let skipped = 0;
  const now = Date.now();
  function add(raw: Partial<Article>) {
    const item = article(raw, now);
    if (item) items.push(item);
    else skipped++;
  }
  if (input.startsWith('[') || input.startsWith('{')) {
    const data = JSON.parse(input);
    if (!Array.isArray(data)) throw Error('Expected an array');
    for (const value of data) add(typeof value === 'string' ? { url: value } : value);
  } else {
    for (const line of input.split(/\r?\n/)) {
      const match = line.match(/^\s*(https?:\/\/\S+)(?:\s+(.+))?/i);
      if (match) add({ url: match[1], note: match[2] });
      else if (line.trim()) skipped++;
    }
  }
  return { items, skipped };
}

export function readingState(item: Article, now = Date.now()) {
  if (item.readAt) return 'Read';
  if (item.snoozedUntil && item.snoozedUntil > now) return 'Snoozed';
  return item.openedAt ? 'Reading' : 'Unread';
}

export function changeReading(list: Article[], edit: ReadingEdit, now = Date.now()): Article[] {
  if (edit.action === 'add') {
    const seen = new Set(list.map((item) => articleKey(item.url)));
    const added: Article[] = [];
    for (const raw of edit.items) {
      const item = article(raw, now);
      if (!item) throw Error('Invalid article');
      const key = articleKey(item.url);
      if (seen.has(key)) continue;
      seen.add(key);
      added.push(item);
    }
    return added.length ? [...added, ...list] : list;
  }
  const i = list.findIndex((item) => item.url === edit.url);
  const item = list[i];
  if (!item) throw Error('Article no longer saved');
  const next = list.slice();
  switch (edit.action) {
    case 'remove':
      next.splice(i, 1);
      break;
    case 'edit':
      next[i] = {
        ...item,
        title: clean(edit.title, titleLimit) || item.title,
        note: clean(edit.note, noteLimit),
      };
      break;
    case 'open':
      if (item.readAt || (item.openedAt && !item.snoozedUntil)) return list;
      next[i] = { ...item, openedAt: item.openedAt ?? now, snoozedUntil: undefined };
      break;
    case 'read':
      next[i] = { ...item, readAt: now, snoozedUntil: undefined };
      break;
    case 'unread':
      next[i] = { ...item, readAt: undefined, openedAt: undefined, snoozedUntil: undefined };
      break;
    case 'snooze':
      const tomorrow = new Date(now);
      tomorrow.setHours(24, 0, 0, 0);
      next[i] = { ...item, snoozedUntil: tomorrow.getTime() };
      break;
    case 'restore':
      next[i] = { ...item, snoozedUntil: undefined };
      break;
  }
  return next;
}

// Rank once per local day. Opening a suggestion won't reshuffle today's choices.
export function suggestions(list: Article[], date = new Date()) {
  const midnight = new Date(date).setHours(0, 0, 0, 0);
  const eligible = list.filter((a) => !a.readAt && (a.snoozedUntil ?? 0) <= date.getTime());
  const ranked = eligible
    .map((item) => {
      let score = 0;
      for (const char of item.url + midnight)
        score = Math.imul(score ^ char.charCodeAt(0), 16777619);
      return { item, score };
    })
    .sort((a, b) => a.score - b.score)
    .map((r) => r.item);
  const recent = [...ranked].sort((a, b) => b.savedAt - a.savedAt);
  const started = ranked
    .filter((a) => a.openedAt && a.openedAt < midnight)
    .sort((a, b) => b.openedAt! - a.openedAt!)[0];
  const newest = new Set(recent.slice(0, Math.ceil(recent.length / 2)));
  const picks = new Set<Article>();
  if (started) picks.add(started);
  for (const fresh of [false, true]) {
    const choice = ranked.find((a) => !picks.has(a) && newest.has(a) === fresh);
    if (choice) picks.add(choice);
  }
  return [...new Set([...picks, ...ranked])].slice(0, 3);
}
