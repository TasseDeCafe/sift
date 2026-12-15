import { browser } from 'wxt/browser';
import { askHaiku, HaikuError, type Label } from './haiku';
import { cloudPermissions } from './connection';
import { dayKey, digest, remaining } from './policy';
import { snapshot } from './storage';
import type { Metered } from './sites';

const cache = new Map<string, Label>();

// Only the background context makes network requests. Neither the key nor the raw
// response is ever returned to a feed tab. Validate stored consent on every batch.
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
  const { haikuKey } = await session.get('haikuKey');
  if (
    typeof haikuKey !== 'string' ||
    !haikuKey ||
    !(await browser.permissions.contains(cloudPermissions))
  )
    return null;
  try {
    const keys = await Promise.all(
      texts.map((text) => digest(JSON.stringify([dayKey(), settings.instructions, text]))),
    );
    const previous = keys.map((key) => cache.get(key));
    const unknown = texts.filter((_, i) => !previous[i]);
    if (!unknown.length) return previous;
    const fresh = await askHaiku(unknown, settings.instructions, haikuKey);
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
      error instanceof HaikuError
        ? 'Anthropic returned HTTP ' + error.status + '. Check your API access and credits.'
        : 'No usable response from Haiku. Check your connection or try again later.';
    await session.set({ haikuError: problem });
    return null;
  }
}
