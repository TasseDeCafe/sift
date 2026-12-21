import { canonicalLink } from './policy';
import type { Metered } from './sites';

export const selectors: Record<Metered, string> = {
  x: ':is(main, [data-testid="primaryColumn"]) :is(article[data-testid="tweet"], li[data-index] > [role="article"], [role="article"][data-navigation-stop])',
  // RES appends a wrapper stripped of its ID and classes under the original listing.
  reddit:
    'shreddit-post, :is(#siteTable, .sitetable.linklisting, .NERPageMarker + *) .thing.link, [data-testid="post-container"]',
  hn: 'tr.athing[id]',
  linkedin:
    'main :is(.feed-shared-update-v2, [data-urn^="urn:li:activity:"], [data-view-name="feed-full-update"], [data-view-name="feed-update"], [data-id^="urn:li:activity:"], [data-testid="mainFeed"] > div[role="listitem"])',
};

export type Post = { key: string; text: string; link?: string; promoted?: boolean };
const clean = (raw?: string | null) => raw?.replace(/\s+/g, ' ').trim() ?? '';

export function readPost(site: Metered, el: HTMLElement): Post | undefined {
  const content = (css: string) => clean(el.querySelector(css)?.textContent);
  const href = (css: string) => el.querySelector<HTMLAnchorElement>(css)?.href ?? '';
  const attr = (name: string) => clean(el.getAttribute(name));
  let key = '',
    text = '',
    url = '';
  switch (site) {
    case 'hn':
      key = el.id;
      text = content('.titleline') || content('td.title > a');
      url = href('.titleline > a, td.title > a');
      break;
    case 'x': {
      // The new web client labels the outer card with generated IDs. Scope lookups
      // to that card so a quoted post can't supply its ID, author or body.
      if (el.matches('[role="article"]:not([data-testid="tweet"])')) {
        const ids = attr('aria-labelledby').split(' ');
        const field = (name: string) => {
          const id = ids.find((value) => value.endsWith('-' + name));
          return id ? el.querySelector<HTMLElement>('#' + CSS.escape(id)) : null;
        };
        const status =
          attr('data-href') ||
          href(':scope > a[href*="/status/"]') ||
          field('time')?.getAttribute('href') ||
          href('a[href*="/status/"]');
        key = status.match(/\/status\/(\d+)/)?.[1] ?? '';
        const author = clean(field('author')?.textContent);
        const body = field('text') ?? el.querySelector('[dir="auto"][lang]');
        text = clean([author, body?.textContent].join(' '));
        url = body?.querySelector<HTMLAnchorElement>('a[href^="http"]')?.href ?? '';
        // The label reference exists on every card. Only an ad renders the label itself.
        if (!key && !text) return;
        return {
          key: key || text,
          text: text.slice(0, 2000),
          link: canonicalLink(url),
          promoted: !!clean(field('promoted')?.textContent),
        };
      }
      const status = el.querySelector('time')?.closest('a')?.href || href('a[href*="/status/"]');
      key = status.match(/\/status\/(\d+)/)?.[1] ?? '';
      const author = content('[data-testid="User-Name"]').split('·')[0];
      const body = content('[data-testid="tweetText"]') || content('[data-testid="card.wrapper"]');
      text = clean([author, body].join(' '));
      url = href('[data-testid="tweetText"] a[href^="http"]');
      break;
    }
    case 'reddit': {
      const permalink = attr('permalink') || href('a.comments, a[href*="/comments/"]');
      const id = attr('data-fullname') || attr('id');
      const short = permalink.match(/\/comments\/([a-z0-9]+)/i)?.[1];
      key = id.match(/^(?:thing_)?(t3_[a-z0-9]+)$/i)?.[1] || (short ? 't3_' + short : id);
      const title = attr('post-title') || content('[slot="title"],a.title,h3,h2');
      // Old Reddit streams the listing shell before the title link is parsed.
      if (!title) return;
      text = clean(
        [
          title,
          attr('subreddit-prefixed-name') || content('a.subreddit'),
          content('[slot="text-body"],[data-click-id="text"]'),
        ].join(' '),
      );
      url = attr('content-href') || attr('data-url') || href('a.title');
      break;
    }
    case 'linkedin': {
      key =
        attr('data-urn') ||
        attr('data-id') ||
        el.querySelector('[data-urn]')?.getAttribute('data-urn') ||
        href('a[href*="/feed/update/"]').split('?')[0] ||
        '';
      const author = content('.update-components-actor__name, [data-view-name="feed-actor-name"]');
      const body = content(
        '.update-components-text, .feed-shared-text, [data-view-name="feed-commentary"], [data-testid="expandable-text-box"]',
      );
      text = clean([author, body].join(' ')) || content('p');
      url = href('.update-components-text a[href], .update-components-article a[href]');
      break;
    }
  }
  if (!key && !text) return;
  return { key: key || text, text: text.slice(0, 2000), link: canonicalLink(url) };
}

// Construct canonical public permalinks rather than saving arbitrary links or tracking parameters.
export function permalink(site: Metered, el: HTMLElement, post: Post): string | undefined {
  switch (site) {
    case 'hn':
      if (/^\d+$/.test(post.key)) return 'https://news.ycombinator.com/item?id=' + post.key;
      break;
    case 'x':
      if (/^\d+$/.test(post.key)) return 'https://x.com/i/status/' + post.key;
      break;
    case 'reddit': {
      const match = (
        el.getAttribute('permalink') ||
        el.querySelector<HTMLAnchorElement>('a.comments,a[href*="/comments/"]')?.href ||
        ''
      ).match(/\/comments\/([a-z0-9]+)/i);
      const id = match?.[1] || post.key.match(/^t3_([a-z0-9]+)$/i)?.[1];
      if (id) return 'https://www.reddit.com/comments/' + id + '/';
      break;
    }
    case 'linkedin': {
      const urn = post.key.match(/urn:li:(?:activity|share|ugcPost):\d+/)?.[0];
      if (urn) return 'https://www.linkedin.com/feed/update/' + urn + '/';
      break;
    }
  }
}
