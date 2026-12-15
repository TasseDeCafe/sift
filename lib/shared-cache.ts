import { dayKey, digest } from './policy.ts';
import { validateLabels, type Label } from './haiku.ts';
import type { CacheCommand, MacResult } from './sync-types.ts';

type Send = (message: CacheCommand) => Promise<Pick<MacResult, 'hits' | 'conflict' | 'waiting'>>;

// The store sees only versioned digests and labels. It never needs a prompt or
// raw post to coordinate duplicate requests, even for an on-device model.
export async function cachedBatch(
  version: string,
  texts: string[],
  model: string,
  prompt: string,
  send: Send,
  compute: (unknown: string[]) => Promise<Label[]>,
  signal?: AbortSignal,
) {
  const keys = await Promise.all(
    texts.map((text) => digest(JSON.stringify([model, prompt, text]))),
  );
  const owner = crypto.randomUUID();
  const day = dayKey();
  const base = { version, day, owner };
  const start = Date.now();
  let hits: Record<string, Label>;
  let delay = 150;
  for (;;) {
    signal?.throwIfAborted();
    const result = await send({ ...base, action: 'claim', keys });
    if (!result || result.conflict) throw Error('Shared rules changed');
    if (!result.waiting) {
      if (!result.hits) throw Error('Missing cache response');
      hits = result.hits;
      break;
    }
    if (Date.now() - start > 17500) throw Error('Classification in progress');
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 2, 1200);
  }
  const missing = [...new Set(keys.filter((key) => !hits[key]))];
  if (missing.length) {
    try {
      signal?.throwIfAborted();
      const labels = validateLabels(
        await compute(missing.map((k) => texts[keys.indexOf(k)]!)),
        missing.length,
      );
      const result = await send({ ...base, action: 'finish', keys: missing, results: labels });
      if (!result || result.conflict) throw Error('Shared rules changed');
      missing.forEach((key, i) => {
        hits[key] = labels[i]!;
      });
    } catch (error) {
      await send({ ...base, action: 'release', keys: missing }).catch(() => {});
      throw error;
    }
  }
  return validateLabels(
    keys.map((k) => hits[k]),
    keys.length,
  );
}
