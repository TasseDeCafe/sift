import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { savedArticles, type ReadingResult } from '../lib/library';
import type { ReadingEdit, Article } from '../lib/reading';

export function useReadingList() {
  const [list, setList] = useState<Article[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let request = 0;
    const load = () => {
      const current = ++request;
      void savedArticles()
        .then((items) => {
          if (current === request) setList(items);
        })
        .catch(() => setFailed(true));
    };
    function changed(changes: Record<string, unknown>, area: string) {
      if (area === 'local' && changes.readingList) load();
    }
    browser.storage.onChanged.addListener(changed);
    load();
    return () => browser.storage.onChanged.removeListener(changed);
  }, []);
  return { list, failed };
}

export async function change(edit: ReadingEdit): Promise<ReadingResult> {
  const result = await browser.runtime.sendMessage({ type: 'reading', edit }).catch(() => null);
  return result ?? { error: 'Couldn’t update your reading list. Check sync and try again.' };
}
