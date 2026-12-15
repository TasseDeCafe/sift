import { browser } from 'wxt/browser';
import { defaults, today, type Ledger, type Settings } from './policy';

// Source ZIP exclusions alone do not protect values in compiled JS.
const profiles = import.meta.env.SIFT_RELEASE
  ? {}
  : import.meta.glob<Partial<Settings>>('../preferences.local.json', {
      eager: true,
      import: 'default',
    });
export const initial: Settings = { ...defaults, ...Object.values(profiles)[0] };

export async function snapshot() {
  const data = await browser.storage.local.get(['settings', 'ledger']);
  return {
    settings: (data.settings as Settings | undefined) ?? initial,
    ledger: today(data.ledger as Ledger | undefined),
  };
}
