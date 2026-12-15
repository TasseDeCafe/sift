import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { Check, LockKeyhole, Sparkles } from 'lucide-react';
import { names, sites } from '../../lib/sites';
import { availability, prepareModel } from '../../lib/model';
import { makeFilter, matchingTerm, type Settings } from '../../lib/policy';
import { reasons } from '../../lib/review';
import { cloudPermissions, cloudState } from '../../lib/connection';
import { initial } from '../../lib/storage';
import { Wordmark, SiteIcon, Summary, ModeSelect, useSnapshot } from '../../ui/common';
import { ReviewPanel } from './Review';
import './style.css';

function Toggle({
  title,
  body,
  onChange,
  checked,
  disabled = false,
}: {
  title: string;
  body: string;
  onChange: (v: boolean) => void;
  checked: boolean;
  disabled?: boolean;
}) {
  return (
    <label className="toggle">
      <span>
        <strong>{title}</strong>
        <span className="help">{body}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={title}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function Amount({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <input
      className="amount"
      aria-label={label}
      type="number"
      min="1"
      max="200"
      required
      value={value || ''}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

function Model({
  settings,
  patch,
  apiKey,
  setApiKey,
  connected,
  problem,
  forget,
}: {
  settings: Settings;
  patch: (s: Partial<Settings>) => void;
  apiKey: string;
  setApiKey: (key: string) => void;
  connected: boolean;
  problem?: string;
  forget: () => void;
}) {
  const [state, setState] = useState<Availability>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    void availability().then(setState);
  }, []);
  async function download() {
    setBusy('Preparing…');
    setError('');
    try {
      await prepareModel((p) => setBusy('Downloading ' + p + '%'));
      setState(await availability());
    } catch {
      setError('The model could not start. Check Chrome’s device requirements and try again.');
    } finally {
      setBusy('');
    }
  }
  return (
    <section className="card">
      <h2>
        Reading preferences <Sparkles size={18} />
      </h2>
      <p>
        AI can interpret your preferences in place of keyword inclusion. Muted phrases and
        engagement rules still apply.
      </p>
      <div className="budget row">
        <label htmlFor="engine">Filter with</label>
        <select
          id="engine"
          value={settings.engine}
          onChange={(event) => patch({ engine: event.target.value as Settings['engine'] })}
        >
          <option value="keywords">Keywords only</option>
          <option value="local" disabled={state !== 'available'}>
            On-device AI{state !== 'available' ? ' (unavailable)' : ''}
          </option>
          <option value="haiku">Claude Haiku 5.5</option>
        </select>
      </div>
      {settings.engine === 'haiku' && (
        <div className="cloud">
          <strong>Send selected feed text to Anthropic</strong>
          <p>
            Saving in Haiku mode sends your written preferences and feed excerpts, which can include
            names and links, to Anthropic for classification. API usage is billed to your account.
            Direct messages, review history and Instagram are excluded.
          </p>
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
            cleared when you restart the browser. Sift sends it only to Anthropic.{' '}
            <a target="_blank" rel="noreferrer" href="https://platform.claude.com/settings/keys">
              Manage keys
            </a>
          </p>
          {problem && <p className="error">{problem} Using keywords.</p>}
          {connected && (
            <button className="secondary" type="button" onClick={forget}>
              Forget key and disconnect
            </button>
          )}
        </div>
      )}
      {(state === 'downloadable' || state === 'downloading') && settings.engine !== 'haiku' && (
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={!!busy}
            onClick={() => void download()}
          >
            {busy || 'Set up local model'}
          </button>
          Chrome may download several GB.
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <label className="field">
        What is worth reading?
        <textarea
          rows={7}
          placeholder="Keep original research with evidence and skip repetitive commentary."
          value={settings.instructions}
          maxLength={3000}
          required={settings.engine !== 'keywords'}
          onChange={(e) => patch({ instructions: e.target.value })}
        />
      </label>
      <p>
        Only titles, captions and post text are evaluated. If the model is unavailable or slow, Sift
        uses your topic list.
      </p>
    </section>
  );
}

function Options() {
  const { data, failed } = useSnapshot();
  const [changes, setChanges] = useState<Partial<Settings>>({});
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [sample, setSample] = useState('');
  const tester = useRef<HTMLDetailsElement>(null);
  function tryPost(text: string) {
    setSample(text);
    if (tester.current) {
      tester.current.open = true;
      tester.current.scrollIntoView({ block: 'center' });
      tester.current.querySelector('textarea')?.focus({ preventScroll: true });
    }
  }
  const [apiKey, setApiKey] = useState('');
  const [connection, setConnection] = useState<Awaited<ReturnType<typeof cloudState>>>({
    connected: false,
    problem: undefined,
  });
  useEffect(() => {
    const sync = () =>
      void cloudState()
        .then(setConnection)
        .catch(() => {});
    sync();
    browser.storage.session.onChanged.addListener(sync);
    return () => browser.storage.session.onChanged.removeListener(sync);
  }, []);
  const dirty = Object.keys(changes).length > 0 || !!apiKey;
  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  if (failed) return <p role="alert">Couldn’t open Sift settings. Reload to try again.</p>;
  if (!data) return null;
  const settings = { ...data.settings, ...changes };
  const patch = (delta: Partial<Settings>) => {
    setChanges((previous) => ({ ...previous, ...delta }));
    setStatus('');
  };
  async function disconnect() {
    await browser.storage.session.remove(['haikuKey', 'haikuError']);
    setApiKey('');
    await browser.storage.local.set({ revision: Date.now() });
    await browser.permissions.remove(cloudPermissions);
    setConnection({ connected: false, problem: undefined });
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (settings.engine !== 'keywords' && !settings.instructions.trim()) {
      setStatus('Add your reading preferences first.');
      return;
    }
    setSaving(true);
    try {
      if (settings.engine === 'haiku' && (apiKey.trim() || connection.connected)) {
        if (!(await browser.permissions.request(cloudPermissions))) {
          setStatus('Permission declined. No settings changed.');
          return;
        }
        if (apiKey.trim()) {
          await browser.storage.session.set({ haikuKey: apiKey.trim() });
          await browser.storage.session.remove('haikuError');
          setApiKey('');
        }
      } else if (settings.engine !== 'haiku') {
        if (connection.connected) await disconnect();
        setApiKey('');
      }
      await browser.storage.local.set({ settings, revision: Date.now() });
      if (!settings.history) await browser.runtime.sendMessage({ type: 'clearReview' });
      setChanges({});
      setStatus('Saved');
    } catch {
      setStatus('Couldn’t save. Please retry.');
    } finally {
      setSaving(false);
    }
  }
  const decision = makeFilter(settings)(sample);
  const match = matchingTerm(decision === 'muted' ? settings.exclude : settings.include, sample);
  return (
    <form onSubmit={save}>
      <header>
        <div className="bar">
          <Wordmark />
          <div className="actions">
            <span role="status">
              {status === 'Saved' ? (
                <>
                  <Check size={15} /> Saved
                </>
              ) : (
                status
              )}
            </span>
            {dirty && (
              <button
                type="button"
                onClick={() => {
                  setChanges({});
                  setApiKey('');
                  setStatus('');
                }}
              >
                Discard
              </button>
            )}
            <button className="primary" type="submit" disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </header>
      <div className="layout">
        <aside>
          <h1>Feed settings</h1>
          <Summary settings={settings} ledger={data.ledger} />
          <div className="privacy">
            <LockKeyhole size={17} />
            <div>
              <strong>Private by design</strong>
              <p>
                History stays in this browser. Cloud filtering is optional. Shared links and
                messages stay open.
              </p>
            </div>
          </div>
        </aside>
        <main>
          <section className="card">
            <h2>Daily limit</h2>
            <p>Unique posts count when they come into view. Resets at local midnight.</p>
            <div className="row budget">
              <select
                value={settings.separate ? 'each' : 'shared'}
                aria-label="Limit type"
                onChange={(e) => patch({ separate: e.target.value === 'each' })}
              >
                <option value="shared">One shared limit</option>
                <option value="each">Separate limits per site</option>
              </select>
              {!settings.separate && (
                <label>
                  <Amount
                    label="Posts per day"
                    value={settings.limit}
                    onChange={(limit) => patch({ limit })}
                  />{' '}
                  posts / day
                </label>
              )}
            </div>
            {sites.map((site) => (
              <div className="site" key={site}>
                <SiteIcon site={site} />
                <span className="site-name">{names[site]}</span>
                {settings.separate && site !== 'instagram' && settings.modes[site] === 'limit' && (
                  <Amount
                    label={names[site] + ' daily limit'}
                    value={settings.limits[site]}
                    onChange={(value) => patch({ limits: { ...settings.limits, [site]: value } })}
                  />
                )}
                <ModeSelect
                  site={site}
                  value={settings.modes[site]}
                  onChange={(mode) => patch({ modes: { ...settings.modes, [site]: mode } })}
                />
              </div>
            ))}
            <p className="note">
              Filtered feeds use your rules and limit. Blocked feeds stay hidden. Original feeds are
              untouched.
            </p>
          </section>
          <section className="card">
            <h2>Content filters</h2>
            <p>
              Separate words or phrases with commas or new lines. Matching ignores capitalization.
              Muted phrases take priority.
            </p>
            <label className="field">
              Topics to keep
              <textarea
                rows={5}
                maxLength={5000}
                value={settings.include}
                onChange={(e) => patch({ include: e.target.value })}
                placeholder="Leave empty to include all topics"
              />
            </label>
            <Toggle
              title="Include Cyrillic captions"
              body="Also keep posts with at least five Cyrillic letters. This can include languages other than Russian."
              checked={settings.russian}
              onChange={(russian) => patch({ russian })}
            />
            <label className="field">
              Muted phrases
              <textarea
                rows={4}
                maxLength={5000}
                value={settings.exclude}
                onChange={(e) => patch({ exclude: e.target.value })}
                placeholder="e.g. limited offer, giveaway"
              />
            </label>
            <Toggle
              title="Hide engagement bait"
              body="Skip common requests for likes, shares and comments."
              checked={settings.bait}
              onChange={(bait) => patch({ bait })}
            />
            <Toggle
              title="Skip repeated links"
              body="Count the same external article once across filtered feeds each day."
              checked={settings.deduplicate}
              onChange={(deduplicate) => patch({ deduplicate })}
            />
            <Toggle
              title="Reduce distractions"
              body="Hide supported suggestions, promotions and sidebars on feed pages."
              checked={settings.quiet}
              onChange={(quiet) => patch({ quiet })}
            />
            <details ref={tester}>
              <summary>Test your keyword filters</summary>
              <textarea
                rows={3}
                value={sample}
                onChange={(e) => setSample(e.target.value)}
                aria-label="Sample post"
                placeholder="Paste a title or a post here. It won't be saved."
              />
              <output>
                {sample &&
                  (decision === 'keep'
                    ? 'Kept by keyword filters'
                    : 'Hidden · ' + reasons[decision])}
                {sample && match && ' · “' + match + '”'}
              </output>
            </details>
          </section>
          <Model
            settings={settings}
            patch={patch}
            apiKey={apiKey}
            setApiKey={setApiKey}
            {...connection}
            forget={() => void disconnect()}
          />
          <section className="card">
            <h2>Filter review</h2>
            <Toggle
              title="Keep today’s hidden posts"
              body="Store up to 100 excerpts, reasons and available post links locally. Turning this off clears them when you save."
              checked={settings.history}
              onChange={(history) => patch({ history })}
            />
            <p>
              Review takes a 12-second pause on this page. Blocked feeds and posts past your daily
              limit are excluded.
            </p>
            <ReviewPanel enabled={data.settings.history} onTest={tryPost} />
          </section>
          <footer>
            <button type="button" onClick={() => patch(initial)}>
              Restore starting preferences
            </button>
            <span>Sift {browser.runtime.getManifest().version}</span>
          </footer>
        </main>
      </div>
    </form>
  );
}

createRoot(document.getElementById('root')!).render(<Options />);
