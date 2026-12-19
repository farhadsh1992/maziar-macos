// Tabs for the files open in the editor, one row under the editor toolbar.
//
// The editor (EditorPage) owns which files are open (`tabs`) and does the work (open, close, save); this file draws
// the bar and handles its own UI: tab widths, the raised pill behind the current tab, the carved "+" groove with
// its travelling gold glint, stacked mode when there are too many tabs, the "only the current tab" mode, menus,
// drag-to-reorder, quick open (⌘T) and the tab shortcuts.
//
// Sizes follow the design spec in points, used here as CSS pixels. Colours and style presets are CSS tokens
// (`--nm-tab-*` in theme.css, `data-tab-style` on the bar) so other palettes can be swapped in.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

export type FileTab = { path: string; pinned?: boolean; preview?: boolean };

export type TabStyle = 'raised' | 'flat' | 'glass' | 'classic' | 'minimal';
export type TabBarSettings = {
  /** When the tabs don't fit: 'stack' = the others become overlapping icon chips; 'scroll' = scroll the row. */
  crowded: 'stack' | 'scroll';
  /** Show only the current tab, with counters for the tabs on each side. */
  hidden: boolean;
  compact: boolean;
  style: TabStyle;
};

const SETTINGS_KEY = 'numenor-tabs-v1';
const DEFAULT_SETTINGS: TabBarSettings = { crowded: 'stack', hidden: false, compact: false, style: 'raised' };

/** Style presets: corner radius, icon–title gap, font design, shadow depth, surface opacity. */
const STYLE_TOKENS: Record<TabStyle, { radius: number; gap: number; font: 'default' | 'rounded'; shadow: number; opacity: number }> = {
  raised: { radius: 14, gap: 6, font: 'default', shadow: 4, opacity: 1 },
  flat: { radius: 14, gap: 6, font: 'default', shadow: 0, opacity: 1 },
  glass: { radius: 16, gap: 7, font: 'rounded', shadow: 4, opacity: 0.72 },
  classic: { radius: 8, gap: 5, font: 'default', shadow: 4, opacity: 1 },
  minimal: { radius: 6, gap: 4, font: 'default', shadow: 0, opacity: 1 }
};
const FONT_FAMILY = {
  default: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Helvetica Neue", Arial, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
};

const TITLE_MIN = 120;      // a title is never narrower than this…
const TAB_CHROME = 80;      // …and each tab adds close button + icon + gaps + padding
const BAR_PAD = 20;         // 10 left + 10 right
const BAR_EXTRA = 34;       // spacing between items
const NEW_TAB_SPACE = 74;   // the + groove and its padding
const STACK_AT = 200;       // stacked mode when count × 200 > bar width
const CHIP = 28;
const HOVER_BUBBLE_MS = 2000;

export function loadTabBarSettings(): TabBarSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        crowded: raw.crowded === 'scroll' ? 'scroll' : 'stack',
        hidden: Boolean(raw.hidden),
        compact: Boolean(raw.compact),
        style: (['raised', 'flat', 'glass', 'classic', 'minimal'] as TabStyle[]).includes(raw.style) ? raw.style : 'raised'
      };
    }
  } catch { /* ignore */ }
  return DEFAULT_SETTINGS;
}

const fileName = (path: string) => path.split('/').pop() || path;
const extOf = (path: string) => (/\.([a-z0-9]+)$/i.exec(path)?.[1] || '').toLowerCase();

let measureCanvas: HTMLCanvasElement | null = null;
function measureTitle(text: string, font: string) {
  measureCanvas ||= document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return text.length * 7;
  ctx.font = font;
  return Math.ceil(ctx.measureText(text).width) + 2;
}

/** Title widths: each tab as wide as its title (at least TITLE_MIN); when the row runs out of room the longest
 *  titles shrink first, down to TITLE_MIN, so short titles stay whole. */
