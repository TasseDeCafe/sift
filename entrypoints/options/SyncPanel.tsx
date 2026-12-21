import { useState } from 'react';
import { browser } from 'wxt/browser';
import { MonitorCheck, RefreshCw, Unplug } from 'lucide-react';
import type { snapshot } from '../../lib/storage';
import { syncPermission } from '../../lib/sync';
import { syncHelp, type SyncIssue } from '../../lib/sync-errors';

// A new grant can precede availability of the native messaging API in the
// background worker. Retry only user-initiated, idempotent connect/read actions.
// Keep the original permission request inside the click handler.
async function connect(type: 'join' | 'pull'): Promise<SyncIssue | undefined> {
  for (const delay of [0, 250, 750]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const reply: true | { issue: SyncIssue } | null = await browser.runtime
      .sendMessage({ type })
      .catch(() => null);
    if (reply === true) return;
    const issue = reply?.issue ?? 'startup';
    if (issue !== 'startup') return issue;
  }
  return 'startup';
}

export function SyncPanel({
  data,
  dirty,
}: {
  data: Awaited<ReturnType<typeof snapshot>>;
  dirty: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const linked = !!data.macVersion;
  const failed = linked && data.syncFailed;
  async function act(type: 'join' | 'unlink' | 'pull') {
    setBusy(true);
    setNotice('');
    try {
      if (type === 'join' || type === 'pull') {
        // A sync grant must never reactivate a previously revoked Keychain connection.
        const existing = browser.permissions.contains(syncPermission);
        if (!(await browser.permissions.request(syncPermission))) {
          setNotice('Sift needs permission to talk to the Mac helper.');
          return;
        }
        if (!(await existing) && data.settings.keyStorage === 'keychain') {
          await browser.storage.local.set({ keychainDisconnected: true });
        }
        const issue = await connect(type);
        if (issue) {
          setNotice(syncHelp[issue]);
          return;
        }
      } else {
        if (!(await browser.runtime.sendMessage({ type }))) throw Error('Unavailable');
        const { keychainDisconnected } = await browser.storage.local.get('keychainDisconnected');
        if (
          data.settings.engine !== 'haiku' ||
          data.settings.keyStorage !== 'keychain' ||
          keychainDisconnected
        ) {
          await browser.permissions.remove(syncPermission);
        }
      }
      setNotice(
        type === 'unlink'
          ? 'Using the last settings and count in this browser.'
          : type === 'join'
            ? 'Connected. Enable sync in your other browser too.'
            : 'Up to date.',
      );
    } catch {
      setNotice(
        type === 'unlink'
          ? 'Couldn’t disconnect sync. Reopen Sift settings and try again.'
          : 'The browser could not grant access to the Mac helper. Check Sift’s permissions and retry.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={'mac-sync' + (linked ? ' linked' : '')} aria-labelledby="sync-title">
      <div className="row">
        <strong id="sync-title">
          <MonitorCheck size={17} />
          Sync on this Mac
        </strong>
        <span className={'sync-state' + (failed ? ' issue' : '')}>
          {failed ? 'Paused' : linked ? 'On' : 'Off'}
        </span>
      </div>
      {linked ? (
        <>
          <p>
            {failed
              ? 'New feed posts are paused until Sift can check the shared allowance. Direct links still work.'
              : 'Connected browsers share today’s allowance, feed rules, saved articles, notes, reading preferences, AI results and filter review.'}
          </p>
          <p>AI and key access stay separate. Disconnecting leaves the shared data on this Mac.</p>
        </>
      ) : (
        <>
          <p>
            Share one allowance, feed rules, saved articles, notes, reading preferences, AI results
            and review history between browsers on this Mac.
          </p>
          <p>
            The first browser sets the rules. Others adopt them and merge today’s posts. AI access
            stays separate.
          </p>
        </>
      )}
      {dirty && <p>Save or discard your edits before changing sync.</p>}
      <div className="actions">
        {linked ? (
          <>
            <button
              type="button"
              className="secondary"
              disabled={busy || dirty}
              onClick={() => void act('pull')}
            >
              <RefreshCw size={14} />
              {failed ? 'Retry' : 'Sync now'}
            </button>
            <button type="button" disabled={busy || dirty} onClick={() => void act('unlink')}>
              <Unplug size={14} />
              Disconnect sync
            </button>
          </>
        ) : (
          <button
            type="button"
            className="secondary"
            disabled={busy || dirty}
            onClick={() => void act('join')}
          >
            {busy ? 'Connecting…' : 'Connect this browser'}
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
