import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { Check, LockKeyhole, Sparkles } from 'lucide-react';
import { names, sites } from '../../lib/sites';
import { availability, prepareModel } from '../../lib/model';
import { defaults, makeFilter, matchingTerm, type Settings } from '../../lib/policy';
import { reasons } from '../../lib/review';
import { Credentials, useCredentials } from './Credentials';
import { KeychainError } from '../../lib/keychain';
import { initial } from '../../lib/storage';
import { Wordmark, SiteIcon, Summary, ModeSelect, useSnapshot } from '../../ui/common';
import type { Edit } from '../../lib/sync-types';
import { SyncPanel } from './SyncPanel';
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
  credentials,
  saving,
}: {
  settings: Settings;
  patch: (s: Partial<Settings>) => void;
  credentials: ReturnType<typeof useCredentials>;
  saving: boolean;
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
        <Credentials
          credentials={credentials}
          saving={saving}
          select={(keyStorage) => patch({ keyStorage })}
        />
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
  const [changes, setChanges] = useState<Edit>({});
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
  const base = data?.settings ?? initial;
  const settings: Settings = {
    ...base,
    ...changes,
    modes: { ...base.modes, ...changes.modes },
    limits: { ...base.limits, ...changes.limits },
  };
  const credentials = useCredentials(settings);
  const dirty = Object.keys(changes).length > 0 || !!credentials.apiKey;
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
  const saved = data.settings;
  const patch = (delta: Edit) => {
    setChanges((previous) => ({
      ...previous,
      ...delta,
      ...(delta.modes && { modes: { ...previous.modes, ...delta.modes } }),
      ...(delta.limits && { limits: { ...previous.limits, ...delta.limits } }),
    }));
    setStatus('');
  };
  async function save(e: FormEvent) {
    e.preventDefault();
    if (settings.engine !== 'keywords' && !settings.instructions.trim()) {
      setStatus('Add your reading preferences first.');
      return;
    }
    setSaving(true);
    try {
      const submitter = (e.nativeEvent as SubmitEvent).submitter;
      await credentials.prepare(settings, saved, submitter?.getAttribute('name') === 'connect');
      if (!(await browser.runtime.sendMessage({ type: 'save', patch: changes })))
        throw Error('Settings unavailable');
      setChanges({});
      setStatus('Saved');
    } catch (error) {
      if (error instanceof KeychainError) credentials.setNotice(error.message);
      setStatus(
        error instanceof KeychainError
          ? 'Check reading preferences.'
          : 'Couldn’t save. Check sync and retry.',
      );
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
                  credentials.setApiKey('');
                  setStatus('');
                }}
              >
                Discard
              </button>
            )}
            <button
              className="primary"
              type="submit"
              disabled={!dirty || saving || credentials.busy}
            >
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </header>
      <div className="layout">
        <aside>
          <h1>Feed settings</h1>
          <Summary settings={settings} ledger={data.ledger} />
          <SyncPanel data={data} dirty={dirty || saving || credentials.busy} />
          <div className="privacy">
            <LockKeyhole size={17} />
            <div>
              <strong>Private by design</strong>
              <p>
                Sync stays on this Mac. Cloud filtering is optional. Shared links and messages stay
                open.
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
                    onChange={(value) => patch({ limits: { [site]: value } })}
                  />
                )}
                <ModeSelect
                  site={site}
                  value={settings.modes[site]}
                  onChange={(mode) => patch({ modes: { [site]: mode } })}
                />
              </div>
            ))}
            {settings.modes.reddit === 'limit' && (
              <div className="row budget reddit-batch">
                <label htmlFor="reddit-batch">Pause Reddit after</label>
                <select
                  id="reddit-batch"
                  value={settings.redditBatch ?? defaults.redditBatch}
                  onChange={(e) => patch({ redditBatch: Number(e.target.value) })}
                >
                  {[1, 2, 3, 5, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} new {n === 1 ? 'post' : 'posts'}
                    </option>
                  ))}
                  <option value={0}>No pauses</option>
                </select>
                <p>
                  Choose when to show the next group. This applies in this browser and never
                  increases your daily limit.
                </p>
              </div>
            )}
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
          <Model settings={settings} patch={patch} credentials={credentials} saving={saving} />
          <section className="card">
            <h2>Filter review</h2>
            {data.macVersion && (
              <p>
                Clearing or disabling review clears today’s shared history for all connected
                browsers.
              </p>
            )}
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
            <ReviewPanel
              key={data.macVersion ?? 'local'}
              enabled={data.settings.history}
              onTest={tryPost}
            />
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
