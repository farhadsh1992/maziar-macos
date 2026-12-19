// Find in the PDF for the PDF window (Cmd/Ctrl + F there). Same bar and behaviour as the editor's docked PDF:
// type to search (highlights every match), Enter / Shift+Enter for next / previous, Esc closes.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { PdfViewerHandle } from './PdfViewer';
import { IconClose } from './icons';

export type PdfFindBarHandle = {
  /** Show the bar and focus it, starting with `query` (e.g. the text selected in the PDF) when given. */
  open: (query?: string) => void;
};

type Props = { viewerRef: RefObject<PdfViewerHandle | null>; pdfUrl: string };

const PdfFindBar = forwardRef<PdfFindBarHandle, Props>(function PdfFindBar({ viewerRef, pdfUrl }, ref) {
  const { t } = useTranslation();
  const [state, setState] = useState({ open: false, query: '', index: 0, total: 0, busy: false });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | undefined>(undefined);

  const run = useCallback(async (query: string, step: 0 | 1 | -1) => {
    setState((f) => ({ ...f, query, busy: true }));
    const res = await viewerRef.current?.find(query, step).catch(() => null);
    setState((f) => (f.query === query ? { ...f, index: res?.index || 0, total: res?.total || 0, busy: false } : f));
  }, [viewerRef]);

  const close = useCallback(() => {
    window.clearTimeout(timerRef.current);
    viewerRef.current?.clearFind();
    setState((f) => ({ ...f, open: false, index: 0, total: 0, busy: false }));
  }, [viewerRef]);

  useImperativeHandle(ref, () => ({
    open: (query) => {
      setState((f) => ({ ...f, open: true, query: query || f.query }));
      window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 0);
      if (query) run(query, 0).catch(() => {});
    }
  }), [run]);

  // A new PDF (after compiling): search it again so the highlights match the new pages.
  useEffect(() => {
    if (!state.open || !state.query.trim() || !pdfUrl) return;
    const timer = window.setTimeout(() => run(state.query, 0).catch(() => {}), 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfUrl]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  if (!state.open || !pdfUrl) return null;
  return (
    <div className="nm-pdf-find" role="search">
      <input
        ref={inputRef}
        className="input nm-pdf-find-input"
        placeholder={t('Search in the PDF')}
        aria-label={t('Search in the PDF')}
        value={state.query}
        onChange={(e) => {
          const q = e.target.value;
          setState((f) => ({ ...f, query: q }));
          window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => run(q, 0).catch(() => {}), 250);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); run(state.query, e.shiftKey ? -1 : 1).catch(() => {}); }
          if (e.key === 'Escape') { e.preventDefault(); close(); }
        }}
      />
      <span className="muted nm-pdf-find-count">
        {state.busy ? '…' : state.query.trim() ? (state.total ? `${state.index} / ${state.total}` : t('No matches')) : ''}
      </span>
      <button className="nm-icon-btn borderless" onClick={() => run(state.query, -1)} disabled={!state.total} title={t('Previous (Shift + Enter)')}>↑</button>
      <button className="nm-icon-btn borderless" onClick={() => run(state.query, 1)} disabled={!state.total} title={t('Next (Enter)')}>↓</button>
      <button className="nm-icon-btn borderless" onClick={close} title={t('Close (Esc)')}><IconClose size={14} /></button>
    </div>
  );
});

export default PdfFindBar;
