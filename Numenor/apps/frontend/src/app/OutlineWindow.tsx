import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectOutlineItem } from '../latex/projectOutline';
import { useCloseWithOpener } from './closeWithOpener';
import { outlineNumbers } from '../latex/outlineNumbers';
import type { ProjectTags } from '../api/client';
import { TagChips, TagMenu, sectionTagIds } from './Tags';

/** The whole project's Outline (latex/projectOutline.ts); `current` = the section the cursor is in. */
export type OutlineSnapshot = {
  file: string; items: ProjectOutlineItem[]; current?: { file: string; pos: number }; theme?: string; project?: string;
  /** The project's tags (Settings → Tags) and whether this person may change them. */
  tags?: ProjectTags; canTag?: boolean;
};

export function OutlineList({ snapshot, jump, onTags, onManageTags }: {
  snapshot: OutlineSnapshot; jump: (item: ProjectOutlineItem) => void;
  /** Sets a section's tags (right-click a heading). */
  onTags?: (item: ProjectOutlineItem, ids: string[]) => Promise<void>;
  onManageTags?: () => void;
}) {
  const { t } = useTranslation();
  const currentRef = useRef<HTMLButtonElement | null>(null);
  const currentKey = snapshot.current ? `${snapshot.current.file}:${snapshot.current.pos}` : '';
  // Keep the highlighted section in view as the cursor moves through the document.
  useEffect(() => { currentRef.current?.scrollIntoView({ block: 'nearest' }); }, [currentKey]);
  const { numbers, top } = useMemo(() => outlineNumbers(snapshot.items), [snapshot.items]);
  // Clicking a tag shows only the sections that carry it (click it again, or ×, to show all).
  const [filter, setFilter] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; item: ProjectOutlineItem } | null>(null);
  const tags = snapshot.tags;
  const library = tags?.library ?? [];
  const filterTag = library.find((tag) => tag.id === filter);
  useEffect(() => { if (filter && !filterTag) setFilter(''); }, [filter, filterTag]);
  if (snapshot.items.length === 0) {
    return <div className="muted outline-empty">{t('未发现 Section 标题。')}</div>;
  }
  const files = new Set(snapshot.items.map((item) => item.file));
  const idsOf = (item: ProjectOutlineItem) => tags ? sectionTagIds(tags, item.file, item.title) : [];
  return <div className="outline-list">
    {filterTag && (
      <div className="nm-outline-filter" role="status">
        {t('Only sections tagged')} <TagChips ids={[filterTag.id]} library={library} />
        <button type="button" className="nm-icon-btn borderless" onClick={() => setFilter('')} aria-label={t('Show all sections')} title={t('Show all sections')}>×</button>
      </div>
    )}
    {snapshot.items.map((item, index) => {
      if (filterTag && !idsOf(item).includes(filterTag.id)) return null;
      const current = snapshot.current?.file === item.file && snapshot.current.pos === item.pos;
      // A small file name where the list moves into another file (only when the project has several).
      const fileStart = files.size > 1 && (index === 0 || snapshot.items[index - 1].file !== item.file);
      // A gold line between chapters (between sections when the document has no chapters).
      const divider = index > 0 && item.level <= top && !filterTag;
      return (
        <Fragment key={`${item.file}:${item.pos}`}>
          {divider && <div className="nm-outline-divider" aria-hidden="true" />}
          {fileStart && <div className={`outline-file ${item.file === snapshot.file ? 'active' : ''}`} title={item.file}>{item.file.split('/').pop()}</div>}
          <button type="button" ref={current ? currentRef : undefined} aria-current={current ? 'location' : undefined}
            className={`outline-item level-${item.level} ${item.file === snapshot.file ? '' : 'other-file'}`}
            title={item.file === snapshot.file ? undefined : t('Opens {{file}}', { file: item.file })}
            onClick={() => jump(item)}
            onContextMenu={(event) => {
              if (!tags || !onTags) return;
              event.preventDefault();
              setMenu({ x: event.clientX, y: event.clientY, item });
            }}>
            {numbers[index] && <span className="nm-outline-number">{numbers[index]}</span>}
            <span className="outline-title">{item.title}
              {library.length > 0 && <TagChips ids={idsOf(item)} library={library} active={filter}
                onPick={(id) => setFilter((current) => current === id ? '' : id)} />}
            </span>
            <span className="outline-line">L{item.line}</span>
          </button>
        </Fragment>
      );
    })}
    {menu && tags && onTags && (
      <TagMenu x={menu.x} y={menu.y} title={menu.item.title} library={library} selected={idsOf(menu.item)}
        readOnly={!snapshot.canTag} onChange={(ids) => onTags(menu.item, ids)} onManage={onManageTags}
        onClose={() => setMenu(null)} />
    )}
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
    }} onTags={async (item, ids) => {
      // The editor saves them and sends the new snapshot back.
      window.opener?.postMessage({ type: 'nm-outline:tags', file: item.file, title: item.title, ids }, window.location.origin);
    }} onManageTags={() => window.opener?.postMessage({ type: 'nm-outline:manage-tags' }, window.location.origin)} /></>}
  </main>;
}
