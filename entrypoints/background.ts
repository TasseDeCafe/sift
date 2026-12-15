import { browser } from 'wxt/browser';
import { admit, dayKey } from '../lib/policy';
import { snapshot } from '../lib/storage';
import { cloudBatch } from '../lib/cloud';
import { feedFor, hosts } from '../lib/sites';
import { updateReview, type Review } from '../lib/review';
import { exchange, join, mirror, save, unlink } from '../lib/sync';
import { SyncError } from '../lib/sync-errors';
import type { Request, CacheCommand } from '../lib/sync-types';

async function localCache(request: CacheCommand) {
  const { settings, macVersion } = await snapshot();
  if (
    !macVersion ||
    request.version !== macVersion ||
    settings.engine !== 'local' ||
    !['claim', 'finish', 'release'].includes(request.action)
  )
    return null;
  const { hits, waiting, conflict } = await exchange(request);
  return { hits, waiting, conflict };
}

async function handle(message: Request) {
  const local = browser.storage.local;
  const state = await snapshot();
  const { settings, ledger, macVersion } = state;
  const day = dayKey();
  try {
    switch (message.type) {
      case 'join':
        return await join(state);
      case 'unlink':
        return await unlink(state);
      case 'save':
        return await save(state, message.patch);
      case 'pull':
        if (macVersion) await mirror(state, await exchange({ action: 'read' }));
        return true;
      case 'cleanup': {
        const data = await local.get(['review', 'ledger']);
        const expired = ['review', 'ledger'].filter(
          (key) => data[key] && (data[key] as Review).day !== day,
        );
        if (expired.length) await local.remove(expired);
        if (macVersion) await mirror(state, await exchange({ action: 'read' }));
        return true;
      }
      case 'review':
        if (macVersion) {
          const result = await exchange({ action: 'review' });
          await mirror(state, result);
          return { day: result.ledger.day, items: result.items ?? [] };
        }
        return updateReview((await local.get('review')).review as Review | undefined);
      case 'clearReview':
        if (macVersion) await mirror(state, await exchange({ action: 'clear' }));
        await local.remove('review');
        return true;
      case 'hide': {
        if (
          !settings.history ||
          settings.modes[message.site] !== 'limit' ||
          message.version !== macVersion
        )
          return false;
        if (macVersion) {
          const result = await exchange({
            action: 'hide',
            version: macVersion,
            items: message.items,
            day,
          });
          await mirror(state, result);
          return true;
        }
        const previous = (await local.get('review')).review as Review | undefined;
        const review = updateReview(previous, message.items);
        if (JSON.stringify(review) !== JSON.stringify(previous)) await local.set({ review });
        return true;
      }
      case 'admit': {
        if (settings.modes[message.site] !== 'limit' || message.version !== macVersion) return null;
        if (macVersion) {
          const result = await exchange({
            action: 'admit',
            version: macVersion,
            day,
            batch: message.batch.map((item) => ({ ...item, site: message.site })),
          });
          await mirror(state, result);
          return result.verdicts ?? null;
        }
        const result = admit(settings, ledger, message.site, message.batch);
        if (result.ledger.seen.length !== ledger.seen.length)
          await local.set({ ledger: result.ledger });
        return result.verdicts;
      }
    }
  } catch (error) {
    // Never start a second allowance when the shared store is unavailable.
    if (macVersion && !state.syncFailed) await local.set({ syncFailed: true });
    throw error;
  }
}

export default defineBackground(() => {
  let queue: Promise<unknown> = handle({ type: 'cleanup' }).catch(() => {});
  browser.runtime.onMessage.addListener((message: Request, sender, sendResponse) => {
    if (message.type === 'options') {
      void browser.runtime.openOptionsPage();
      return;
    }
    if ('site' in message) {
      if (!sender.url || !hosts[message.site]?.includes(new URL(sender.url).hostname)) return;
      if (message.type === 'haiku' || message.type === 'localCache') {
        if (feedFor(new URL(sender.url)) !== message.site) return;
        const work =
          message.type === 'haiku'
            ? cloudBatch(message.site, message.texts, message.version)
            : localCache(message.request);
        void work.then(sendResponse).catch(() => sendResponse(null));
        return true;
      }
    } else if (
      !['pull', 'cleanup'].includes(message.type) &&
      !sender.url?.startsWith(browser.runtime.getURL('/'))
    )
      return;
    queue = queue
      .then(() => handle(message))
      .then(sendResponse, (error: unknown) => {
        if (message.type === 'join' || message.type === 'pull') {
          sendResponse({ issue: error instanceof SyncError ? error.issue : 'local' });
        } else sendResponse(null);
      });
    return true;
  });
});
