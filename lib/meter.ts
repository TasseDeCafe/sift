import { browser } from 'wxt/browser';
import type { Label } from './haiku';
import { cachedBatch } from './shared-cache';
import { classify } from './model';
import { mountNotice } from './notice';
import {
  defaultRedditBatch,
  digest,
  makeFilter,
  matchingTerm,
  type Settings,
  type Verdict,
} from './policy';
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
  version: string | undefined,
  redditUsed: () => number,
) {
  const filter = makeFilter(settings);
  // Only the first group of the day is automatic, even on a new tab or after a reload.
  const group = site === 'reddit' ? (settings.redditBatch ?? defaultRedditBatch) : 0;
  let redditThrough = group;
  let paused = false;
  let settling: number | undefined;
  const selector = selectors[site];
  const records = new Map<HTMLElement, Post>();
  const visible = new Set<HTMLElement>();
  const excluded = new Set<string>();
  // Virtual lists discard rows that leave the screen and build them again on the
  // way back. A rebuilt row must not go blank while the same decision is repeated.
  const decided = new Map<string, 'show' | 'hide'>();
  const identity = (post: Post) =>
    JSON.stringify([post.key, post.text, post.link, !!post.promoted]);
  // X measures a row as it is inserted, before scan can mark it. At full height a
  // filtered row would push the posts being read off the screen when scrolling up.
  const collapsed = new Set<string>();
  const sheet = document.createElement('style');
  function collapse(key: string, on: boolean) {
    if (site !== 'x' || !/^\d+$/.test(key) || collapsed.has(key) === on) return;
    if (on) collapsed.add(key);
    else collapsed.delete(key);
    const cards = Array.from(collapsed, (id) => `[data-href$='/status/${id}']`).join();
    sheet.textContent =
      cards &&
      `html[data-sift-limit='x'] main li[data-index]:has(> :is(${cards}):not([data-sift-post])):not([role='dialog'] *) { height: 1px !important; overflow: hidden !important; list-style: none !important; }`;
    if (!sheet.isConnected) document.documentElement.append(sheet);
  }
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
  function settle() {
    window.clearTimeout(settling);
    settling = window.setTimeout(() => {
      settling = undefined;
      void flush();
    }, 350);
  }
  function inView({ el, post }: Target) {
    if (!current({ el, post }) || !visible.has(el)) return false;
    if (site !== 'reddit') return true;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight && rect.bottom > 0;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (entry.isIntersecting && entry.intersectionRect.height > 0) visible.add(el);
      else visible.delete(el);
    }
    if (site === 'reddit') {
      if (!paused && visible.size && settling === undefined) settle();
    } else void flush();
  });

  function pause() {
    if (paused || finish || !group) return;
    paused = true;
    document.documentElement.dataset.siftFinished = 'pause';
    notice = mountNotice(site, 'pause', false, {
      size: group,
      remaining: available,
      resume() {
        if (!paused || !active() || finish) return;
        paused = false;
        redditThrough = Math.max(redditThrough, redditUsed()) + group;
        notice?.remove();
        notice = undefined;
        delete document.documentElement.dataset.siftFinished;
        scan();
        settle();
      },
    });
  }

  function stop(reason: NonNullable<typeof finish>) {
    if (finish) return;
    finish = reason;
    notice?.remove();
    paused = false;
    document.documentElement.dataset.siftFinished = reason;
    for (const el of records.keys()) {
      if (el.dataset.siftPost === 'wait') state(el, 'end');
    }
    notice = mountNotice(site, reason);
  }
  const review: Promise<Hidden>[] = [];
  function hide(el: HTMLElement, post: Post, reason: Reason) {
    state(el, 'hide');
    decided.set(identity(post), 'hide');
    collapse(post.key, true);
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

  const ready = () =>
    active() &&
    !finish &&
    !paused &&
    !document.hidden &&
    (site !== 'reddit' || (document.hasFocus() && settling === undefined));

  async function flush() {
    if (busy || !ready()) return;
    if (available() <= 0) return stop('end');
    // DOM order is significant when fewer slots remain than visible cards.
    const candidates = Array.from(records, ([el, post]) => ({ el, post }))
      .filter(({ el }) => visible.has(el) && el.dataset.siftPost === 'wait' && el.isConnected)
      .sort((a, b) => a.el.getBoundingClientRect().top - b.el.getBoundingClientRect().top)
      .slice(
        0,
        Math.min(8, available(), group ? Math.max(1, redditThrough - redditUsed()) : Infinity),
      );
    if (!candidates.length) return;
    busy = true;
    try {
      const refined = await refine(candidates);
      if (!ready()) return;
      const targets = refined.filter(inView);
      if (!targets.length) return;
      const batch = await Promise.all(
        targets.map(async ({ post }) => ({
          id: await digest(post.key),
          link: post.link ? await digest(post.link) : undefined,
        })),
      );
      if (!ready() || !targets.every(inView)) return;
      const before = group ? redditUsed() : 0;
      const results: Verdict[] | null = await browser.runtime.sendMessage({
        type: 'admit',
        redditThrough: redditThrough || undefined,
        version,
        site,
        batch,
      });
      if (!active() || finish) return;
      if (!results || results.length !== targets.length) return stop('error');
      targets.forEach(({ el, post }, i) => {
        if (!current({ el, post })) return;
        if (results[i] === 'pause') return;
        if (results[i] === 'duplicate') hide(el, post, 'duplicate');
        else if (results[i] === 'show') {
          state(el, 'show');
          decided.set(identity(post), 'show');
          collapse(post.key, false);
        } else state(el, 'end');
      });
      if (results.includes('end') || available() <= 0) stop('end');
      else if (
        results.includes('pause') ||
        (before < redditThrough && redditUsed() >= redditThrough)
      )
        pause();
    } catch {
      if (active()) stop('error');
    } finally {
      if (review.length && active()) {
        void Promise.all(review.splice(0))
          .then((items) => browser.runtime.sendMessage({ type: 'hide', site, items, version }))
          .catch(() => {});
      }
      busy = false;
      if (ready() && (visible.size || site === 'hn'))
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
      const verdict = decided.get(identity(post));
      if (verdict) {
        // Already counted or filtered today, so this also holds after the limit.
        state(el, verdict);
      } else if (finish) {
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
  if (site === 'reddit') {
    window.addEventListener('scroll', settle, { signal, capture: true, passive: true });
    window.addEventListener('focus', settle, { signal });
    document.addEventListener('visibilitychange', settle, { signal });
  } else document.addEventListener('visibilitychange', () => void flush(), { signal });
  signal.addEventListener('abort', () => {
    window.clearTimeout(settling);
    observer.disconnect();
    sheet.remove();
    notice?.remove();
    records.forEach((_, el) => delete el.dataset.siftPost);
    delete document.documentElement.dataset.siftFinished;
    delete document.documentElement.dataset.siftFallback;
  });
  return scan;
}