export function titleWidths(measured: number[], barWidth: number) {
  const wants = measured.map((w) => Math.max(TITLE_MIN, w));
  const room = barWidth - BAR_PAD - BAR_EXTRA - NEW_TAB_SPACE - measured.length * TAB_CHROME;
  const sum = (cap: number) => wants.reduce((total, w) => total + Math.min(w, cap), 0);
  if (sum(Infinity) <= room) return wants;
  // Largest cap c with sum(min(want, c)) <= room (binary search on whole pixels).
  let lo = 0;
  let hi = Math.max(...wants, 0);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (sum(mid) <= room) lo = mid; else hi = mid - 1;
  }
  return wants.map((w) => Math.min(w, Math.max(TITLE_MIN, lo)));
}

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return;
    const onChange = () => setReduce(query.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);
  return reduce;
}

function FileIcon({ path, pinned }: { path: string; pinned?: boolean }) {
  if (pinned) {
    return (
      <svg className="nm-tab-icon pinned" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" d="M15.2 2.6a1 1 0 0 1 1.4 0l4.8 4.8a1 1 0 0 1 0 1.4l-1 1a1 1 0 0 1-1.1.2l-3.2 3.2.6 3.4a1 1 0 0 1-.3.9l-.9.9a1 1 0 0 1-1.4 0L10.6 15l-5.3 5.3a.9.9 0 1 1-1.3-1.3L9.3 13.7 5.9 10.3a1 1 0 0 1 0-1.4l.9-.9a1 1 0 0 1 .9-.3l3.4.6 3.2-3.2a1 1 0 0 1 .2-1.1z" />
      </svg>
    );
  }
  const ext = extOf(path);
  const kind = ext === 'tex' || ext === 'ltx' ? 'tex' : ext === 'bib' ? 'bib' : ext === 'sty' || ext === 'cls' ? 'sty'
    : ext === 'md' || ext === 'txt' ? 'txt' : 'doc';
  return (
    <svg className={`nm-tab-icon kind-${kind}`} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      {kind === 'doc' ? <path d="M9 13h6M9 17h6" /> : <text x="12" y="18.2" textAnchor="middle" fontSize="7.4" fontWeight="700" fill="currentColor" stroke="none"
        fontFamily="-apple-system, BlinkMacSystemFont, sans-serif">{kind === 'tex' ? 'T' : kind === 'bib' ? 'B' : kind === 'sty' ? 'S' : 'M'}</text>}
    </svg>
  );
}

type Menu =
  | { kind: 'tab'; path: string; x: number; y: number }
  | { kind: 'bar'; x: number; y: number };

type Props = {
  tabs: FileTab[];
  activePath: string;
  /** The current file has unsaved changes. */
  dirty: boolean;
  /** Text files of the project, for quick open (⌘T / +). */
  files: string[];
  canReveal: boolean;
  canDuplicate: boolean;
  onSelect: (path: string) => void;
  /** Open a file from quick open as a kept (not preview) tab. */
  onOpen: (path: string) => void;
  /** Ask before closing (e.g. unsaved changes). Resolves false to keep the tab. */
  canClose: (path: string) => Promise<boolean>;
  onClose: (paths: string[]) => void;
  onKeep: (path: string) => void;
  onTogglePin: (path: string) => void;
  onDuplicate: (path: string) => void;
  onReveal: (path: string) => void;
  onCopyPath: (path: string) => void;
  /** Move `path` before `before` (null = to the end). */
  onReorder: (path: string, before: string | null) => void;
};

