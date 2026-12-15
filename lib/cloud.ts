import { browser } from 'wxt/browser';
import { askHaiku, HaikuError, type Label } from './haiku';
import { classifyWithKeychain, KeychainError } from './keychain';
import { cloudPermissions } from './connection';
import { dayKey, digest, remaining } from './policy';
import { snapshot } from './storage';
import type { Metered } from './sites';

const cache = new Map<string, Label>();

// The background checks consent for each batch, then uses the selected transport.
// Neither credentials nor raw responses are ever returned to a feed tab.
export async function cloudBatch(site: Metered, texts: string[]) {
  const { settings, ledger } = await snapshot();
  if (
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
  let sessionKey: string | undefined;
  if (storage !== 'keychain') {
    const { haikuKey } = await session.get('haikuKey');
    if (typeof haikuKey !== 'string' || !haikuKey) return null;
    sessionKey = haikuKey;
  }
  try {
    const keys = await Promise.all(
      texts.map((text) => digest(JSON.stringify([dayKey(), storage, settings.instructions, text]))),
    );
    const previous = keys.map((key) => cache.get(key));
    const unknown = texts.filter((_, i) => !previous[i]);
    if (!unknown.length) return previous;
    const fresh = sessionKey
      ? await askHaiku(unknown, settings.instructions, sessionKey)
      : await classifyWithKeychain(unknown, settings.instructions);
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
