import { browser } from 'wxt/browser';
import { attachSuggestions, readingStyles } from './suggestion-panel';
import { names, type Site } from './sites';

type Reason = 'pause' | 'end' | 'block' | 'empty' | 'error' | 'sync';
const containers: Record<Site, string> = {
  instagram: 'main, [role="main"]',
  x: '[data-testid="primaryColumn"], main:not(:has([data-testid="primaryColumn"]))',
  reddit:
    'shreddit-feed,#siteTable,.sitetable.linklisting, [data-testid="post-container"],shreddit-post',
  hn: '#bigbox > td > table',
  linkedin: 'main,[role="main"]',
};

export function mountNotice(
  site: Site,
  reason: Reason,
  replace = false,
  batch?: { size: number; remaining: () => number; resume: () => void },
) {
  const host = document.createElement('div');
  host.id = 'sift-notice';
  host.style.cssText =
    'display:block!important;box-sizing:border-box!important;flex:1 1 auto;width:100%;margin:0 auto;min-height:220px;align-self:stretch;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    section {font:15px/1.5 system-ui,sans-serif; text-align:center; color:#183e37;
      max-width:490px;margin:32px auto;background:#faf9f2;border:1px solid #e1e2d8;
      padding:36px 22px 30px;border-radius:22px;box-sizing:border-box}
    i {display:block;width:52px;height:26px;margin:0 auto 8px;border-radius:52px 52px 0 0;
      background:#ffa469;border-bottom:3px solid #224d42}
    i:after {content:"";position:relative;display:block;width:32px;top:33px;margin:auto;border-bottom:3px solid #224d42}
    h2 {margin:27px 0 8px;font:normal 32px/1.1 Georgia,serif;letter-spacing:-1px}
    p {font:14px/1.5 system-ui,sans-serif;color:#52655e;margin:8px 0 18px}
    a,button {border:0;border-radius:50px;background:#1a493f;color:white;
      display:inline-block;padding:10px 18px;margin:3px;cursor:pointer;font:600 14px/20px system-ui,sans-serif;text-decoration:none}
    button {color:#1a493f;background:#e8ede6}
    button:hover,a:hover {filter:brightness(.93)}
  `;
  const recommend = reason === 'end' || reason === 'block';
  if (recommend) style.textContent += readingStyles;
  const panel = document.createElement('section');
  const title = document.createElement('h2');
  title.textContent = {
    pause: 'Reddit paused.',
    end: 'That’s it for today.',
    block: names[site] + ' feed is off.',
    empty: 'No more matches here.',
    sync: 'Shared limit unavailable.',
    error: 'Sift couldn’t check your limit.',
  }[reason];
  const detail = document.createElement('p');
  detail.textContent = {
    pause: 'Continue when you’re ready.',
    end: 'Your daily limit resets at midnight. Shared links still open.',
    block:
      site === 'instagram'
        ? 'You can still open messages, shared posts and reels.'
        : 'Direct links and individual posts still open.',
    empty: 'You’ve reached the end of this selection.',
    sync: 'Sift will retry automatically. Check Mac sync in settings. Shared links still open.',
    error: 'Reload this page to try again. Shared links still open.',
  }[reason];
  panel.append(document.createElement('i'), title, detail);
  const dispose = recommend ? attachSuggestions(panel, site) : undefined;
  if (site === 'instagram') {
    const inbox = document.createElement('a');
    inbox.href = '/direct/inbox/';
    inbox.textContent = 'Open messages';
    panel.append(inbox);
  }
  let updateBatch: (() => void) | undefined;
  let inRow = false;
  if (batch) {
    const more = document.createElement('button');
    let previous: number | undefined;
    updateBatch = () => {
      const left = Math.max(0, batch.remaining());
      if (previous === left) return;
      previous = left;
      const count = Math.min(batch.size, left);
      detail.textContent = left + (left === 1 ? ' post left today.' : ' posts left today.');
      more.textContent = count === 1 ? 'Show next post' : 'Show up to ' + count + ' more';
      more.disabled = !count;
    };
    more.style.cssText = 'background:#1a493f;color:white';
    more.onclick = (event) => {
      if (event.isTrusted) batch.resume();
    };
    panel.append(more);
  }
  const action = document.createElement('button');
  action.textContent = 'Sift settings';
  action.onclick = () => void browser.runtime.sendMessage({ type: 'options' });
  panel.append(action);
  root.append(style, panel);
  function place() {
    updateBatch?.();
    if (host.isConnected) return;
    const container = document.querySelector<HTMLElement>(containers[site]);
    if (!container) return;
    if (replace) container.before(host);
    else if (site === 'hn') container.after(host);
    else {
      // A quick scroll can leave skipped rows above the first visible card.
      const last =
        site === 'reddit'
          ? Array.from(document.querySelectorAll<HTMLElement>('[data-sift-post="show"]')).at(-1)
          : undefined;
      const first = document.querySelector<HTMLElement>(
        batch ? '[data-sift-post="wait"]' : '[data-sift-post="end"]',
      );
      if (last) last.after(host);
      else if (first) {
        first.before(host);
        inRow = true;
      }
      // X discards the row holding the notice when scrolling up. Wait for the end
      // of the feed to return instead of moving to the bottom of the page.
      else if (site === 'x' && inRow) return;
      else if (container.matches('shreddit-post,[data-testid="post-container"]'))
        container.after(host);
      else container.append(host);
    }
  }
  place();
  return {
    place,
    remove: () => {
      dispose?.();
      host.remove();
    },
  };
}
