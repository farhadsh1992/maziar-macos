// The compiled PDF's own outline (its bookmarks, from \section… via hyperref), shown beside the PDF in the PDF
// window. Clicking a heading scrolls the PDF there; while reading, the section you are in is highlighted (and
// its parents marked), and the list keeps it in view. Headings with sub-headings start folded; the ones the reader
// opens are remembered per project (latex/outlineFolds.ts), so a compile never changes the folds.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { PdfOutlineItem } from './PdfViewer';
import { pdfOutlineNumbers } from '../latex/outlineNumbers';
import { loadOpened, outlineKeys, saveOpened } from '../latex/outlineFolds';
import type { ProjectTags } from '../api/client';
import { TagChips, TagMenu, pdfTagIds, tagsByTitle } from './Tags';

type Props = {
  projectId: string;
  items: PdfOutlineItem[];
  /** The reading position reported by PdfViewer (`onViewPosition`). */
  position: { page: number; top: number } | null;
  onPick: (item: PdfOutlineItem) => void;
  onClose: () => void;
  /** Section tags (Settings → Tags), matched to the bookmarks by title; right-click a heading to change them. */
  tags?: ProjectTags;
  canTag?: boolean;
  onTags?: (title: string, ids: string[]) => void;
  onManageTags?: () => void;
};

