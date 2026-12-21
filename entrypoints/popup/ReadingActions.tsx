import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { BookOpen, BookmarkPlus, Check, PencilLine, Undo2 } from 'lucide-react';
import { article, articleKey, type Article, type ReadingEdit } from '../../lib/reading';
import { change, useReadingList } from '../../ui/reading';

export function ReadingActions() {
  const { list, failed } = useReadingList();
  const [page, setPage] = useState<Article>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (tab?.url) setPage(article({ url: tab.url, title: tab.title }));
      })
      .catch(() => {});
  }, []);
  const key = page && articleKey(page.url);
  const saved = key && list?.find((a) => articleKey(a.url) === key);
  async function act(edit: ReadingEdit) {
    setBusy(true);
    const result = await change(edit);
    setError('error' in result ? result.error : '');
    setBusy(false);
  }
  function open(edit = false) {
    const hash = edit && saved ? '#edit=' + encodeURIComponent(saved.url) : '';
    void browser.tabs.create({ url: browser.runtime.getURL('/reading.html') + hash });
  }
  return (
    <>
      <div className="reading-actions">
        {page &&
          list &&
          (saved ? (
            <>
              <button
                disabled={busy}
                onClick={() =>
                  void act({ action: saved.readAt ? 'unread' : 'read', url: saved.url })
                }
              >
                {saved.readAt ? <Undo2 size={16} /> : <Check size={16} />}
                {saved.readAt ? 'Mark unread' : 'Mark as read'}
              </button>
              <button
                title="Edit saved article and note"
                aria-label="Edit saved article and note"
                onClick={() => open(true)}
              >
                <PencilLine size={16} />
              </button>
            </>
          ) : (
            <button disabled={busy} onClick={() => void act({ action: 'add', items: [page] })}>
              <BookmarkPlus size={16} /> Save for later
            </button>
          ))}
        <button onClick={() => open()}>
          <BookOpen size={16} /> Reading list
        </button>
      </div>
      {(error || failed) && (
        <p role="alert" className="error">
          {error || 'Couldn’t load your reading list.'}
        </p>
      )}
    </>
  );
}
