import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { browser } from 'wxt/browser';
import { names, sites, type Site } from '../lib/sites';
import { type Ledger, type Mode, type Settings } from '../lib/policy';
import { snapshot, refreshShared } from '../lib/storage';
import './common.css';

export function useSnapshot() {
  const [data, setData] = useState<Awaited<ReturnType<typeof snapshot>>>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let request = 0;
    let linked = false;
    function load() {
      const current = ++request;
      void snapshot()
        .then((v) => {
          if (request !== current) return;
          const justLinked = !linked && !!v.macVersion;
          linked = !!v.macVersion;
          setData(v);
          if (justLinked && !document.hidden) void refreshShared();
        })
        .catch(() => setFailed(true));
    }
    const pull = () => {
      if (document.hidden) return;
      if (linked) void refreshShared().then(load);
      else load();
    };
    load();
    window.addEventListener('focus', pull);
    document.addEventListener('visibilitychange', pull);
    browser.storage.onChanged.addListener(load);
    const interval = setInterval(pull, 10000);
    return () => {
      window.removeEventListener('focus', pull);
      document.removeEventListener('visibilitychange', pull);
      browser.storage.onChanged.removeListener(load);
      clearInterval(interval);
    };
  }, []);
  return { data, failed };
}

export function Wordmark() {
  return (
    <div className="brand">
      <img src="/mark.svg" width="32" height="32" alt="" />
      Sift
    </div>
  );
}

export function Landscape() {
  return (
    <svg
      className="landscape"
      viewBox="0 0 360 152"
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#e9eadb" />
          <stop offset="1" stopColor="#ffe7bd" />
        </linearGradient>
        <linearGradient id="water" x2="0" y2="1">
          <stop stopColor="#f4d8ac" />
          <stop offset="1" stopColor="#8dc0ad" />
        </linearGradient>
        <linearGradient id="mist">
          <stop stopColor="#f3efe0" />
          <stop offset=".31" stopColor="#f3efe0" stopOpacity=".96" />
          <stop offset=".69" stopColor="#f3efe0" stopOpacity="0" />
        </linearGradient>
        <g id="tree">
          <path d="M0 0 -3 9 -1 8 -6 16 -3 15 -8 24 -5 23 -10 32 -1 31 -1 36 1 36 1 31 10 32 5 23 8 24 3 15 6 16 1 8 3 9Z" />
        </g>
        <pattern id="trees" width="16" height="48" patternUnits="userSpaceOnUse">
          <use href="#tree" transform="translate(6 5) scale(.62 .84)" />
          <use href="#tree" transform="translate(13 17) scale(.5 .7)" />
        </pattern>
      </defs>
      <path d="M0 0h360v152H0z" fill="url(#sky)" />
      <circle cx="268" cy="66" r="32" fill="#fc9f67" />
      <path
        d="M155 44h75l-18-3-7-4-12 1-13-4-12 7zm134 8h74l-10-6-10-1-8-4-9 4-9 2z"
        fill="#fffae9"
        opacity=".7"
      />
      <g fill="none" stroke="#435e50" strokeWidth="1.45" strokeLinecap="round">
        <path d="M218 27q5-1 8 4 2-6 7-6M203 36q4 0 6 3 2-4 5-4M239 42q3 0 5 3 1-4 4-4" />
      </g>
      <path
        d="M0 93L200 61 235 77 247 72 268 81 290 74 308 61 332 66 360 49V115H0"
        fill="#b9cbb6"
      />
      <path d="M0 101L152 57 175 66 202 75 225 90 272 101 360 89V142H0" fill="#7fae98" />
      <path d="M360 59L329 71 314 77 301 88 284 92 268 100 243 104H360" fill="#699684" />
      <path d="M0 102h360v50H0z" fill="url(#water)" />
      <path
        d="M258 104h21l-7 2 14 2-31 1 12 3-17 1 23 2-3 2 12 1-38 2 30 3-18 2 30 3-45 3 25-1"
        fill="#ffefc6"
      />
      <path
        d="M199 108h23m8 6h20m-43 6h23m44 2h13m-11-8h22m-18-9h29m-65 25h-22"
        stroke="#fff4d6"
        strokeLinecap="round"
        opacity=".76"
      />
      <path d="M0 82Q144 50 231 111L0 116" fill="#43846f" />
      <path d="M130 152V119L168 121 195 132 223 134 253 152" fill="#275f54" />
      <g fill="#295f50">
        {Array.from({ length: 15 }, (_, i) => (
          <use
            key={i}
            href="#tree"
            transform={
              'translate(' +
              (370 - i * 6) +
              ' ' +
              (60 + i * 2.9 - (i % 3) * 3) +
              ') scale(.58 ' +
              (1.05 - i * 0.05) +
              ')'
            }
          />
        ))}
        <path d="M360 79L318 100 284 106 360 111Z" />
      </g>
      <g fill="#143f38">
        <path d="M360 96L326 120 300 125 288 132 272 136 248 152H360Z" />
        {[
          [356, 45, 2],
          [340, 66, 1.65],
          [321, 86, 1.23],
          [309, 99, 0.9],
          [297, 111, 0.65],
          [289, 116, 0.58],
          [277, 126, 0.38],
          [330, 85, 1.2],
          [179, 90, 1.24],
          [195, 104, 0.92],
          [208, 117, 0.61],
          [220, 118, 0.72],
          [235, 130, 0.45],
        ].map(([x, y, s], i) => (
          <use key={i} href="#tree" transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'} />
        ))}
        <path d="M172 124L231 136 247 152H158Z" />
      </g>
      <path d="M0 0h360v152H0z" fill="url(#mist)" />
    </svg>
  );
}

