// The compiled PDF's own outline (its bookmarks, from \section… via hyperref), shown beside the PDF in the PDF
// window. Clicking a heading scrolls the PDF there; while reading, the section you are in is highlighted (and
// its parents marked), and the list keeps it in view. Headings with sub-headings fold open and closed.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PdfOutlineItem } from './PdfViewer';
import { pdfOutlineNumbers } from '../latex/outlineNumbers';

type Props = {
  items: PdfOutlineItem[];
  /** The reading position reported by PdfViewer (`onViewPosition`). */
  position: { page: number; top: number } | null;
  onPick: (item: PdfOutlineItem) => void;
  onClose: () => void;
};

/** Whether heading `a` starts at or before the reading position `p`. Headings without a height count as the top. */
function startsBefore(item: PdfOutlineItem, p: { page: number; top: number }) {
  if (!item.page) return false;
  if (item.page !== p.page) return item.page < p.page;
  return (item.top ?? 0) <= p.top + 1;
}

export default function PdfOutlinePanel({ items, position, onPick, onClose }: Props) {
  const { t } = useTranslation();
  const [folded, setFolded] = useState<Set<number>>(() => new Set());
  const listRef = useRef<HTMLDivElement | null>(null);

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

  const { numbers, top } = useMemo(() => pdfOutlineNumbers(items), [items]);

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
    for (let p = parents[idx]; p >= 0; p = parents[p]) if (folded.has(p)) return true;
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

  useEffect(() => { setFolded(new Set()); }, [items]);

  const toggle = (idx: number) => setFolded((prev) => {
    const next = new Set(prev);
    if (next.has(idx)) next.delete(idx); else next.add(idx);
    return next;
  });

  return (
    <aside className="nm-pdf-outline" aria-label={t('PDF outline')}>
      <div className="nm-pdf-outline-head">
        <span>{t('Outline')}</span>
        <button type="button" className="nm-icon-btn borderless" onClick={onClose} title={t('Hide the outline')} aria-label={t('Hide the outline')}>×</button>
      </div>
      {items.length === 0 ? (
        <div className="muted nm-pdf-outline-empty">
          {t('This PDF has no outline. Load the hyperref package (\\usepackage{hyperref}) to get one from your sections.')}
        </div>
      ) : (
        <div className="nm-pdf-outline-list" ref={listRef} role="tree">
          {items.map((item, idx) => {
            if (hidden(idx)) return null;
            const isCurrent = idx === shownCurrent;
            const open = !folded.has(idx);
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
                <button type="button" className="nm-pdf-outline-link" disabled={!item.page} onClick={() => onPick(item)} title={item.title}>
                  {numbers[idx] && <span className="nm-outline-number">{numbers[idx]}</span>}
                  <span className="nm-pdf-outline-title">{item.title}</span>
                  {item.page && <span className="nm-pdf-outline-page">{item.page}</span>}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