// The panel's width: drag its right edge (double-click resets). Remembered on this computer (synced pref).
const WIDTH_KEY = 'numenor-pdf-outline-width';
const DEFAULT_WIDTH = 264;
const clampWidth = (value: number) => Math.round(Math.min(Math.max(value, 180), Math.min(640, window.innerWidth - 240)));
function storedWidth() {
  try {
    const value = Number(localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(value) && value > 0 ? clampWidth(value) : DEFAULT_WIDTH;
  } catch { return DEFAULT_WIDTH; }
}

/** The full title of a cut-off heading, floating over the list in a glass bubble while the pointer rests on it. */
type Bubble = { text: string; left: number; top: number; height: number; key: number };

/** Whether heading `a` starts at or before the reading position `p`. Headings without a height count as the top. */
function startsBefore(item: PdfOutlineItem, p: { page: number; top: number }) {
  if (!item.page) return false;
  if (item.page !== p.page) return item.page < p.page;
  return (item.top ?? 0) <= p.top + 1;
}

export default function PdfOutlinePanel({ projectId, items, position, onPick, onClose, tags, canTag, onTags, onManageTags }: Props) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState<Set<string>>(() => loadOpened(projectId));
  const listRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(storedWidth);
  const [resizing, setResizing] = useState(false);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const bubbleTimer = useRef<number | undefined>(undefined);

  const saveWidth = useCallback((value: number) => {
    const next = clampWidth(value);
    setWidth(next);
    try { localStorage.setItem(WIDTH_KEY, String(next)); } catch { /* ignore */ }
  }, []);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    setResizing(true);
    setBubble(null);
    const move = (moveEvent: PointerEvent) => setWidth(clampWidth(startWidth + moveEvent.clientX - startX));
    const end = (endEvent: PointerEvent) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      setResizing(false);
      saveWidth(startWidth + endEvent.clientX - startX);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  const hideBubble = useCallback(() => {
    window.clearTimeout(bubbleTimer.current);
    setBubble(null);
  }, []);
  // Rest the pointer on a heading whose title is cut off: after a moment its full title flows out of it.
  const showBubbleSoon = (target: HTMLElement, text: string) => {
    window.clearTimeout(bubbleTimer.current);
    if (resizing) return;
    const title = target.querySelector<HTMLElement>('.nm-pdf-outline-title');
    if (!title || title.scrollWidth <= title.clientWidth + 1) { setBubble(null); return; }
    bubbleTimer.current = window.setTimeout(() => {
      const rect = title.getBoundingClientRect();
      setBubble({ text, left: rect.left - 9, top: rect.top - 5, height: rect.height + 10, key: Date.now() });
    }, 450);
  };
  useEffect(() => () => window.clearTimeout(bubbleTimer.current), []);

  // Index of each item's parent (the closest earlier item one level up), and which items have children.
  const { parents, hasChildren } = useMemo(() => {
    const parentsOut: number[] = [];
    const children = new Set<number>();
    const stack: number[] = [];
    items.forEach((item, idx) => {
      while (stack.length && items[stack[stack.length - 1]].level >= item.level) stack.pop();
      const parent = stack.length ? stack[stack.length - 1] : -1;
      parentsOut.push(parent);
      if (parent >= 0) children.add(parent);
      stack.push(idx);
    });
    return { parents: parentsOut, hasChildren: children };
  }, [items]);

  const keys = useMemo(() => outlineKeys(items, parents), [items, parents]);
  const { numbers, top } = useMemo(() => pdfOutlineNumbers(items), [items]);
  const byTitle = useMemo(() => tagsByTitle(tags ?? { library: [], sectionTags: {}, fileTags: {} }), [tags]);
  const [tagMenu, setTagMenu] = useState<{ x: number; y: number; title: string } | null>(null);

  // The current section: the last heading that starts at or before the reading line.
  const current = useMemo(() => {
    if (!position) return -1;
    let found = -1;
    items.forEach((item, idx) => { if (startsBefore(item, position)) found = idx; });
    return found;
  }, [items, position]);

  const ancestors = useMemo(() => {
    const set = new Set<number>();
    for (let p = current >= 0 ? parents[current] : -1; p >= 0; p = parents[p]) set.add(p);
    return set;
  }, [current, parents]);

  // A heading is hidden when one of its parents is folded.
  const hidden = (idx: number) => {
    for (let p = parents[idx]; p >= 0; p = parents[p]) if (!opened.has(keys[p])) return true;
    return false;
  };
  // Shown as current: the current heading, or — if it is folded away — its nearest visible parent.
  let shownCurrent = current;
  while (shownCurrent >= 0 && hidden(shownCurrent)) shownCurrent = parents[shownCurrent];

  useEffect(() => {
    if (shownCurrent < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-outline-index="${shownCurrent}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [shownCurrent]);

  useEffect(() => { setOpened(loadOpened(projectId)); }, [projectId]);

  const toggle = (idx: number) => {
    const next = new Set(opened);
    if (!next.delete(keys[idx])) next.add(keys[idx]);
    setOpened(next);
    saveOpened(projectId, next);
  };

  return (
    <aside className={`nm-pdf-outline${resizing ? ' resizing' : ''}`} aria-label={t('PDF outline')} style={{ width }}>
      <div className="nm-pdf-outline-head">
        <span>{t('Outline')}</span>
        <button type="button" className="nm-icon-btn borderless" onClick={onClose} title={t('Hide the outline')} aria-label={t('Hide the outline')}>×</button>
      </div>
      {items.length === 0 ? (
        <div className="muted nm-pdf-outline-empty">
          {t('This PDF has no outline. Load the hyperref package (\\usepackage{hyperref}) to get one from your sections.')}
        </div>
      ) : (
        <div className="nm-pdf-outline-list" ref={listRef} role="tree" onScroll={hideBubble} onMouseLeave={hideBubble}>
          {items.map((item, idx) => {
            if (hidden(idx)) return null;
            const isCurrent = idx === shownCurrent;
            const open = opened.has(keys[idx]);
            // A gold line between chapters (top-level headings).
            const divider = idx > 0 && item.level <= top;
            return (
              <div key={`${idx}-${item.title}`} role="treeitem" aria-selected={isCurrent} aria-expanded={hasChildren.has(idx) ? open : undefined}
                className={`nm-pdf-outline-item${isCurrent ? ' current' : ''}${ancestors.has(idx) ? ' ancestor' : ''}${divider ? ' nm-outline-chapter-start' : ''}`}
                data-outline-index={idx} style={{ paddingLeft: 6 + (item.level - 1) * 14 }}>
                {hasChildren.has(idx) ? (
                  <button type="button" className="nm-pdf-outline-fold" onClick={() => toggle(idx)}
                    aria-label={open ? t('Fold') : t('Unfold')}>{open ? '▾' : '▸'}</button>
                ) : <span className="nm-pdf-outline-fold" aria-hidden="true" />}
                <button type="button" className="nm-pdf-outline-link" disabled={!item.page}
                  onClick={() => { hideBubble(); onPick(item); }}
                  onMouseEnter={(event) => showBubbleSoon(event.currentTarget, `${numbers[idx] ? `${numbers[idx]}  ` : ''}${item.title}`)}
                  onMouseLeave={hideBubble}
                  onContextMenu={(event) => {
                    if (!tags || !onTags) return;
                    event.preventDefault();
                    hideBubble();
                    setTagMenu({ x: event.clientX, y: event.clientY, title: item.title });
                  }}>
                  {numbers[idx] && <span className="nm-outline-number">{numbers[idx]}</span>}
                  <span className="nm-pdf-outline-title">{item.title}</span>
                  {tags && tags.library.length > 0 && <TagChips ids={pdfTagIds(byTitle, item.title)} library={tags.library} />}
                  {item.page && <span className="nm-pdf-outline-page">{item.page}</span>}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="nm-pdf-outline-resize" role="separator" aria-orientation="vertical" aria-label={t('Outline width')}
        aria-valuenow={width} aria-valuemin={180} aria-valuemax={640} tabIndex={0}
        title={t('Drag to change the width — double-click for the default')}
        onPointerDown={startResize}
        onDoubleClick={() => saveWidth(DEFAULT_WIDTH)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            saveWidth(width + (event.key === 'ArrowRight' ? 16 : -16));
          }
        }} />
      {tagMenu && tags && onTags && (
        <TagMenu x={tagMenu.x} y={tagMenu.y} title={tagMenu.title} library={tags.library}
          selected={pdfTagIds(byTitle, tagMenu.title)} readOnly={!canTag}
          onChange={(ids) => onTags(tagMenu.title, ids)} onManage={onManageTags} onClose={() => setTagMenu(null)} />
      )}
      {bubble && createPortal(
        <div key={bubble.key} className="nm-pdf-outline-bubble" role="tooltip"
          style={{ left: bubble.left, top: bubble.top, minHeight: bubble.height }}>{bubble.text}</div>,
        document.body
      )}
    </aside>
  );
}
