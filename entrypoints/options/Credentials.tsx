import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { access, cloudPermissions, cloudState, type Connection } from '../../lib/connection';
import { KeychainError, manageKeychain } from '../../lib/keychain';
import type { KeyStorage, Settings } from '../../lib/policy';

export function useCredentials(settings?: Settings) {
  const [apiKey, setApiKey] = useState('');
  const [connection, setConnection] = useState<Connection>({ connected: false });
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const storage = settings?.keyStorage ?? 'session';
  const haiku = settings?.engine === 'haiku';

  useEffect(() => {
    let current = 0;
    setNotice('');
    setApiKey('');
    setConnection({ connected: false });
    if (!haiku) return;
    const sync = () => {
      const id = ++current;
      void cloudState(storage)
        .then((state) => {
          if (id === current) setConnection(state);
        })
        .catch(() => {});
    };
    sync();
    const events = browser.storage.session.onChanged;
    events.addListener(sync);
    window.addEventListener('focus', sync);
    return () => {
      current++;
      events.removeListener(sync);
      window.removeEventListener('focus', sync);
    };
  }, [storage, haiku]);

  async function disconnect() {
    await browser.permissions.remove(cloudPermissions(storage));
    await browser.storage.session.remove(['haikuKey', 'haikuError']);
    await browser.storage.local.set({ revision: Date.now() });
    setApiKey('');
    setConnection({ connected: false });
  }

  async function change(action: 'disconnect' | 'replace' | 'delete') {
    setBusy(true);
    setNotice('');
    try {
      if (action === 'replace') {
        await manageKeychain('replace');
        await browser.storage.session.remove('haikuError');
        await browser.storage.local.set({ revision: Date.now() });
        setConnection({ connected: true });
      } else {
        if (action === 'delete') await manageKeychain('delete');
        await disconnect();
      }
    } catch (error) {
      setNotice(
        error instanceof KeychainError
          ? error.message
          : 'Could not update the connection. Please retry.',
      );
    } finally {
      setBusy(false);
    }
  }

  // Call permissions.request directly from the form submission user gesture.
  async function prepare(next: Settings, previous: Settings, connect: boolean) {
    setNotice('');
    const old = previous.keyStorage ?? 'session';
    if (next.engine === 'haiku') {
      // An unrelated settings edit should not reconnect a disconnected browser.
      const switching = previous.engine !== 'haiku' || old !== storage;
      if (
        (storage === 'keychain' && (switching || connect)) ||
        (storage === 'session' && apiKey.trim())
      ) {
        if (!(await browser.permissions.request(cloudPermissions(storage)))) {
          throw new KeychainError('Permission declined. Your saved settings are unchanged.');
        }
        if (storage === 'keychain') {
          try {
            if (!(await manageKeychain('setup'))) throw new KeychainError('No key was saved.');
          } catch (error) {
            // Leave an existing session connection and its data consent intact on cancellation.
            if (previous.engine !== 'haiku')
              await browser.permissions.remove(cloudPermissions(storage));
            else if (old !== storage) await browser.permissions.remove(access(storage));
            throw error;
          }
          await browser.storage.session.remove(['haikuKey', 'haikuError']);
        } else if (apiKey.trim()) {
          await browser.storage.session.set({ haikuKey: apiKey.trim() });
          await browser.storage.session.remove('haikuError');
        }
        setConnection({ connected: true });
      }
      if (old !== storage) await browser.permissions.remove(access(old));
    } else if (previous.engine === 'haiku') {
      await browser.storage.session.remove(['haikuKey', 'haikuError']);
      await browser.permissions.remove(cloudPermissions(old));
    }
    setApiKey('');
  }

  return { apiKey, setApiKey, connection, storage, notice, setNotice, busy, change, prepare };
}

export function Credentials({
  credentials,
  select,
  saving,
}: {
  credentials: ReturnType<typeof useCredentials>;
  select: (storage: KeyStorage) => void;
  saving: boolean;
}) {
  const {
    storage,
    apiKey,
    setApiKey,
    connection: { connected, problem },
    notice,
    change,
    busy,
  } = credentials;
  const keychain = storage === 'keychain';
  return (
    <div className="cloud">
      <strong>Send selected feed text to Anthropic</strong>
      <p>
        Haiku receives your written preferences and feed excerpts, which can include names and
        links. API usage is billed to your account. Direct messages, review history and Instagram
        are excluded.
      </p>
      <div className="budget row">
        <label htmlFor="key-storage">API key storage</label>
        <select
          id="key-storage"
          value={storage}
          disabled={busy || saving}
          onChange={(event) => select(event.target.value as KeyStorage)}
        >
          <option value="session">This browser session</option>
          <option value="keychain">macOS Keychain</option>
        </select>
      </div>
      {keychain ? (
        <>
          <p>
            {connected
              ? 'A key is saved in this Mac’s Keychain.'
              : 'Save changes to use the key on this Mac. If there’s no key yet, a secure macOS prompt will ask for it.'}
          </p>
          <p>
            The Sift helper shares one key across enabled browsers on this Mac and sends requests
            directly to Anthropic. The key stays out of the extension.
          </p>
          <div className="actions">
            {connected ? (
              <>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || saving}
                  onClick={() => void change('replace')}
                >
                  Replace key…
                </button>
                <button
                  type="button"
                  disabled={busy || saving}
                  onClick={() => void change('disconnect')}
                >
                  Disconnect this browser
                </button>
                <button
                  type="button"
                  className="delete-key"
                  disabled={busy || saving}
                  onClick={() => void change('delete')}
                >
                  Delete from Keychain…
                </button>
              </>
            ) : (
              <button type="submit" name="connect" className="secondary" disabled={busy || saving}>
                {saving ? 'Connecting…' : 'Save and connect Keychain'}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <label className="field">
            Anthropic API key
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                connected
                  ? 'Session key set. Enter a new key to replace it.'
                  : 'Paste your key for this browser session'
              }
            />
          </label>
          <p>
            {connected ? 'Session key saved.' : 'Without a key, keyword filters apply.'} The key is
            cleared when you restart the browser. Sift sends it only to Anthropic.
          </p>
          {connected && (
            <button
              className="secondary"
              type="button"
              disabled={busy || saving}
              onClick={() => void change('disconnect')}
            >
              Forget key and disconnect
            </button>
          )}
        </>
      )}
      <p>
        <a target="_blank" rel="noreferrer" href="https://platform.claude.com/settings/keys">
          Manage Anthropic keys
        </a>
      </p>
      {(notice || problem) && (
        <p role="alert" className="error">
          {notice || problem + ' Using keywords.'}
        </p>
      )}
    </div>
  );
}
