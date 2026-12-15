import { browser } from 'wxt/browser';
import type { Label } from './haiku';
import { cachedBatch } from './shared-cache';
import { classify } from './model';
import { mountNotice } from './notice';
import { digest, makeFilter, matchingTerm, type Settings, type Verdict } from './policy';
import type { Hidden, Reason } from './review';
import { permalink, readPost, selectors, type Post } from './posts';
import type { Metered } from './sites';
import { feedFor } from './sites';

type Target = { el: HTMLElement; post: Post };
type State = 'wait' | 'show' | 'hide' | 'end';

export function meter(
  site: Metered,
  settings: Settings,
  signal: AbortSignal,
  available: () => number,
  version?: string,
) {
  const filter = makeFilter(settings);
  const selector = selectors[site];
  const records = new Map<HTMLElement, Post>();
  const visible = new Set<HTMLElement>();
  const excluded = new Set<string>();
  const modelResults = new Map<string, Label | 'model'>();
  let modelFailed = false;
  let busy = false;
  let finish: 'empty' | 'error' | 'end' | undefined;
  let notice: ReturnType<typeof mountNotice> | undefined;
  const active = () => !signal.aborted && feedFor(new URL(location.href)) === site;
  const current = ({ el, post }: Target) => {
    if (!el.isConnected || records.get(el) !== post) return false;
    const live = readPost(site, el);
    return live?.key === post.key && live.text === post.text && live.promoted === post.promoted;
  };
  const state = (el: HTMLElement, value: State) => {
    el.dataset.siftPost = value;
    if (value !== 'wait') {
      visible.delete(el);
      observer.unobserve(el);
    }
    if (value !== 'show') el.querySelectorAll('video').forEach((video) => video.pause());
  };
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (entry.isIntersecting && entry.intersectionRect.height > 0) visible.add(el);
      else visible.delete(el);
    }
    void flush();
  });

  function stop(reason: NonNullable<typeof finish>) {
    if (finish) return;
    finish = reason;
    document.documentElement.dataset.siftFinished = reason;
    for (const el of records.keys()) {
      if (el.dataset.siftPost === 'wait') state(el, 'end');
    }
    notice = mountNotice(site, reason);
  }
  const review: Promise<Hidden>[] = [];
  function hide(el: HTMLElement, post: Post, reason: Reason) {
    state(el, 'hide');
    if (settings.history && !excluded.has(post.key)) {
      const url = permalink(site, el, post);
      const term = reason === 'muted' ? matchingTerm(settings.exclude, post.text) : undefined;
      review.push(
        digest(post.key).then((id) => ({
          id,
          site,
          reason,
          url,
          term,
          text: post.text.slice(0, 480).toWellFormed(),
        })),
      );
    }
    excluded.add(post.key);
    // Don't continuously fetch more from a lazy-loading feed when every post is excluded.
    if (excluded.size >= 60) stop('empty');
  }

  async function refine(batch: Target[]): Promise<Target[]> {
    const semantic = settings.engine !== 'keywords' && settings.instructions.trim() && !modelFailed;
    const possible = batch.filter(({ el, post }) => {
      const reason = settings.quiet && post.promoted ? 'promoted' : filter(post.text, !!semantic);
      if (reason === 'keep') return true;
      hide(el, post, reason);
      return false;
    });
    if (!semantic) return possible;
    const unknown = possible.filter(({ post }) => post.text && !modelResults.has(post.text));
    if (unknown.length) {
      try {
        const texts = unknown.map((t) => t.post.text);
        const onDevice = async (batch: string[]): Promise<Label[]> =>
          (
            await classify(
              batch,
              settings.instructions,
              AbortSignal.any([signal, AbortSignal.timeout(9000)]),
            )
          ).map((keep) => (keep ? 'keep' : 'unrelated'));
        let results: (Label | 'model')[] | null;
        if (settings.engine === 'haiku') {
          results = await browser.runtime.sendMessage({ type: 'haiku', site, texts, version });
        } else {
          const values = version
            ? await cachedBatch(
                version,
                texts,
                'local-v1',
                settings.instructions,
                (request) => browser.runtime.sendMessage({ type: 'localCache', site, request }),
                onDevice,
                signal,
              )
            : await onDevice(texts);
          results = values.map((label) => (label === 'keep' ? 'keep' : 'model'));
        }
        if (!active()) return [];
        if (!results || results.length !== texts.length) throw Error('Classification unavailable');
        unknown.forEach(({ post }, index) => modelResults.set(post.text, results[index]!));
      } catch {
        if (signal.aborted) return [];
        modelFailed = true;
        document.documentElement.dataset.siftFallback = 'true';
        return refine(possible);
      }
    }
    return possible.filter(({ el, post }) => {
      const result = modelResults.get(post.text);
      if (!result || result === 'keep') return true;
      if (current({ el, post })) hide(el, post, result);
      return false;
    });
  }

  async function flush() {
    if (busy || finish || !active() || document.visibilityState !== 'visible') return;
    if (available() <= 0) return stop('end');
    // DOM order is significant when fewer slots remain than visible cards.
    const candidates = Array.from(records, ([el, post]) => ({ el, post }))
      .filter(({ el }) => visible.has(el) && el.dataset.siftPost === 'wait' && el.isConnected)
      .sort((a, b) => a.el.getBoundingClientRect().top - b.el.getBoundingClientRect().top)
      .slice(0, Math.min(8, available()));
    if (!candidates.length) return;
    busy = true;
    try {
      const refined = await refine(candidates);
      if (!active() || finish || document.hidden) return;
      const targets = refined.filter((t) => current(t) && visible.has(t.el));
      if (!targets.length) return;
      const batch = await Promise.all(
        targets.map(async ({ post }) => ({
          id: await digest(post.key),
          link: post.link ? await digest(post.link) : undefined,
        })),
      );
      if (!active() || finish || document.hidden || !targets.every(current)) return;
      const results: Verdict[] | null = await browser.runtime.sendMessage({
        type: 'admit',
        version,
        site,
        batch,
      });
      if (!active() || finish) return;
      if (!results || results.length !== targets.length) return stop('error');
      targets.forEach(({ el, post }, i) => {
        if (!current({ el, post })) return;
        if (results[i] === 'duplicate') hide(el, post, 'duplicate');
        else state(el, results[i] === 'show' ? 'show' : 'end');
      });
      if (results.includes('end') || available() <= 0) stop('end');
    } catch {
      if (active()) stop('error');
    } finally {
      if (review.length && active()) {
        void Promise.all(review.splice(0))
          .then((items) => browser.runtime.sendMessage({ type: 'hide', site, items, version }))
          .catch(() => {});
      }
      busy = false;
      if (active() && !finish && (visible.size || site === 'hn'))
        requestAnimationFrame(() => {
          scan();
          void flush();
        });
    }
  }

  function scan() {
    if (!active()) return;
    if (!busy && !finish && available() <= 0) stop('end');
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
      (el) => !el.parentElement?.closest(selector) && !el.closest('[role="dialog"]'),
    );
    const present = new Set(nodes);
    for (const el of records.keys()) {
      if (!present.has(el)) {
        records.delete(el);
        visible.delete(el);
        observer.unobserve(el);
        delete el.dataset.siftPost;
      }
    }
    for (const el of nodes) {
      const previous = records.get(el);
      const post = readPost(site, el);
      if (!post) {
        if (previous) {
          records.delete(el);
          observer.unobserve(el);
          visible.delete(el);
          delete el.dataset.siftPost;
        }
        continue;
      }
      if (
        previous?.key === post.key &&
        previous.text === post.text &&
        previous.link === post.link &&
        previous.promoted === post.promoted
      )
        continue;
      records.set(el, post);
      if (finish) {
        if (previous?.key !== post.key) state(el, 'end');
      } else {
        state(el, 'wait');
        observer.observe(el);
      }
    }
    if (
      site === 'hn' &&
      !finish &&
      nodes.length &&
      nodes.every((el) => el.dataset.siftPost === 'hide')
    ) {
      stop('empty');
    }
    notice?.place();
  }

  document.addEventListener(
    'play',
    (event) => {
      if (
        event.target instanceof HTMLVideoElement &&
        event.target.closest('[data-sift-post]:not([data-sift-post="show"])')
      )
        event.target.pause();
    },
    { capture: true, signal },
  );
  document.addEventListener('visibilitychange', () => void flush(), { signal });
  signal.addEventListener('abort', () => {
    observer.disconnect();
    notice?.remove();
    records.forEach((_, el) => delete el.dataset.siftPost);
    delete document.documentElement.dataset.siftFinished;
    delete document.documentElement.dataset.siftFallback;
  });
  return scan;
}
