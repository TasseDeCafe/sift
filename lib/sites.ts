export const sites = ['x', 'reddit', 'hn', 'linkedin', 'instagram'] as const;
export type Site = (typeof sites)[number];
export type Metered = Exclude<Site, 'instagram'>;
export const names = {
  x: 'X / Twitter',
  reddit: 'Reddit',
  hn: 'Hacker News',
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
};

export const hosts: Record<Site, string[]> = {
  x: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'mobile.x.com'],
  reddit: ['reddit.com', 'www.reddit.com', 'old.reddit.com', 'new.reddit.com', 'sh.reddit.com'],
  hn: ['news.ycombinator.com'],
  linkedin: ['linkedin.com', 'www.linkedin.com'],
  instagram: ['instagram.com', 'www.instagram.com', 'm.instagram.com'],
};
export const matches = Object.values(hosts)
  .flat()
  .map((host) => 'https://' + host + '/*');

// Match feed indexes explicitly. New resource routes should be accessible by default.
export function feedFor(url: URL): Site | undefined {
  if (url.protocol !== 'https:') return;
  const site = sites.find((s) => hosts[s].includes(url.hostname));
  const path = url.pathname.replace(/\/+$/, '') || '/';
  switch (site) {
    case 'x':
      if (/^\/(?:home|explore(?:\/tabs\/[^/]+)?|i\/lists\/\d+)?$/i.test(path)) return site;
      break;
    case 'reddit': {
      const listing =
        /^(?:\/(?:r\/[^/]+|(?:user|u)\/[^/]+\/m\/[^/]+|me\/m\/[^/]+))?(?:\/(?:hot|new|top|rising|controversial|best|popular))?$/i;
      if (path === '/' || listing.test(path)) return site;
      break;
    }
    case 'hn':
      if (
        /^\/(?:news|newswelcome|newest|front|best|ask|show|shownew|jobs|active|classic|beststories)?$/.test(
          path,
        )
      )
        return site;
      break;
    case 'linkedin':
      if (/^\/feed$/i.test(path) && !url.searchParams.has('updateEntityUrn')) return site;
      break;
    case 'instagram':
      if (/^\/(?:reels?|explore(?:\/reels)?|following|favorites)?$/i.test(path)) return site;
      break;
  }
}
