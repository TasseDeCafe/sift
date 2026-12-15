import { dayKey } from './policy.ts';
import type { Metered } from './sites.ts';

export const reasons = {
  promoted: 'Promoted post',
  muted: 'Muted phrase',
  'off-topic': 'No matching topic',
  bait: 'Engagement bait',
  duplicate: 'Repeated link',
  unrelated: 'Off topic',
  thin: 'Low information or hype',
  tone: 'Rage bait or rant',
  unwanted: 'Excluded by your preferences',
  model: 'Outside your AI preferences',
};
export type Reason = keyof typeof reasons;
export type Hidden = {
  id: string;
  site: Metered;
  text: string;
  reason: Reason;
  term?: string;
  url?: string;
};
export type Review = { day: string; items: Hidden[] };
export function updateReview(previous?: Review, batch: Hidden[] = [], day = dayKey()): Review {
  const items = new Map<string, Hidden>();
  if (previous?.day === day) {
    for (const entry of previous.items) items.set(entry.site + entry.id, entry);
  }
  for (const entry of batch) items.set(entry.site + entry.id, entry);
  return { day, items: [...items.values()].slice(-100) };
}
