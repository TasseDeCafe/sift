import './style.css';
import { browser } from 'wxt/browser';
import { feedFor, matches, type Site } from '../../lib/sites';
import {
  defaults,
  dayKey,
  redditCount,
  today,
  remaining,
  type Ledger,
  type Settings,
} from '../../lib/policy';
import { initial, snapshot, refreshShared } from '../../lib/storage';
import { meter } from '../../lib/meter';
import { mountNotice } from '../../lib/notice';

export default defineContentScript({
  matches,
  runAt: 'document_start',
  main(ctx) {
    let settings: Settings | undefined;
    let ledger: Ledger = today();
    let macVersion: string | undefined;
    let syncFailed = false;
    let lastDay = dayKey();
    let route = '';
    let controller: AbortController | undefined;
    let refresh: (() => void) | undefined;
    let frame = 0;

    function clear() {
      controller?.abort();
      controller = undefined;
      refresh = undefined;
      const root = document.documentElement;
      if (!root) return;
      delete root.dataset.siftBlock;
      delete root.dataset.siftLimit;
      delete root.dataset.siftQuiet;
    }
    function block(site: Site, signal: AbortSignal, reason: 'end' | 'block' | 'sync' = 'block') {
      const root = document.documentElement;
      let panel: ReturnType<typeof mountNotice> | undefined;
      const render = () => {
        // Leave the native login surface alone, including Instagram's homepage login.
        if (
          document.querySelector(
            'main input[type="password"], [role="main"] input[type="password"]',
          )
        ) {
          delete root.dataset.siftBlock;
          panel?.remove();
          panel = undefined;
          return;
        }
        root.dataset.siftBlock = site;
        document
          .querySelectorAll<HTMLVideoElement>('main video, [role="main"] video')
          .forEach((v) => {
            if (!v.paused) v.pause();
          });
        panel ??= mountNotice(site, reason, true);
        panel.place();
      };
      signal.addEventListener('abort', () => panel?.remove());
      document.addEventListener(
        'play',
        (e) => {
          if (
            root.dataset.siftBlock &&
            e.target instanceof HTMLVideoElement &&
            e.target.closest('main,[role="main"]')
          )
            e.target.pause();
        },
        { capture: true, signal },
      );
      return render;
    }

    function sync(force = false) {
      if (!document.documentElement || ctx.isInvalid) return;
      const next = location.origin + location.pathname + location.search;
      if (!force && route === next && lastDay === dayKey()) return;
      if (lastDay !== dayKey()) {
        ledger = today(ledger);
        void browser.runtime.sendMessage({ type: 'cleanup' });
      }
      lastDay = dayKey();
      route = next;
      clear();
      const site = feedFor(new URL(location.href));
      if (!site) return;
      const mode = (settings ?? defaults).modes[site];
      if (mode === 'off') return;
      const root = document.documentElement;
      if (settings?.quiet) root.dataset.siftQuiet = site;
      controller = new AbortController();
      if (mode === 'block' || site === 'instagram') refresh = block(site, controller.signal);
      else {
        root.dataset.siftLimit = site;
        if (settings) {
          const rules = settings;
          const available = () => remaining(rules, ledger, site);
          if (syncFailed || available() <= 0) {
            delete root.dataset.siftLimit;
            refresh = block(site, controller.signal, syncFailed ? 'sync' : 'end');
          } else
            refresh = meter(site, rules, controller.signal, available, macVersion, () =>
              redditCount(ledger),
            );
        }
      }
      refresh?.();
    }

    // Content may be replaced without a navigation, including recycled list cells.
    const mutations = new MutationObserver(() => {
      if (route !== location.origin + location.pathname + location.search) sync();
      if (refresh && !frame)
        frame = ctx.requestAnimationFrame(() => {
          frame = 0;
          refresh?.();
        });
    });
    mutations.observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        'data-id',
        'data-fullname',
        'data-url',
        'content-href',
        'data-urn',
        'post-title',
        'permalink',
        'href',
        'id',
        'aria-labelledby',
        'data-navigation-stop',
        'data-href',
        'role',
      ],
    });
    sync();
    ctx.addEventListener(window, 'wxt:locationchange', () => ctx.setTimeout(() => sync(), 0));
    ctx.addEventListener(window, 'pageshow', () => sync());
    ctx.addEventListener(document, 'visibilitychange', () => sync());
    function pull() {
      if (macVersion && !document.hidden && feedFor(new URL(location.href))) void refreshShared();
    }
    ctx.addEventListener(window, 'focus', pull);
    ctx.addEventListener(window, 'wxt:locationchange', () => ctx.setTimeout(pull, 0));
    ctx.addEventListener(document, 'visibilitychange', pull);
    ctx.setInterval(() => {
      sync();
      pull();
    }, 10000);
    function changed(changes: Record<string, { newValue?: unknown }>, area: string) {
      if (area !== 'local') return;
      if (changes.macVersion) macVersion = changes.macVersion.newValue as string | undefined;
      if (changes.syncFailed) syncFailed = !!changes.syncFailed.newValue;
      if (changes.ledger) {
        ledger = today(changes.ledger.newValue as Ledger | undefined);
        if (refresh) ctx.requestAnimationFrame(() => refresh?.());
      }
      if (changes.settings) {
        settings = (changes.settings.newValue as Settings | undefined) ?? initial;
        sync(true);
      } else if (changes.revision || changes.syncFailed || changes.macVersion) sync(true);
    }
    browser.storage.onChanged.addListener(changed);
    ctx.onInvalidated(() => {
      mutations.disconnect();
      clear();
      // Chrome can remove extension APIs before WXT signals an unpacked reload.
      if (browser.runtime?.id) browser.storage?.onChanged.removeListener(changed);
    });
    void snapshot()
      .then(async (data) => {
        if (data.macVersion && feedFor(new URL(location.href))) {
          await refreshShared();
          data = await snapshot();
        }
        if (!settings) {
          macVersion = data.macVersion;
          syncFailed = data.syncFailed;
          ledger = data.ledger;
          settings = data.settings;
          sync(true);
        }
      })
      .catch(() => {
        // Keep Instagram off and let the other sites work if storage is unavailable.
        if (feedFor(new URL(location.href)) !== 'instagram') clear();
      });
  },
});
