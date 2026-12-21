import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import {
  ArrowUpRight,
  BookOpen,
  Bookmark,
  Check,
  Clock3,
  Download,
  FileUp,
  PencilLine,
  Plus,
  Search,
  Settings2,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Landscape, Wordmark, useSnapshot } from '../../ui/common';
import { change, useReadingList } from '../../ui/reading';
import {
  domain,
  noteLimit,
  parseLinks,
  readingState,
  titleLimit,
  type Article,
  type ReadingEdit,
} from '../../lib/reading';
import './style.css';

const filters = ['All', 'Unread', 'Reading', 'Snoozed', 'Read'] as const;
const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="modal-title" onCancel={close}>
      <header>
        <h2 id="modal-title">{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={close}>
          <X size={19} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

function Import({ close, done }: { close: () => void; done: (message: string) => void }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setBusy(true);
    try {
      const { items, skipped } = parseLinks(file ? await file.text() : text);
      if (!items.length) throw Error();
      const result = await change({ action: 'add', items });
      if ('error' in result) return setError(result.error);
      const duplicates = items.length - result.added;
      done(
        [
          result.added + (result.added === 1 ? ' article added.' : ' articles added.'),
          duplicates ? duplicates + ' already saved.' : '',
          skipped ? skipped + ' invalid or unsupported lines skipped.' : '',
        ].join(' '),
      );
    } catch {
      setError(
        'Use one http or https article link per line, or choose a Sift JSON export. Feed pages can’t be saved.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Add articles" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {file ? (
          <div className="row chosen-file">
            <span>{file.name}</span>
            <button type="button" onClick={() => setFile(undefined)} aria-label="Remove file">
              <X size={15} />
            </button>
          </div>
        ) : (
          <>
            <label>
              Links
              <textarea
                autoFocus
                rows={7}
                placeholder="https://example.org/article"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <p>
              Paste one link per line. Add a note after the URL if you like. Duplicate links are
              skipped.
            </p>
          </>
        )}
        <label className="file">
          <FileUp size={16} /> {file ? 'Choose another file' : 'Import a JSON or text file'}
          <input
            type="file"
            accept=".json,.txt"
            disabled={busy}
            onChange={(e) => {
              const selected = e.target.files?.[0];
              if (!selected) return;
              e.target.value = '';
              setFile(selected);
              setError('');
            }}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy || (!file && !text.trim())}>
            Add to reading list
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function Edit({
  item,
  close,
  done,
}: {
  item: Article;
  close: () => void;
  done: (message: string) => void;
}) {
  const [title, setTitle] = useState(item.title);
  const [note, setNote] = useState(item.note);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setBusy(true);
    const result = await change(
      removing
        ? { action: 'remove', url: item.url }
        : { action: 'edit', url: item.url, title, note },
    );
    if ('error' in result) setError(result.error);
    else done(removing ? 'Article removed.' : 'Changes saved.');
    setBusy(false);
  }
  return (
    <Dialog title={removing ? 'Remove article?' : 'Edit article'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {removing ? (
          <p>This will delete “{item.title}” and its note from your list.</p>
        ) : (
          <>
            <label>
              Title
              <input
                required
                value={title}
                maxLength={titleLimit}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <p className="url">{item.url}</p>
            <label>
              Personal note
              <textarea
                autoFocus
                rows={4}
                maxLength={noteLimit}
                placeholder="Why did you save this?"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <p>Notes appear alongside suggestions when a feed is off or you reach the limit.</p>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          {!removing && (
            <button type="button" className="danger" onClick={() => setRemoving(true)}>
              <Trash2 size={15} />
              Remove
            </button>
          )}
          <button type="button" onClick={() => (removing ? setRemoving(false) : close())}>
            Cancel
          </button>
          <button
            className={'primary' + (removing ? ' delete' : '')}
            disabled={busy || (!removing && !title.trim())}
          >
            {removing ? 'Remove article' : 'Save changes'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function download(list: Article[]) {
  const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'sift-reading-list.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function ReadingList() {
  const { list, failed } = useReadingList();
  const { data } = useSnapshot();
  const [filter, setFilter] = useState<(typeof filters)[number]>('All');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState<'add' | Article>();
  const [message, setMessage] = useState(
    location.hash === '#save-failed'
      ? 'Couldn’t save that link. Check the URL and your sync connection.'
      : '',
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 30000);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, []);
  useEffect(() => {
    if (!list || !location.hash.startsWith('#edit=')) return;
    const url = new URLSearchParams(location.hash.slice(1)).get('edit');
    history.replaceState(null, '', location.pathname);
    setModal(list.find((a) => a.url === url));
  }, [list]);
  function done(notice: string) {
    if (modal === 'add') {
      setFilter('All');
      setQuery('');
    }
    setMessage(notice);
    setModal(undefined);
  }
  async function act(edit: ReadingEdit) {
    setMessage('');
    const result = await change(edit);
    if ('error' in result) setMessage(result.error);
  }

  const search = query.trim().toLowerCase();
  const matches = (list ?? []).filter(
    (a) => !search || [a.title, a.url, a.note].some((v) => v.toLowerCase().includes(search)),
  );
  const visible = matches
    .filter((a) => filter === 'All' || readingState(a, now) === filter)
    .sort((a, b) => b.savedAt - a.savedAt);
  return (
    <main>
      <header>
        <Wordmark />
        <button className="secondary" onClick={() => void browser.runtime.openOptionsPage()}>
          <Settings2 size={16} /> Feed settings
        </button>
      </header>
      <section className="summary">
        <Landscape />
        <div className="stats">
          <h1>Reading list</h1>
          <div className="tools">
            <button className="primary" onClick={() => setModal('add')}>
              <Plus size={17} /> Add articles
            </button>
            <button
              className="secondary"
              disabled={!list?.length}
              onClick={() => list && download(list)}
            >
              <Download size={16} /> Export
            </button>
          </div>
        </div>
      </section>
      <div className="bar">
        <nav aria-label="Filter articles">
          {filters.map((f) => (
            <button key={f} aria-pressed={f === filter} onClick={() => setFilter(f)}>
              {f}
              <span>
                {f === 'All'
                  ? matches.length
                  : matches.filter((a) => readingState(a, now) === f).length}
              </span>
            </button>
          ))}
        </nav>
        <label className="search">
          <Search size={16} />
          <input
            aria-label="Search articles"
            type="search"
            placeholder="Search articles"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      {data?.macVersion && (data.syncFailed || data.readingIssue || !data.readingVersion) && (
        <p className="error" role="alert">
          {data.syncFailed || data.readingIssue
            ? 'Reading list sync paused. Check Mac sync in Feed settings.'
            : 'Saved in this browser. Update the Mac helper to share articles.'}
        </p>
      )}
      {message && (
        <div className="row notice" role="status">
          {message}
          <button aria-label="Dismiss" onClick={() => setMessage('')}>
            <X size={15} />
          </button>
        </div>
      )}
      {failed ? (
        <p className="error" role="alert">
          Couldn’t load your reading list. Reload to try again.
        </p>
      ) : list && !visible.length ? (
        <section className="empty">
          <BookOpen size={34} strokeWidth={1.4} />
          <h2>
            {!list.length
              ? 'What would you like to read?'
              : search
                ? 'No matching articles'
                : 'Nothing here yet'}
          </h2>
          <p>
            {!list.length
              ? 'Save a page from the Sift popup, right-click a link, or add a few articles here. You’ll see suggestions when a feed is off or you reach your daily limit.'
              : 'Try a different search or filter.'}
          </p>
          {!list.length && (
            <button className="secondary" onClick={() => setModal('add')}>
              <FileUp size={16} /> Import links
            </button>
          )}
        </section>
      ) : (
        visible.map((item) => {
          const { url, title, note, readAt } = item;
          const state = readingState(item, now);
          const later = state === 'Snoozed';
          const open = () => void act({ action: 'open', url });
          return (
            <article key={url} aria-label={title}>
              <div className={'symbol ' + state}>
                {readAt ? (
                  <Check />
                ) : later ? (
                  <Clock3 />
                ) : item.openedAt ? (
                  <BookOpen />
                ) : (
                  <Bookmark />
                )}
              </div>
              <div className="copy">
                <div className="meta">
                  {domain(url)} · {dateFormat.format(item.savedAt)}
                  {state !== 'Unread' && <strong> · {later ? 'Until tomorrow' : state}</strong>}
                </div>
                <h2>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    onClick={open}
                    onAuxClick={(e) => {
                      if (e.button === 1) open();
                    }}
                  >
                    {title} <ArrowUpRight size={17} />
                  </a>
                </h2>
                {note && <p>{note}</p>}
              </div>
              <div className="actions">
                <button onClick={() => void act({ action: readAt ? 'unread' : 'read', url })}>
                  {readAt ? <Undo2 size={15} /> : <Check size={16} />}
                  {readAt ? 'Mark unread' : 'Mark as read'}
                </button>
                {!readAt && (
                  <button
                    className="icon"
                    aria-label={later ? 'Restore now' : 'Snooze until tomorrow'}
                    title={later ? 'Restore now' : 'Snooze until tomorrow'}
                    onClick={() => void act({ action: later ? 'restore' : 'snooze', url })}
                  >
                    {later ? <Undo2 size={16} /> : <Clock3 size={16} />}
                  </button>
                )}
                <button
                  className="icon"
                  title="Edit or remove"
                  aria-label="Edit or remove"
                  onClick={() => setModal(item)}
                >
                  <PencilLine size={16} />
                </button>
              </div>
            </article>
          );
        })
      )}
      {modal === 'add' ? (
        <Import close={() => setModal(undefined)} done={done} />
      ) : (
        modal && <Edit item={modal} close={() => setModal(undefined)} done={done} />
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<ReadingList />);
