import { browser } from 'wxt/browser';
import { admit, dayKey, type Candidate } from '../lib/policy';
import { snapshot } from '../lib/storage';
import { cloudBatch } from '../lib/cloud';
import { feedFor, hosts, type Metered } from '../lib/sites';
import { updateReview, type Hidden, type Review } from '../lib/review';

type Request =
  | { type: 'options' | 'cleanup' | 'clearReview' }
  | { type: 'admit'; site: Metered; batch: Candidate[] }
  | { type: 'haiku'; site: Metered; texts: string[] }
  | { type: 'hide'; site: Metered; items: Hidden[] };

async function handle(message: Request) {
  const local = browser.storage.local;
  const { settings, ledger } = await snapshot();
  switch (message.type) {
    case 'clearReview':
      await local.remove('review');
      return true;
    case 'cleanup': {
      const data = await local.get(['review', 'ledger']);
      const expired = ['review', 'ledger'].filter(
        (key) => data[key] && (data[key] as Review).day !== dayKey(),
      );
      if (expired.length) await local.remove(expired);
      return true;
    }
    case 'hide': {
      if (!settings.history || settings.modes[message.site] !== 'limit') return false;
      const previous = (await local.get('review')).review as Review | undefined;
      const review = updateReview(previous, message.items);
      if (JSON.stringify(review) !== JSON.stringify(previous)) await local.set({ review });
      return true;
    }
    case 'admit': {
      if (settings.modes[message.site] !== 'limit') return null;
      const result = admit(settings, ledger, message.site, message.batch);
      if (result.ledger.seen.length !== ledger.seen.length)
        await local.set({ ledger: result.ledger });
      return result.verdicts;
    }
  }
}

// Keep read/check/write atomic across tabs. Only this context writes the ledger and history.
export default defineBackground(() => {
  let queue: Promise<unknown> = handle({ type: 'cleanup' }).catch(() => {});
  browser.runtime.onMessage.addListener((message: Request, sender, sendResponse) => {
    if (message.type === 'options') {
      void browser.runtime.openOptionsPage();
      return;
    }
    if (
      'site' in message &&
      (!sender.url || !hosts[message.site]?.includes(new URL(sender.url).hostname))
    )
      return;
    if (message.type === 'haiku') {
      if (!sender.url || feedFor(new URL(sender.url)) !== message.site) return;
      void cloudBatch(message.site, message.texts)
        .then(sendResponse)
        .catch(() => sendResponse(null));
      return true;
    }
    queue = queue
      .then(() => handle(message))
      .then(sendResponse)
      .catch(() => sendResponse(null));
    return true;
  });
});
