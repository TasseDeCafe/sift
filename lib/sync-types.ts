import type { Article, ReadingEdit } from './reading';
import type { Candidate, Ledger, Settings, Verdict } from './policy';
import type { Hidden } from './review';
import type { Metered, Site } from './sites';
import type { Label } from './haiku';

export type SharedRules = Omit<Settings, 'engine' | 'keyStorage' | 'redditBatch'>;
export type Edit = Partial<Omit<Settings, 'modes' | 'limits'>> & {
  modes?: Partial<Settings['modes']>;
  limits?: Partial<Settings['limits']>;
};
export type CacheCommand = {
  action: 'claim' | 'finish' | 'release';
  keys: string[];
  day: string;
  owner: string;
  version: string;
  results?: Label[];
};
export type MacCommand =
  | CacheCommand
  | { action: 'library'; version?: string; articles?: Article[] }
  | { action: 'join'; rules: SharedRules; ledger: Ledger; items: Hidden[]; day: string }
  | { action: 'read' | 'clear' | 'review' }
  | { action: 'update'; rules: SharedRules; version: string }
  | {
      action: 'admit';
      redditThrough?: number;
      batch: (Candidate & { site: Metered })[];
      version: string;
      day: string;
    }
  | { action: 'hide'; items: Hidden[]; version: string; day: string };

export type MacResult = {
  rules: SharedRules;
  version: string;
  ledger: Ledger;
  items?: Hidden[];
  conflict?: boolean;
  verdicts?: Verdict[];
  hits?: Record<string, Label>;
  waiting?: boolean;
  articles?: Article[];
  readingVersion?: string;
};

export type UIRequest =
  | { type: 'reading'; edit: ReadingEdit }
  | { type: 'join' | 'unlink' | 'review' | 'clearReview' }
  | { type: 'save'; patch: Edit };
export type FeedRequest =
  | { type: 'pick'; site: Site; url: string; action: 'read' | 'open' | 'snooze' }
  | { type: 'admit'; redditThrough?: number; site: Metered; batch: Candidate[]; version?: string }
  | { type: 'haiku'; site: Metered; texts: string[]; version?: string }
  | { type: 'hide'; site: Metered; items: Hidden[]; version?: string }
  | { type: 'localCache'; site: Metered; request: CacheCommand };
export type Request =
  UIRequest | FeedRequest | { type: 'options' | 'showReading' | 'cleanup' | 'pull' };
