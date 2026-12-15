import { browser } from 'wxt/browser';
import { names, type Site } from './sites';

type Reason = 'end' | 'block' | 'empty' | 'error' | 'sync';
const containers: Record<Site, string> = {
  instagram: 'main, [role="main"]',
  x: '[data-testid="primaryColumn"], main:not(:has([data-testid="primaryColumn"]))',
  reddit: 'shreddit-feed,#siteTable, [data-testid="post-container"],shreddit-post',
  hn: '#bigbox > td > table',
  linkedin: 'main,[role="main"]',
};

export function mountNotice(site: Site, reason: Reason, replace = false) {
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
  const panel = document.createElement('section');
  const title = document.createElement('h2');
  title.textContent = {
    end: 'That’s it for today.',
    block: names[site] + ' feed is off.',
    empty: 'No more matches here.',
    sync: 'Shared limit unavailable.',
    error: 'Sift couldn’t check your limit.',
  }[reason];
  const detail = document.createElement('p');
  detail.textContent = {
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
  if (site === 'instagram') {
    const inbox = document.createElement('a');
    inbox.href = '/direct/inbox/';
    inbox.textContent = 'Open messages';
    panel.append(inbox);
  }
  const action = document.createElement('button');
  action.textContent = 'Sift settings';
  action.onclick = () => void browser.runtime.sendMessage({ type: 'options' });
  panel.append(action);
  root.append(style, panel);
  function place() {
    if (host.isConnected) return;
    const container = document.querySelector<HTMLElement>(containers[site]);
    if (!container) return;
    if (replace) container.before(host);
    else if (site === 'hn') container.after(host);
    else {
      const first = document.querySelector<HTMLElement>('[data-sift-post="end"]');
      if (first) first.before(host);
      else if (container.matches('shreddit-post,[data-testid="post-container"]'))
        container.after(host);
      else container.append(host);
    }
  }
  place();
  return { place, remove: () => host.remove() };
}