export default function FileTabBar(props: Props) {
  const { tabs, activePath, dirty, files } = props;
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const [settings, setSettings] = useState<TabBarSettings>(loadTabBarSettings);
  const tokens = STYLE_TOKENS[settings.style];
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [barWidth, setBarWidth] = useState(0);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [closing, setClosing] = useState<Set<string>>(() => new Set());
  const [dragOver, setDragOver] = useState<string | null>(null);
  const dragPathRef = useRef<string | null>(null);
  const [bubble, setBubble] = useState<{ path: string; x: number; y: number } | null>(null);
  const bubbleTimer = useRef<number | undefined>(undefined);
  const [quickOpen, setQuickOpen] = useState(false);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const saveSettings = (next: Partial<TabBarSettings>) => {
    setSettings((current) => {
      const merged = { ...current, ...next };
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged)); } catch { /* ignore */ }
      return merged;
    });
  };

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setBarWidth(el.clientWidth);
    const observer = new ResizeObserver(() => setBarWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const activeIndex = tabs.findIndex((tab) => tab.path === activePath);
  const stacked = !settings.hidden && settings.crowded === 'stack' && tabs.length > 1 && barWidth > 0 && tabs.length * STACK_AT > barWidth;

  const widths = useMemo(() => {
    const family = FONT_FAMILY[tokens.font];
    const measured = tabs.map((tab) => measureTitle(fileName(tab.path), `${tab.preview ? 'italic ' : ''}12.5px ${family}`));
    if (stacked || settings.hidden) return measured.map((w) => Math.max(TITLE_MIN, w));
    return titleWidths(measured, barWidth || 1200);
  }, [tabs, tokens.font, stacked, settings.hidden, barWidth]);

  // Stacked mode: distance between neighbouring chip starts.
  const chipStep = tabs.length > 1 ? Math.max(7, Math.min(32, (barWidth - 196 - 8) / (tabs.length - 1))) : CHIP;

  // The raised pill follows the current tab (an element of its own, so it can slide).
  useLayoutEffect(() => {
    const row = rowRef.current;
    const el = row?.querySelector<HTMLElement>('.nm-tab.current');
    if (!row || !el) { setPill(null); return; }
    setPill({ left: el.offsetLeft, width: el.offsetWidth });
  }, [activePath, tabs, widths, stacked, settings.hidden, settings.style, settings.compact, barWidth, dirty]);

  // Centre the current tab when it changes.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const el = scroller?.querySelector<HTMLElement>('.nm-tab.current');
    if (!scroller || !el) return;
    const left = el.offsetLeft + el.offsetWidth / 2 - scroller.clientWidth / 2;
    scroller.scrollTo({ left: Math.max(0, left), behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [activePath, reduceMotion, tabs.length]);

  const requestClose = useCallback(async (paths: string[]) => {
    const { canClose, onClose } = propsRef.current;
    const ok: string[] = [];
    for (const path of paths) {
      if (await canClose(path)) ok.push(path);
    }
    if (!ok.length) return;
    if (reduceMotion) { onClose(ok); return; }
    setClosing((prev) => new Set([...prev, ...ok]));
    window.setTimeout(() => {
      setClosing((prev) => { const next = new Set(prev); ok.forEach((p) => next.delete(p)); return next; });
      propsRef.current.onClose(ok);
    }, 150);
  }, [reduceMotion]);

  const step = useCallback((delta: number) => {
    const list = propsRef.current.tabs;
    if (list.length < 2) return;
    const i = list.findIndex((tab) => tab.path === propsRef.current.activePath);
    const next = list[((i < 0 ? 0 : i) + delta + list.length) % list.length];
    if (next) propsRef.current.onSelect(next.path);
  }, []);

  // Keyboard: ⌘T quick open, ⌘W close, ⌘⇧] / ⌘⇧[ and ⌥⌘→ / ⌥⌘← next / previous, ⌘1–⌘9 tab N (⌘9 = last).
  useEffect(() => {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod) return;
      const list = propsRef.current.tabs;
      const handled = () => { e.preventDefault(); e.stopPropagation(); };
      if (!e.shiftKey && !e.altKey && e.code === 'KeyT') { handled(); setQuickOpen(true); return; }
      if (!e.shiftKey && !e.altKey && e.code === 'KeyW') {
        const current = propsRef.current.activePath;
        if (!current || !list.some((tab) => tab.path === current)) return; // nothing to close: leave ⌘W to the window
        handled();
        requestClose([current]).catch(() => {});
        return;
      }
      if (e.shiftKey && !e.altKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
        handled(); step(e.code === 'BracketRight' ? 1 : -1); return;
      }
      if (e.altKey && !e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        handled(); step(e.key === 'ArrowRight' ? 1 : -1); return;
      }
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (digit && !e.shiftKey && !e.altKey && list.length) {
        handled();
        const n = Number(digit[1]);
        const target = n === 9 ? list[list.length - 1] : list[n - 1];
        if (target) propsRef.current.onSelect(target.path);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [requestClose, step]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  useEffect(() => () => window.clearTimeout(bubbleTimer.current), []);

  const openMenu = (event: ReactMouseEvent, next: Menu) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ ...next, x: Math.min(next.x, window.innerWidth - 240), y: Math.min(next.y, window.innerHeight - 320) } as Menu);
  };

  // Drag to reorder: dropping a tab on another puts it before that one; on the empty bar, at the end.
  const onDragStart = (event: DragEvent, path: string) => {
    dragPathRef.current = path;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-numenor-tab', path);
  };
  const onDropOn = (event: DragEvent, before: string | null) => {
    const from = dragPathRef.current || event.dataTransfer.getData('application/x-numenor-tab');
    setDragOver(null);
    dragPathRef.current = null;
    if (!from) return;
    event.preventDefault();
    event.stopPropagation();
    if (from !== before) propsRef.current.onReorder(from, before);
  };
  const acceptsDrag = (event: DragEvent) => Boolean(dragPathRef.current) || event.dataTransfer.types.includes('application/x-numenor-tab');

  const leftCount = activeIndex > 0 ? activeIndex : 0;
  const rightCount = activeIndex >= 0 ? tabs.length - activeIndex - 1 : 0;

  const renderTab = (tab: FileTab, index: number) => {
    const isCurrent = tab.path === activePath;
    const name = fileName(tab.path);
    const showDot = isCurrent && dirty;
    const chip = stacked && !isCurrent;
    const cls = [
      'nm-tab', isCurrent ? 'current' : '', tab.preview ? 'preview' : '', tab.pinned ? 'pinned' : '', chip ? 'chip' : '',
      closing.has(tab.path) ? 'closing' : '', dragOver === tab.path ? 'drag-over' : '', showDot ? 'dirty' : ''
    ].filter(Boolean).join(' ');
    // In stacked mode chips overlap like cards: each starts chipStep after the previous one; the stack rises
    // towards the current tab.
    // (The row's own 4 px gap sits between every item, so the margin takes it back off.)
    const nextIsChip = index + 1 < tabs.length && index + 1 !== activeIndex;
    const style: CSSProperties = chip
      ? { marginRight: nextIsChip ? chipStep - CHIP - 4 : 0, zIndex: index < activeIndex ? index + 1 : tabs.length - index }
      : { zIndex: tabs.length + 2 };
    return (
      <div key={tab.path} className={cls} style={style} data-tab-path={tab.path}
        draggable
        onDragStart={(event) => onDragStart(event, tab.path)}
        onDragEnd={() => { setDragOver(null); dragPathRef.current = null; }}
        onDragOver={(event) => { if (!acceptsDrag(event)) return; event.preventDefault(); setDragOver(tab.path); }}
        onDragLeave={() => setDragOver((cur) => (cur === tab.path ? null : cur))}
        onDrop={(event) => onDropOn(event, tab.path)}
        onContextMenu={(event) => openMenu(event, { kind: 'tab', path: tab.path, x: event.clientX, y: event.clientY })}
        onMouseEnter={(event) => {
          if (!chip) return;
          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
          window.clearTimeout(bubbleTimer.current);
          bubbleTimer.current = window.setTimeout(() => setBubble({ path: tab.path, x: rect.left + rect.width / 2, y: rect.bottom }), HOVER_BUBBLE_MS);
        }}
        onMouseLeave={() => { window.clearTimeout(bubbleTimer.current); setBubble((b) => (b?.path === tab.path ? null : b)); }}
      >
        {!chip && (
          <button type="button" className="nm-tab-close" aria-label={t('Close tab')} title={showDot ? t('Unsaved changes — close') : t('Close tab')}
            onClick={(event) => { event.stopPropagation(); requestClose([tab.path]).catch(() => {}); }}
            tabIndex={isCurrent ? 0 : -1}>
            <svg className="nm-tab-x" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
            {showDot && <span className="nm-tab-dot" aria-hidden="true" />}
          </button>
        )}
        <button type="button" role="tab" aria-selected={isCurrent} className="nm-tab-label"
          aria-label={`${name}, ${t('tab')}${showDot ? `, ${t('unsaved')}` : ''}`}
          title={tab.path}
          tabIndex={isCurrent ? 0 : -1}
          onClick={() => props.onSelect(tab.path)}
          onDoubleClick={() => { if (tab.preview) props.onKeep(tab.path); }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              step(event.key === 'ArrowRight' ? 1 : -1);
              window.setTimeout(() => rowRef.current?.querySelector<HTMLElement>('.nm-tab.current .nm-tab-label')?.focus(), 0);
            }
          }}>
          <FileIcon path={tab.path} pinned={tab.pinned} />
          {!chip && <span className="nm-tab-title" style={{ maxWidth: widths[index] }}>{name}</span>}
        </button>
      </div>
    );
  };

  const counter = (side: 'left' | 'right', count: number) => (
    <button type="button" className={`nm-tab-counter ${side}${count ? '' : ' empty'}`} disabled={!count}
      onClick={() => step(side === 'left' ? -1 : 1)}
      aria-label={side === 'left' ? t('{{count}} tabs to the left', { count }) : t('{{count}} tabs to the right', { count })}>
      {side === 'left' && <span className="nm-tab-chevron" aria-hidden="true">‹</span>}
      <span className="nm-tab-count">{count}</span>
      {side === 'right' && <span className="nm-tab-chevron" aria-hidden="true">›</span>}
    </button>
  );

  const newTabPill = (
    <button type="button" className="nm-tab-new" onClick={() => setQuickOpen(true)} title={t('New tab (⌘T)')} aria-label={t('New tab — open a file')}>
      <svg className="nm-tab-new-glint" width="62" height="26" viewBox="0 0 62 26" aria-hidden="true">
        <rect x="0.8" y="0.8" width="60.4" height="24.4" rx="12.2" pathLength={100} />
      </svg>
      <svg className="nm-tab-new-plus" width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
        <defs>
          <linearGradient id="nm-tab-plus-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--nm-tab-accent-light)' }} />
            <stop offset="0.5" style={{ stopColor: 'var(--nm-tab-accent)' }} />
            <stop offset="1" style={{ stopColor: 'var(--nm-tab-accent-dark)' }} />
          </linearGradient>
        </defs>
        <path d="M5.2 1.2h2.6v4h4v2.6h-4v4H5.2v-4h-4V5.2h4z" fill="url(#nm-tab-plus-fill)" />
      </svg>
    </button>
  );

  const barStyle = {
    '--nm-tab-radius': `${tokens.radius}px`,
    '--nm-tab-gap': `${tokens.gap}px`,
    '--nm-tab-font': FONT_FAMILY[tokens.font],
    '--nm-tab-surface-opacity': tokens.opacity,
    '--nm-tab-chip-step': `${chipStep}px`
  } as CSSProperties;

  const visibleTabs = settings.hidden ? tabs.filter((tab) => tab.path === activePath) : tabs;

  const menuTab = menu?.kind === 'tab' ? tabs.find((tab) => tab.path === menu.path) : undefined;
  const item = (label: string, action: () => void, opts?: { disabled?: boolean; checked?: boolean; title?: string }) => (
    <button type="button" className={`ctx-menu-item${opts?.checked !== undefined ? ' nm-tab-menu-check' : ''}`} role={opts?.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={opts?.checked} disabled={opts?.disabled} title={opts?.title}
      onClick={() => { setMenu(null); action(); }}>
      {opts?.checked !== undefined && <span className="nm-tab-menu-mark" aria-hidden="true">{opts.checked ? '✓' : ''}</span>}
      {label}
    </button>
  );

  return (
    <div className={`nm-tabbar${settings.compact ? ' compact' : ''}${reduceMotion ? ' reduce-motion' : ''}${settings.hidden ? ' hidden-mode' : ''}${stacked ? ' stacked' : ''}`}
      data-tab-style={settings.style} style={barStyle}
      onContextMenu={(event) => openMenu(event, { kind: 'bar', x: event.clientX, y: event.clientY })}>
      <div className="nm-tabbar-scroll" ref={scrollerRef}
        onDragOver={(event) => { if (acceptsDrag(event)) event.preventDefault(); }}
        onDrop={(event) => onDropOn(event, null)}>
        <div className="nm-tabbar-row" ref={rowRef} role="tablist" aria-label={t('Open files')}>
          {pill && <div className="nm-tab-pill" aria-hidden="true" style={{ transform: `translateX(${pill.left}px)`, width: pill.width }} />}
          {settings.hidden && counter('left', leftCount)}
          {visibleTabs.map((tab) => renderTab(tab, tabs.indexOf(tab)))}
          {settings.hidden && counter('right', rightCount)}
          {newTabPill}
        </div>
      </div>

      {bubble && createPortal(
        <div className="nm-tab-bubble" style={{ left: bubble.x, top: bubble.y + 6 }} role="tooltip">{bubble.path}</div>,
        document.body
      )}

      {menu && createPortal(
        <div className="ctx-menu-backdrop" onClick={() => setMenu(null)} onContextMenu={(event) => { event.preventDefault(); setMenu(null); }}>
          <div className="ctx-menu nm-tab-menu" role="menu" style={{ left: menu.x, top: menu.y }} onClick={(event) => event.stopPropagation()}>
            {menu.kind === 'tab' && menuTab ? (
              <>
                {item(t('Close'), () => { requestClose([menuTab.path]).catch(() => {}); })}
                {item(t('Close Others'), () => { requestClose(tabs.filter((x) => x.path !== menuTab.path && !x.pinned).map((x) => x.path)).catch(() => {}); },
                  { disabled: !tabs.some((x) => x.path !== menuTab.path && !x.pinned) })}
                {item(menuTab.pinned ? t('Unpin') : t('Pin'), () => props.onTogglePin(menuTab.path))}
                {menuTab.preview && item(t('Keep Open'), () => props.onKeep(menuTab.path))}
                <div className="ctx-menu-sep" />
                {item(t('Duplicate'), () => props.onDuplicate(menuTab.path), { disabled: !props.canDuplicate, title: t('Make a copy of this file next to it') })}
                {props.canReveal && item(t('Reveal in Finder'), () => props.onReveal(menuTab.path))}
                {item(t('Copy Path'), () => props.onCopyPath(menuTab.path))}
              </>
            ) : (
              <>
                {item(t('New Tab…'), () => setQuickOpen(true))}
                {item(t('Close Other Tabs'), () => { requestClose(tabs.filter((x) => x.path !== activePath && !x.pinned).map((x) => x.path)).catch(() => {}); },
                  { disabled: !tabs.some((x) => x.path !== activePath && !x.pinned) })}
                <div className="ctx-menu-sep" />
                <div className="ctx-menu-group">{t('When tabs don’t fit')}</div>
                {item(t('Stack them'), () => saveSettings({ crowded: 'stack' }), { checked: settings.crowded === 'stack' })}
                {item(t('Shrink and scroll'), () => saveSettings({ crowded: 'scroll' }), { checked: settings.crowded === 'scroll' })}
                <div className="ctx-menu-sep" />
                {item(t('Show Only the Current Tab'), () => saveSettings({ hidden: !settings.hidden }), { checked: settings.hidden })}
                {item(t('Compact Bar'), () => saveSettings({ compact: !settings.compact }), { checked: settings.compact })}
                <div className="ctx-menu-sep" />
                <div className="ctx-menu-group">{t('Tab style')}</div>
                {item(t('Raised'), () => saveSettings({ style: 'raised' }), { checked: settings.style === 'raised' })}
                {item(t('Flat'), () => saveSettings({ style: 'flat' }), { checked: settings.style === 'flat' })}
                {item(t('Liquid Glass'), () => saveSettings({ style: 'glass' }), { checked: settings.style === 'glass' })}
                {item(t('Classic'), () => saveSettings({ style: 'classic' }), { checked: settings.style === 'classic' })}
                {item(t('Minimal'), () => saveSettings({ style: 'minimal' }), { checked: settings.style === 'minimal' })}
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {quickOpen && (
        <QuickOpen files={files} openPaths={tabs.map((tab) => tab.path)} onClose={() => setQuickOpen(false)}
          onOpen={(path) => { setQuickOpen(false); props.onOpen(path); }} />
      )}
    </div>
  );
}

/** ⌘T / the + groove: pick a project file to open in a new tab. Type to filter, ↑/↓ and Enter to open. */
function QuickOpen({ files, openPaths, onOpen, onClose }: { files: string[]; openPaths: string[]; onOpen: (path: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const scored = files.map((path) => {
      const name = fileName(path).toLowerCase();
      const lower = path.toLowerCase();
      if (!q) return { path, score: openPaths.includes(path) ? 1 : 0 };
      if (name.startsWith(q)) return { path, score: 4 };
      if (name.includes(q)) return { path, score: 3 };
      if (lower.includes(q)) return { path, score: 2 };
      // Letters in order (e.g. "intr" → introduction.tex).
      let at = 0;
      for (const ch of lower) if (ch === q[at]) at += 1;
      return { path, score: at === q.length ? 1 : -1 };
    }).filter((x) => x.score >= 0);
    scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    return scored.slice(0, 60).map((x) => x.path);
  }, [files, openPaths, query]);

  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-qo-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  return createPortal(
    <div className="nm-quickopen-backdrop" onMouseDown={onClose}>
      <div className="nm-quickopen" role="dialog" aria-label={t('Open a file')} onMouseDown={(event) => event.stopPropagation()}>
        <input className="input nm-quickopen-input" autoFocus placeholder={t('Open a file in a new tab…')} value={query}
          aria-label={t('File name')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { event.preventDefault(); onClose(); }
            if (event.key === 'ArrowDown') { event.preventDefault(); setIndex((i) => Math.min(results.length - 1, i + 1)); }
            if (event.key === 'ArrowUp') { event.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
            if (event.key === 'Enter' && results[index]) { event.preventDefault(); onOpen(results[index]); }
          }} />
        <div className="nm-quickopen-list" ref={listRef} role="listbox">
          {results.length === 0 && <div className="muted nm-quickopen-empty">{t('No matching files')}</div>}
          {results.map((path, i) => (
            <button type="button" key={path} role="option" aria-selected={i === index} data-qo-index={i}
              className={`nm-quickopen-item${i === index ? ' active' : ''}`}
              onMouseEnter={() => setIndex(i)} onClick={() => onOpen(path)}>
              <FileIcon path={path} />
              <span className="nm-quickopen-name">{fileName(path)}</span>
              <span className="muted nm-quickopen-path">{path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''}</span>
              {openPaths.includes(path) && <span className="nm-quickopen-open">{t('open')}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}
