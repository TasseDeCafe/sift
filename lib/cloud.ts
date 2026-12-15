import { browser } from 'wxt/browser';
import { cachedBatch } from './shared-cache';
import { exchange } from './sync';
import { askHaiku, HaikuError, modelId, systemPrompt, type Label } from './haiku';
import { classifyWithKeychain, KeychainError } from './keychain';
import { cloudPermissions } from './connection';
import { dayKey, digest, remaining } from './policy';
import { snapshot } from './storage';
import type { Metered } from './sites';

const cache = new Map<string, Label>();

// The background checks consent for each batch, then uses the selected transport.
// Neither credentials nor raw responses are ever returned to a feed tab.
export async function cloudBatch(site: Metered, texts: string[], version?: string) {
  const { settings, ledger, macVersion, syncFailed } = await snapshot();
  if (
    version !== macVersion ||
    syncFailed ||
    settings.engine !== 'haiku' ||
    !settings.instructions.trim() ||
    settings.modes[site] !== 'limit' ||
    remaining(settings, ledger, site) <= 0 ||
    !Array.isArray(texts) ||
    texts.length > 8 ||
    !texts.length ||
    texts.some((t) => typeof t !== 'string' || t.length > 2000)
  )
    return null;
  const session = browser.storage.session;
  const storage = settings.keyStorage ?? 'session';
  if (!(await browser.permissions.contains(cloudPermissions(storage)))) return null;
  if (
    storage === 'keychain' &&
    (await browser.storage.local.get('keychainDisconnected')).keychainDisconnected
  )
    return null;
  let sessionKey: string | undefined;
  if (storage !== 'keychain') {
    const { haikuKey } = await session.get('haikuKey');
    if (typeof haikuKey !== 'string' || !haikuKey) return null;
    sessionKey = haikuKey;
  }
  const compute = async (batch: string[]) => {
    // A competing browser may have held a reservation while access changed.
    const current = await snapshot();
    if (
      current.macVersion !== macVersion ||
      current.settings.engine !== 'haiku' ||
      current.settings.instructions !== settings.instructions ||
      (current.settings.keyStorage ?? 'session') !== storage ||
      !(await browser.permissions.contains(cloudPermissions(storage)))
    )
      throw Error('Access changed');
    if (storage === 'keychain') {
      if ((await browser.storage.local.get('keychainDisconnected')).keychainDisconnected)
        throw Error('Disconnected');
      return classifyWithKeychain(batch, settings.instructions);
    }
    if (!sessionKey || (await session.get('haikuKey')).haikuKey !== sessionKey)
      throw Error('Key changed');
    return askHaiku(batch, settings.instructions, sessionKey);
  };
  try {
    if (macVersion) {
      const results = await cachedBatch(
        macVersion,
        texts,
        modelId,
        systemPrompt(settings.instructions),
        exchange,
        compute,
      );
      await session.remove('haikuError');
      return results;
    }
    const keys = await Promise.all(
      texts.map((text) => digest(JSON.stringify([dayKey(), storage, settings.instructions, text]))),
    );
    const previous = keys.map((key) => cache.get(key));
    const unknown = texts.filter((_, i) => !previous[i]);
    if (!unknown.length) return previous;
    const fresh = await compute(unknown);
    await session.remove('haikuError');
    let next = 0;
    return keys.map((key, i) => {
      const label = previous[i] ?? fresh[next++]!;
      if (cache.size >= 400) cache.delete(cache.keys().next().value!);
      cache.set(key, label);
      return label;
    });
  } catch (error) {
    const problem =
      error instanceof KeychainError
        ? error.message
        : error instanceof HaikuError
          ? 'Anthropic returned HTTP ' + error.status + '. Check your API access and credits.'
          : 'No usable response from Haiku. Check your connection or try again later.';
    await session.set({ haikuError: problem });
    return null;
  }
}
