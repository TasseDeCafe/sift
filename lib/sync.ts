import { browser } from 'wxt/browser';
import { dayKey, type Settings } from './policy';
import { updateReview, type Review } from './review';
import { updateLibrary } from './library';
import { snapshot } from './storage';
import { SyncError, transportIssue } from './sync-errors';
import type { Edit, MacCommand, MacResult, SharedRules } from './sync-types';

type Snapshot = Awaited<ReturnType<typeof snapshot>>;

export const syncPermission = { permissions: ['nativeMessaging' as const] };

// Keep a positive list at the native boundary. No key, account setting or
// permission can move from one browser to another through this request.
export function sharedRules(s: SharedRules): SharedRules {
  const {
    modes,
    limit,
    separate,
    limits,
    include,
    exclude,
    quiet,
    deduplicate,
    bait,
    russian,
    history,
    instructions,
  } = s;
  return {
    modes,
    limit,
    separate,
    limits,
    include,
    exclude,
    quiet,
    deduplicate,
    bait,
    russian,
    history,
    instructions,
  };
}

export async function exchange(sync: MacCommand): Promise<MacResult> {
  let reply;
  try {
    reply = await browser.runtime.sendNativeMessage('app.sift.keychain', {
      operation: 'sync',
      sync,
    });
  } catch (error) {
    throw new SyncError(transportIssue(error));
  }
  if (reply == null) throw new SyncError('startup');
  if (reply.error === 'denied' || reply.error === 'storage' || reply.error === 'invalid')
    throw new SyncError(reply.error);
  if (!reply.sync?.version || !reply.sync.rules || !Array.isArray(reply.sync.ledger?.seen))
    throw new SyncError('incompatible');
  return reply.sync;
}

// All mirror writes are serialized by the background. Never import a delayed
// response from an AI request into a browser's current settings or counter.
export async function mirror(
  local: Snapshot,
  result: MacResult,
  extra: Record<string, unknown> = {},
) {
  const writes: Record<string, unknown> = { ...extra };
  if (result.version !== local.macVersion) {
    writes.macVersion = result.version;
    writes.settings = { ...local.settings, ...sharedRules(result.rules) };
  }
  if (
    result.ledger.day !== local.ledger.day ||
    JSON.stringify(result.ledger.seen) !== JSON.stringify(local.ledger.seen)
  ) {
    writes.ledger = result.ledger;
  }
  if (local.syncFailed) writes.syncFailed = false;
  if (Object.keys(writes).length) await browser.storage.local.set(writes);
  // Older helpers have no library. A reading-list failure never pauses feed accounting.
  if (
    result.readingVersion &&
    (result.readingVersion !== local.readingVersion || local.readingIssue)
  ) {
    try {
      const reading = await updateLibrary(exchange, undefined, result.readingVersion);
      if ('error' in reading) throw Error(reading.error);
    } catch {
      await browser.storage.local.set({ readingIssue: true });
    }
  }
}

export async function join(local: Snapshot) {
  if (local.macVersion) {
    await mirror(local, await exchange({ action: 'read' }));
    return true;
  }
  const old = await browser.storage.local.get('review');
  const items = local.settings.history ? updateReview(old.review as Review | undefined).items : [];
  const result = await exchange({
    action: 'join',
    rules: sharedRules(local.settings),
    ledger: local.ledger,
    day: dayKey(),
    items,
  });
  await mirror(local, result, { review: null, syncFailed: false });
  return true;
}

export async function unlink(local: Snapshot) {
  // Take the last known allowance with us even if the helper was uninstalled.
  if (local.macVersion) {
    try {
      await mirror(local, await exchange({ action: 'read' }));
    } catch {
      /* The local mirror is still usable. */
    }
    await browser.storage.local.remove([
      'macVersion',
      'syncFailed',
      'readingVersion',
      'readingIssue',
    ]);
  }
  return true;
}

function apply(s: Settings, patch: Edit): Settings {
  return {
    ...s,
    ...patch,
    modes: { ...s.modes, ...patch.modes },
    limits: { ...s.limits, ...patch.limits },
  };
}

export async function save(local: Snapshot, patch: Edit) {
  const next = apply(local.settings, patch);
  const revision = Date.now();
  if (!local.macVersion) {
    await browser.storage.local.set({ settings: next, revision });
    if (!next.history) await browser.storage.local.remove('review');
    return true;
  }
  let version = local.macVersion;
  let rules = sharedRules(next);
  // Retry only the fields edited here. The other browser may have changed a
  // different site's mode while this form was open.
  for (let n = 0; n < 4; n++) {
    const result = await exchange({ action: 'update', version, rules });
    if (!result.conflict) {
      await mirror({ ...local, settings: next }, result, {
        settings: { ...next, ...sharedRules(result.rules) },
        revision,
      });
      return true;
    }
    version = result.version;
    rules = sharedRules(apply({ ...local.settings, ...sharedRules(result.rules) }, patch));
  }
  throw Error('Concurrent edits');
}
