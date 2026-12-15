import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUpRight, Settings2, Link2, SlidersHorizontal } from 'lucide-react';
import { browser } from 'wxt/browser';
import { names, sites, type Site } from '../../lib/sites';
import { cloudState } from '../../lib/connection';
import type { Mode } from '../../lib/policy';
import { ModeSelect, SiteIcon, Summary, Wordmark, useSnapshot } from '../../ui/common';
import './style.css';

function Popup() {
  const { data, failed } = useSnapshot();
  const [error, setError] = useState(false);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    if (data?.settings.engine === 'haiku') {
      void cloudState(data.settings.keyStorage)
        .then((state) => setFallback(!state.connected || !!state.problem))
        .catch(() => setFallback(true));
    } else setFallback(false);
  }, [data]);
  if (failed) return <p role="alert">Couldn’t load your preferences. Reopen Sift to retry.</p>;
  if (!data) return <Wordmark />;
  const { settings, ledger } = data;
  async function setMode(site: Site, mode: Mode) {
    setError(false);
    try {
      await browser.storage.local.set({
        settings: { ...settings, modes: { ...settings.modes, [site]: mode } },
      });
    } catch {
      setError(true);
    }
  }
  const options = () => void browser.runtime.openOptionsPage();
  return (
    <>
      <header>
        <Wordmark />
        <button className="settings" onClick={options} aria-label="Settings">
          <Settings2 size={19} />
        </button>
      </header>
      <Summary settings={settings} ledger={ledger} />
      <div className="row heading">
        <h1>Your feeds</h1>
        <span>Resets at midnight</span>
      </div>
      {sites.map((site) => {
        const seen = ledger.seen.filter((record) => record.site === site).length;
        return (
          <div key={site} className="site">
            <SiteIcon site={site} />
            <span className="site-name">{names[site]}</span>
            {site !== 'instagram' && settings.modes[site] === 'limit' && (
              <span className="count">
                {seen}
                {settings.separate ? ' / ' + settings.limits[site] : ' seen'}
              </span>
            )}
            <ModeSelect
              site={site}
              value={settings.modes[site]}
              onChange={(mode) => void setMode(site, mode)}
            />
          </div>
        );
      })}
      {error && (
        <p role="alert" className="error">
          Couldn’t save. Please try again.
        </p>
      )}
      <button className="primary" onClick={options}>
        <SlidersHorizontal size={16} />
        Filters and limits
        <ArrowUpRight size={17} />
      </button>
      <footer>
        {fallback ? (
          <button onClick={options}>Haiku unavailable · Using keywords</button>
        ) : (
          <>
            <Link2 size={15} />
            Shared links always open
          </>
        )}
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Popup />);
