import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, History, X } from 'lucide-react';
import { browser } from 'wxt/browser';
import { names } from '../../lib/sites';
import { reasons, updateReview, type Review } from '../../lib/review';
import { SiteIcon } from '../../ui/common';

export function ReviewPanel({
  enabled,
  onTest,
}: {
  enabled: boolean;
  onTest: (text: string) => void;
}) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [review, setReview] = useState<Review>();
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!seconds) return;
    const id = setTimeout(() => {
      if (!document.hidden) setSeconds(seconds - 1);
    }, 1000);
    const cancel = () => {
      if (document.hidden) setSeconds(null);
    };
    document.addEventListener('visibilitychange', cancel);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, [seconds]);

  const showing = !!review;
  useEffect(() => {
    if (!showing) return;
    let active = true;
    async function refresh() {
      if (document.hidden) return;
      try {
        const result: Review | null = await browser.runtime.sendMessage({ type: 'review' });
        if (!active) return;
        if (!result) throw Error('Unavailable');
        const next = updateReview(result);
        setReview(next);
        setPage((current) => Math.min(current, Math.max(0, Math.ceil(next.items.length / 5) - 1)));
      } catch {
        if (active) {
          dialog.current?.close();
          setStatus('Review is unavailable. Try again.');
        }
      }
    }
    const timer = setInterval(() => void refresh(), 10000);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [showing]);

  async function open() {
    setStatus('');
    if (seconds === null) {
      setSeconds(12);
      return;
    }
    if (seconds > 0) return;
    try {
      const result: Review | null = await browser.runtime.sendMessage({ type: 'review' });
      if (!result) throw Error('Review unavailable');
      setReview(updateReview(result));
      setPage(0);
      dialog.current?.showModal();
    } catch {
      setStatus('Review is unavailable. Try again.');
    }
    setSeconds(null);
  }
  async function clear() {
    const ok = await browser.runtime.sendMessage({ type: 'clearReview' });
    setStatus(ok ? 'History cleared.' : 'Couldn’t clear history. Try again.');
    setSeconds(null);
  }
  const items = review?.items.slice().reverse() ?? [];
  return (
    <>
      <div className="actions">
        {enabled && (
          <button
            className="secondary"
            type="button"
            onClick={() => void open()}
            disabled={!!seconds}
          >
            <History size={16} />
            {seconds === null
              ? 'Review hidden posts'
              : seconds > 0
                ? 'Wait ' + seconds + 's'
                : 'Open today’s review'}
          </button>
        )}
        {seconds !== null ? (
          <button type="button" onClick={() => setSeconds(null)}>
            Cancel
          </button>
        ) : (
          <button type="button" onClick={() => void clear()}>
            Clear history
          </button>
        )}
        <span role="status">{status}</span>
      </div>
      <dialog aria-labelledby="review-title" ref={dialog} onClose={() => setReview(undefined)}>
        <div className="row">
          <h2 id="review-title">Today’s hidden posts</h2>
          <button aria-label="Close review" type="button" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </div>
        <p>
          Use the reason on each post to adjust your filters. Only the last 100 excerpts are kept.
        </p>
        {!items.length && <h3>No filtered posts to review today.</h3>}
        {items.slice(page * 5, page * 5 + 5).map((item) => (
          <article key={item.site + item.id}>
            <div className="source">
              <SiteIcon site={item.site} />
              {names[item.site]}
              <span>
                {reasons[item.reason]}
                {item.term && ' · “' + item.term + '”'}
              </span>
              {item.url && (
                <a target="_blank" rel="noreferrer" href={item.url}>
                  Original <ArrowUpRight size={14} />
                </a>
              )}
            </div>
            <p>{item.text || 'Media without a caption'}</p>
            {item.text && (
              <button
                className="try"
                type="button"
                onClick={() => {
                  dialog.current?.close();
                  onTest(item.text);
                }}
              >
                Test with my filters
              </button>
            )}
          </article>
        ))}
        {items.length > 5 && (
          <div className="row">
            <button
              type="button"
              className="secondary"
              disabled={!page}
              onClick={() => {
                setPage(page - 1);
                dialog.current?.scrollTo(0, 0);
              }}
            >
              Previous
            </button>
            {page + 1} of {Math.ceil(items.length / 5)}
            <button
              type="button"
              className="secondary"
              disabled={(page + 1) * 5 >= items.length}
              onClick={() => {
                setPage(page + 1);
                dialog.current?.scrollTo(0, 0);
              }}
            >
              Next five
            </button>
          </div>
        )}
      </dialog>
    </>
  );
}
