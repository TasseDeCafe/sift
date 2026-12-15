import type { Candidate, Ledger, Settings, Verdict } from './policy';
import type { Hidden } from './review';
import type { Metered } from './sites';
import type { Label } from './haiku';

export type SharedRules = Omit<Settings, 'engine' | 'keyStorage'>;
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
  | { action: 'join'; rules: SharedRules; ledger: Ledger; items: Hidden[]; day: string }
  | { action: 'read' | 'clear' | 'review' }
  | { action: 'update'; rules: SharedRules; version: string }
  | { action: 'admit'; batch: (Candidate & { site: Metered })[]; version: string; day: string }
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
};

export type UIRequest =
  { type: 'join' | 'unlink' | 'review' | 'clearReview' } | { type: 'save'; patch: Edit };
export type FeedRequest =
  | { type: 'admit'; site: Metered; batch: Candidate[]; version?: string }
  | { type: 'haiku'; site: Metered; texts: string[]; version?: string }
  | { type: 'hide'; site: Metered; items: Hidden[]; version?: string }
  | { type: 'localCache'; site: Metered; request: CacheCommand };
export type Request = UIRequest | FeedRequest | { type: 'options' | 'cleanup' | 'pull' };