export function Summary({ settings, ledger }: { settings: Settings; ledger: Ledger }) {
  let total = settings.limit,
    used = ledger.seen.length;
  const limited = sites.filter((site) => site !== 'instagram' && settings.modes[site] === 'limit');
  if (settings.separate) {
    total = 0;
    used = 0;
    for (const site of limited) {
      if (site === 'instagram') continue;
      total += settings.limits[site];
      used += Math.min(
        settings.limits[site],
        ledger.seen.filter((entry) => entry.site === site).length,
      );
    }
  }
  const left = Math.max(0, total - used);
  return (
    <section className="summary">
      <Landscape />
      <div className="stats">
        <div className="eyebrow">Daily allowance</div>
        {limited.length ? (
          <>
            <div className="number">
              {left}
              <span> / {total}</span>
            </div>
            <div>{left === 1 ? 'post' : 'posts'} left today</div>
          </>
        ) : (
          <div className="none">No metered feeds</div>
        )}
      </div>
    </section>
  );
}

export function SiteIcon({ site }: { site: Site }) {
  const marks = {
    x: (
      <path
        fill="currentColor"
        d="M3 3h5.65l4.7 6.26L18.6 3h2.14l-6.38 7.6L21.9 21h-5.67l-5.19-6.95L5.15 21H3l7.04-8.32L3 3zm3 1.53 11.02 14.94h1.92L7.88 4.53z"
      />
    ),
    reddit: (
      <>
        <g fill="white">
          <ellipse cx="12" cy="14" rx="8.6" ry="6" />
          <circle cx="4.3" cy="12" r="2.4" />
          <circle cx="19.7" cy="12" r="2.4" />
          <circle cx="17.4" cy="5" r="1.6" />
        </g>
        <path d="m12 9 1-5 4 1" stroke="white" fill="none" strokeWidth="1.2" />
        <g fill="#ee5024">
          <circle cx="8.8" cy="13.6" r="1.35" />
          <circle cx="15.2" cy="13.6" r="1.35" />
        </g>
        <path
          d="M8.8 16.7Q12 18.9 15.2 16.7"
          fill="none"
          stroke="#ee5024"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </>
    ),
    hn: <path d="m6 5 6 9 6-9m-6 9v6" stroke="white" fill="none" strokeWidth="2.1" />,
    linkedin: (
      <path
        d="M5 9h3v10H5zm1.5-5a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM10 9h3v1.4c1-1.6 2.4-1.7 3.1-1.7 2.8 0 3.9 1.6 3.9 4.7V19h-3.2v-5c0-1.5-.3-2.5-1.7-2.5-1.3 0-2 1-2 2.6V19H10z"
        fill="white"
      />
    ),
    instagram: (
      <>
        <g stroke="white" strokeWidth="1.9" fill="none">
          <rect x="4" y="4" width="16" height="16" rx="5" />
          <circle cx="12" cy="12" r="3.7" />
        </g>
        <circle cx="16.8" cy="7.2" r="1.1" fill="white" />
      </>
    ),
  };
  return (
    <svg className={'site-icon ' + site} aria-hidden="true" viewBox="0 0 24 24">
      {marks[site]}
    </svg>
  );
}

export function ModeSelect({
  site,
  value,
  onChange,
}: {
  site: Site;
  value: Mode;
  onChange: (value: Mode) => void;
}) {
  return (
    <span className={'mode ' + value}>
      <select
        aria-label={names[site] + ' feed'}
        value={value}
        onChange={(e) => onChange(e.target.value as Mode)}
      >
        {site !== 'instagram' && <option value="limit">Filtered</option>}
        <option value="block">Blocked</option>
        <option value="off">Original</option>
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </span>
  );
}
