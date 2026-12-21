import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectOutlineItem } from '../latex/projectOutline';
import { useCloseWithOpener } from './closeWithOpener';
import { outlineNumbers } from '../latex/outlineNumbers';

/** The whole project's Outline (latex/projectOutline.ts); `current` = the section the cursor is in. */
export type OutlineSnapshot = {
  file: string; items: ProjectOutlineItem[]; current?: { file: string; pos: number }; theme?: string; project?: string;
};

export function OutlineList({ snapshot, jump }: { snapshot: OutlineSnapshot; jump: (item: ProjectOutlineItem) => void }) {
  const { t } = useTranslation();
  const currentRef = useRef<HTMLButtonElement | null>(null);
  const currentKey = snapshot.current ? `${snapshot.current.file}:${snapshot.current.pos}` : '';
  // Keep the highlighted section in view as the cursor moves through the document.
  useEffect(() => { currentRef.current?.scrollIntoView({ block: 'nearest' }); }, [currentKey]);
  const { numbers, top } = useMemo(() => outlineNumbers(snapshot.items), [snapshot.items]);
  if (snapshot.items.length === 0) {
    return <div className="muted outline-empty">{t('未发现 Section 标题。')}</div>;
  }
  const files = new Set(snapshot.items.map((item) => item.file));
  return <div className="outline-list">
    {snapshot.items.map((item, index) => {
      const current = snapshot.current?.file === item.file && snapshot.current.pos === item.pos;
      // A small file name where the list moves into another file (only when the project has several).
      const fileStart = files.size > 1 && (index === 0 || snapshot.items[index - 1].file !== item.file);
      // A gold line between chapters (between sections when the document has no chapters).
      const divider = index > 0 && item.level <= top;
      return (
        <Fragment key={`${item.file}:${item.pos}`}>
          {divider && <div className="nm-outline-divider" aria-hidden="true" />}
          {fileStart && <div className={`outline-file ${item.file === snapshot.file ? 'active' : ''}`} title={item.file}>{item.file.split('/').pop()}</div>}
          <button type="button" ref={current ? currentRef : undefined} aria-current={current ? 'location' : undefined}
            className={`outline-item level-${item.level} ${item.file === snapshot.file ? '' : 'other-file'}`}
            title={item.file === snapshot.file ? undefined : t('Opens {{file}}', { file: item.file })}
            onClick={() => jump(item)}>
            {numbers[index] && <span className="nm-outline-number">{numbers[index]}</span>}
            <span className="outline-title">{item.title}</span>
            <span className="outline-line">L{item.line}</span>
          </button>
        </Fragment>
      );
    })}
  </div>;
}

export default function OutlineWindow() {
  const { t } = useTranslation();
  useCloseWithOpener();
  const [snapshot, setSnapshot] = useState<OutlineSnapshot>();
  useEffect(() => {
    document.title = t('Outline');
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.opener || event.data?.type !== 'nm-outline:update') return;
      setSnapshot(event.data.snapshot);
      const { theme } = event.data.snapshot;
      if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
      else delete document.documentElement.dataset.theme;
    };
    window.addEventListener('message', receive);
    window.opener?.postMessage({ type: 'nm-outline:ready' }, window.location.origin);
    return () => window.removeEventListener('message', receive);
  }, [t]);
  return <main className="nm-outline-window">
    <h1>{t('Outline')}</h1>
    {snapshot && <><p className="muted">{snapshot.project || ''}</p><OutlineList snapshot={snapshot} jump={(item) => {
      window.opener?.postMessage({ type: 'nm-outline:jump', file: item.file, position: item.pos }, window.location.origin);
    }} /></>}
  </main>;
}
