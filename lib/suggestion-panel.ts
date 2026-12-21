import { browser } from 'wxt/browser';
import { savedArticles } from './library';
import { domain, suggestions, type Article } from './reading';
import type { Site } from './sites';

export const readingStyles = `
  section.with-books {padding:0 0 15px;max-width:540px;overflow:hidden;text-align:center;letter-spacing:normal;color-scheme:light}
  .with-books > i,.with-books > p {display:none}
  .with-books > h2 {margin:0;padding:16px 12px 0;font:500 13px/1.5 system-ui,sans-serif;letter-spacing:0;color:#52655e}
  .with-books > button,.with-books > a {font-size:13px;background:transparent;color:#225548;padding:6px 9px}
  .with-books > button:hover,.with-books > a:hover {background:#e8ede6}
  .books {padding:0 24px 4px;background:#fffef9;border-bottom:1px solid #dfe4dc;text-align:left;overflow-wrap:anywhere}
  .books h3 {margin:0 -24px;padding:24px 24px 21px;position:relative;overflow:hidden;
    background:linear-gradient(110deg,#f3efe0 35%,#ffe4b6);color:#205044;
    font:700 11px/1.5 system-ui,sans-serif;letter-spacing:1.55px;text-transform:uppercase}
  .books h3:before,.books h3:after {content:"";position:absolute;bottom:-24px;right:53px;width:62px;height:62px;border-radius:50%;background:#fb9c63}
  .books h3:after {bottom:-35px;right:-29px;width:153px;height:53px;background:#3d7966;
    transform:rotate(-8deg);box-shadow:-60px -2px 0 #91b79d,-8px -15px 0 #639683}
  .books article {padding:16px 0 13px;display:block}
  .books article + article {border-top:1px solid #e1e6dd; padding:13px 0 10px}
  .books small {font:500 12px/1.5 system-ui,sans-serif;color:#597169}
  .books button {margin:0;padding:7px 10px;font-size:12px;background:none;border-radius:8px;overflow-wrap:anywhere}
  .books .headline {display:block;text-align:left;font:normal 21px/1.18 Georgia,serif;letter-spacing:-.4px;padding:4px 0;color:#183e37}
  .books .headline:hover {text-decoration:underline;text-underline-offset:3px}
  .books .lead .headline {font-size:29px;letter-spacing:-.9px}
  .books .read {background:#1a493f;color:white;font-size:14px;padding:10px 16px;margin-right:5px;border-radius:10px}
  .books p {margin:3px 0 9px;white-space:pre-line;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
  .books .controls {display:flex;align-items:center;gap:3px;flex-wrap:wrap;margin:2px 0 0 -10px}
  .books .lead .controls {margin:10px 0 4px}
  .books .controls button:hover:not(.read) {background:#e8ede6}
  .books button:focus-visible {outline:3px solid #6fae9c;outline-offset:1px}
  .books [role=alert] {color:#963821;font-size:13px}
  @media(max-width:440px) {
    .books {padding:0 16px}
    .books .lead .headline {font-size:25px}
    .books .read {margin:0;padding:8px 11px;font-size:13px}
    .books button {padding:6px}
    .books .controls {margin-left:-6px}
    .books h3:before,.books h3:after {right:-22px}
  }
`;

export function attachSuggestions(panel: HTMLElement, site: Site) {
  const section = document.createElement('div');
  section.className = 'books';
  panel.prepend(section);
  const list = document.createElement('button');
  list.textContent = 'Reading list';
  list.onclick = () => void browser.runtime.sendMessage({ type: 'showReading' });
  panel.append(list);
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');

  function card(item: Article, lead: boolean) {
    const row = document.createElement('article');
    if (lead) row.className = 'lead';
    const meta = document.createElement('small');
    meta.textContent = (item.openedAt ? 'Continue reading · ' : '') + domain(item.url);
    function button(label: string, action: 'open' | 'read' | 'snooze', name = '') {
      const btn = document.createElement('button');
      btn.className = name;
      btn.textContent = label;
      btn.onclick = async (event) => {
        if (!event.isTrusted) return;
        event.stopPropagation();
        btn.disabled = true;
        const result = await browser.runtime
          .sendMessage({ type: 'pick', site, url: item.url, action })
          .catch(() => null);
        btn.disabled = false;
        if (!result || result.error) {
          error.textContent =
            result?.error || 'Couldn’t update your reading list. Please try again.';
          section.append(error);
        }
      };
      return btn;
    }
    row.append(meta, button(item.title + (lead ? '' : ' ↗'), 'open', 'headline'));
    if (item.note) {
      const note = document.createElement('p');
      note.textContent = item.note;
      row.append(note);
    }
    const actions = document.createElement('div');
    actions.className = 'controls';
    if (lead)
      actions.append(button(item.openedAt ? 'Continue ↗' : 'Read article ↗', 'open', 'read'));
    const later = button('Maybe later', 'snooze');
    later.title = 'Hide until tomorrow';
    actions.append(button('Mark as read', 'read'), later);
    row.append(actions);
    return row;
  }

  let version = 0;
  async function render() {
    const request = ++version;
    const items = suggestions(await savedArticles());
    if (request !== version) return;
    panel.classList.toggle('with-books', !!items.length);
    section.hidden = !items.length;
    section.replaceChildren();
    if (!items.length) return;
    const heading = document.createElement('h3');
    heading.textContent = 'From your reading list';
    section.append(heading, ...items.map((item, i) => card(item, i === 0)));
  }
  function changed(changes: Record<string, unknown>, area: string) {
    if (area === 'local' && changes.readingList) void render().catch(() => {});
  }
  browser.storage.onChanged.addListener(changed);
  void render().catch(() => {});
  return () => {
    version++;
    if (browser.runtime?.id) browser.storage?.onChanged.removeListener(changed);
  };
}
