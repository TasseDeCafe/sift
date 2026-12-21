import { browser } from 'wxt/browser';
import { allowance } from './policy';
import { snapshot } from './storage';

const midnightAlarm = 'sift-midnight';

export function setupBadge(rollover: () => void) {
  const action = browser.action ?? browser.browserAction;
  let revision = 0;
  async function render() {
    const current = ++revision;
    const { settings, ledger, macVersion, syncFailed } = await snapshot();
    if (revision !== current) return;
    const { total, left } = allowance(settings, ledger);
    const paused = !!macVersion && syncFailed;
    const text = !total ? '' : paused ? '!' : String(left);
    const title = !total
      ? 'Sift'
      : paused
        ? 'Sift · Mac sync paused'
        : 'Sift · ' + left + (left === 1 ? ' post left today' : ' posts left today');
    await Promise.all([
      action.setBadgeBackgroundColor({ color: paused || !left ? '#944324' : '#18483e' }),
      action.setBadgeText({ text }),
      action.setTitle({ title }),
    ]);
  }
  const refresh = () => void render().catch(() => {});
  browser.storage.onChanged.addListener((changes, area) => {
    if (
      area === 'local' &&
      (changes.settings || changes.ledger || changes.macVersion || changes.syncFailed)
    )
      refresh();
  });
  // A sleeping MV3 worker has no reliable timers. Schedule each local midnight
  // separately so shorter and longer daylight-saving days work too.
  function schedule() {
    const when = new Date().setHours(24, 0, 0, 0);
    void browser.alarms.create(midnightAlarm, { when });
  }
  browser.alarms.onAlarm.addListener(({ name }) => {
    if (name !== midnightAlarm) return;
    schedule();
    rollover();
    refresh();
  });
  schedule();
  refresh();
}
