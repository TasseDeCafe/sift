import { browser } from 'wxt/browser';
import { article, changeReading, listLimit, type Article, type ReadingEdit } from './reading';
import type { MacCommand, MacResult } from './sync-types';

type Exchange = (command: MacCommand) => Promise<MacResult>;
export type ReadingResult = { added: number } | { error: string };

export async function savedArticles(): Promise<Article[]> {
  return ((await browser.storage.local.get('readingList')).readingList as Article[]) ?? [];
}

// Called only on the background queue. Reapply just the user's edit on a
// concurrent change. The first connection imports local links once, shared copies win.
export async function updateLibrary(
  exchange: Exchange,
  edit?: ReadingEdit,
  remoteVersion?: string,
): Promise<ReadingResult> {
  const local = browser.storage.local;
  const state = await local.get(['readingList', 'readingVersion', 'readingIssue', 'macVersion']);
  const list = (state.readingList as Article[] | undefined) ?? [];
  const version = state.readingVersion as string | undefined;
  if (state.macVersion && edit && !version)
    remoteVersion = (await exchange({ action: 'read' })).readingVersion;
  const shared = !!state.macVersion && !!(remoteVersion || version);
  if (!edit && remoteVersion === version && !state.readingIssue) return { added: 0 };
  let current = list;
  let base = version;
  if (shared && (!base || (remoteVersion && remoteVersion !== base))) {
    const remote = await exchange({ action: 'library' });
    if (!remote.articles || !remote.readingVersion) throw Error('Missing reading list');
    current = remote.articles;
    base = remote.readingVersion;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    // Reject unsafe destinations before copying a shared list into the browser.
    if (current !== list && current.some((a) => article(a)?.url !== a.url))
      throw Error('Invalid article');
    const merged =
      shared && !version ? changeReading(current, { action: 'add', items: list }) : current;
    const next = edit ? changeReading(merged, edit) : merged;
    if (new TextEncoder().encode(JSON.stringify(next)).length > listLimit)
      return {
        error: 'Reading list full. Export your list and remove some articles to make room.',
      };
    if (shared && next !== current) {
      const result = await exchange({ action: 'library', version: base, articles: next });
      if (!result.readingVersion) throw Error('Missing reading version');
      base = result.readingVersion;
      if (result.conflict) {
        if (!result.articles) throw Error('Missing reading list');
        current = result.articles;
        continue;
      }
    }
    if (next !== list || base !== version || state.readingIssue) {
      await local.set({ readingList: next, readingVersion: base ?? null, readingIssue: false });
    }
    return { added: Math.max(0, next.length - merged.length) };
  }
  throw Error('Concurrent reading list edits');
}
