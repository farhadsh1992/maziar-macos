// The PDF preview in a window of its own ("Open PDF in a separate window" in the editor), so the editor gets
// the whole width. The editor stays in charge: it sends every new PDF here, and forward sync (source → PDF)
// lands here; right-click › Show in editor or "← Source" here jumps the editor to the spot. Talks to the editor that
// opened it through window.opener / postMessage.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PdfDimmingControl, usePdfDimming } from './PdfDimming';
import PdfViewer, { type PdfOutlineItem, type PdfViewerHandle, type PdfZoomMode } from './PdfViewer';
import PdfOutlinePanel from './PdfOutlinePanel';
import PdfFindBar, { type PdfFindBarHandle } from './PdfFindBar';
import { IconChevronLeft, IconChevronRight, IconDownload, IconMinus, IconOutline, IconPlus, IconPopIn, IconSearch, IconSync } from './icons';
import { savePdf } from './savePdf';
import { loadShortcuts, matchesShortcut } from './shortcuts';
import { useCloseWithOpener } from './closeWithOpener';
import type { ProjectTags } from '../api/client';
import OOshee from './ooshee/OOshee';
import { remoteBridge, type EditorBridge } from './ooshee/bridge';
import { askAboutPdf } from './ooshee/pdfActions';
import { ooshee } from './ooshee/api';

export type PdfWindowMessage =
  | { type: 'nm-pdf:hello' }
  | { type: 'nm-pdf:pdf'; bytes: ArrayBuffer | null; title?: string }
  | { type: 'nm-pdf:reveal'; box: { page: number; h: number; v: number; width: number; height: number } }
  | { type: 'nm-pdf:status'; compiling: boolean; title?: string }
  | { type: 'nm-pdf:reverse'; page: number; x: number; y: number }
  | { type: 'nm-pdf:reverse-request' }
  | { type: 'nm-pdf:compile' }
  | { type: 'nm-pdf:save-compile' }
  | { type: 'nm-pdf:dock' }
  | { type: 'nm-pdf:closed' }
  | { type: 'nm-pdf:editor-closed' }
  // Tags on sections (Settings → Tags): the editor sends them; the PDF window asks it to change them.
  | { type: 'nm-pdf:tags'; tags: ProjectTags; canTag: boolean }
  | { type: 'nm-pdf:set-tags'; title: string; ids: string[] }
  | { type: 'nm-pdf:manage-tags' };

const OUTLINE_KEY = 'numenor-pdf-window-outline';

export default function PdfWindowPage() {
  const [tags, setTags] = useState<{ tags: ProjectTags; canTag: boolean } | null>(null);
  const { projectId = '' } = useParams();
  const { t } = useTranslation();
  const pdfDimming = usePdfDimming();
  const [pdfUrl, setPdfUrl] = useState('');
  const [title, setTitle] = useState('');
  const [compiling, setCompiling] = useState(false);
  const [page, setPage] = useState({ page: 0, total: 0 });
  const [zoom, setZoom] = useState<{ scale: number; mode: PdfZoomMode }>({ scale: 1, mode: 'fitWidth' });
  const [orphan, setOrphan] = useState(false);
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [position, setPosition] = useState<{ page: number; top: number } | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(() => {
    try { return localStorage.getItem(OUTLINE_KEY) === '1'; } catch { return false; }
  });
  const viewerRef = useRef<PdfViewerHandle | null>(null);
  // OO-shee here shares the editor's conversation; editor actions (insert, open a file, reload) go to the editor window.
  const oosheeBridge = useMemo<EditorBridge>(() => ({
    ...remoteBridge(projectId),
    showPdfPage: async (p: number) => { viewerRef.current?.scrollToPage(p); }
  }), [projectId]);
  // OO-shee is the owner's (its routes answer only on this computer): an invited person doesn't get its menu items.
  const [oosheeReady, setOosheeReady] = useState(false);
  useEffect(() => {
    ooshee.settings().then(({ settings }) => setOosheeReady(Boolean(settings?.general?.enabled))).catch(() => setOosheeReady(false));
  }, []);
  const findRef = useRef<PdfFindBarHandle | null>(null);
  const toggleOutline = useCallback(() => {
    setOutlineOpen((open) => {
      try { localStorage.setItem(OUTLINE_KEY, open ? '0' : '1'); } catch { /* ignore */ }
      return !open;
    });
  }, []);
  const openFind = useCallback(() => findRef.current?.open(viewerRef.current?.selectedText() || ''), []);

  // Cmd/Ctrl + F searches the PDF (this window has nothing else to search).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return;
      e.preventDefault();
      e.stopPropagation();
      openFind();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [openFind]);
  const urlRef = useRef('');
  const pendingReveal = useRef<PdfWindowMessage | null>(null);
  // The editor went away: close with it (the note below stays only if the browser refuses).
  const markOrphan = useCallback(() => setOrphan(true), []);
  useCloseWithOpener(markOrphan);

  const send = useCallback((msg: PdfWindowMessage) => {
    try {
      if (window.opener && !window.opener.closed) window.opener.postMessage(msg, window.location.origin);
      else setOrphan(true);
    } catch {
      setOrphan(true);
    }
  }, []);

  // Save and compile (Cmd/Ctrl + S, or the key set in Settings → Shortcuts) works here too: the editor does it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, loadShortcuts().save)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) send({ type: 'nm-pdf:save-compile' });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [send]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.opener) return;
      const msg = event.data as PdfWindowMessage;
      if (!msg || typeof msg !== 'object' || !String(msg.type).startsWith('nm-pdf:')) return;
      if (msg.type === 'nm-pdf:pdf') {
        if (msg.title) setTitle(msg.title);
        if (!msg.bytes) return;
        const next = URL.createObjectURL(new Blob([msg.bytes], { type: 'application/pdf' }));
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = next;
        setPdfUrl(next);
      } else if (msg.type === 'nm-pdf:status') {
        setCompiling(msg.compiling);
        if (msg.title) setTitle(msg.title);
      } else if (msg.type === 'nm-pdf:reveal') {
        if (viewerRef.current) viewerRef.current.revealBox(msg.box);
        else pendingReveal.current = msg;
        window.focus();
      } else if (msg.type === 'nm-pdf:reverse-request') {
        const point = viewerRef.current?.sourcePoint();
        if (point) send({ type: 'nm-pdf:reverse', ...point });
      } else if (msg.type === 'nm-pdf:editor-closed') {
        window.close();
      } else if (msg.type === 'nm-pdf:tags') {
        setTags({ tags: msg.tags, canTag: msg.canTag });
      }
    };
    window.addEventListener('message', onMessage);
    send({ type: 'nm-pdf:hello' });
    const onUnload = () => send({ type: 'nm-pdf:closed' });
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [send]);

  useEffect(() => {
    document.title = title ? `${t('PDF Preview')} — ${title}` : t('PDF Preview');
  }, [title, t]);

  useEffect(() => {
    if (pdfUrl && pendingReveal.current?.type === 'nm-pdf:reveal') {
      const { box } = pendingReveal.current;
      pendingReveal.current = null;
      window.setTimeout(() => viewerRef.current?.revealBox(box), 300);
    }
  }, [pdfUrl]);

  const scaleLabel = `${Math.round(zoom.scale * 100)}%`;

  return (
    <div className="nm-pdf-window">
      <div className="pdf-toolbar nm-pdf-toolbar">
        <div className="nm-pager">
          <button className="nm-icon-btn borderless" disabled={!pdfUrl || page.page <= 1} onClick={() => viewerRef.current?.scrollToPage(page.page - 1)} aria-label={t('Previous page')}><IconChevronLeft size={16} /></button>
          <span className="nm-page-pill">{page.total ? `${page.page} / ${page.total}` : '– / –'}</span>
          <button className="nm-icon-btn borderless" disabled={!pdfUrl || page.page >= page.total} onClick={() => viewerRef.current?.scrollToPage(page.page + 1)} aria-label={t('Next page')}><IconChevronRight size={16} /></button>
        </div>
        <div className="nm-seg">
          <button className="nm-icon-btn borderless" onClick={() => viewerRef.current?.zoomOut()} disabled={!pdfUrl} aria-label={t('Zoom out')}><IconMinus size={15} /></button>
          <button className="nm-icon-btn borderless" onClick={() => viewerRef.current?.fitWidth()} disabled={!pdfUrl} title={t('适合宽度')}>{zoom.mode === 'fitWidth' ? t('适合宽度') : scaleLabel}</button>
          <button className="nm-icon-btn borderless" onClick={() => viewerRef.current?.zoomIn()} disabled={!pdfUrl} aria-label={t('Zoom in')}><IconPlus size={15} /></button>
        </div>
        <button className="nm-icon-btn" disabled={!pdfUrl || orphan} onClick={() => {
          const point = viewerRef.current?.sourcePoint();
          if (point) send({ type: 'nm-pdf:reverse', ...point });
        }} title={t('Show the text selected in the PDF (or where you last clicked) in the LaTeX — or right-click the PDF › Show in editor')}>
          <IconSync size={15} /> {t('Source')}
        </button>
        <PdfDimmingControl {...pdfDimming} disabled={!pdfUrl} />
        <button className={`nm-icon-btn${outlineOpen ? ' active' : ''}`} onClick={toggleOutline} aria-pressed={outlineOpen}
          title={t('Show or hide the PDF outline')}>
          <IconOutline size={15} /> {t('Outline')}
        </button>
        <button className="nm-icon-btn" disabled={!pdfUrl} onClick={openFind} title={t('Search in the PDF (Cmd/Ctrl + F)')} aria-label={t('Search in the PDF')}>
          <IconSearch size={15} />
        </button>
        <div className="nm-spacer" />
        {compiling && <span className="muted nm-pdf-window-status">{t('编译中...')}</span>}
        <button className="nm-icon-btn" disabled={!pdfUrl} onClick={() => { void savePdf(pdfUrl, title || projectId); }}
          title={t('下载 PDF')} aria-label={t('下载 PDF')}><IconDownload size={16} /></button>
        <button className="btn nm-primary" disabled={orphan || compiling} onClick={() => send({ type: 'nm-pdf:compile' })}>{t('编译 PDF')}</button>
        <button className="nm-icon-btn" disabled={orphan} onClick={() => { send({ type: 'nm-pdf:dock' }); window.close(); }} title={t('Put the PDF back into the editor window')}>
          <IconPopIn size={15} /> {t('Back to editor')}
        </button>
      </div>
      {orphan && (
        <div className="share-note nm-pdf-window-orphan">
          {t('The editor this preview belongs to was closed.')} <button className="btn ghost" onClick={() => window.close()}>{t('Close')}</button>
        </div>
      )}
      <div className={`nm-pdf-window-body${outlineOpen ? ' with-outline' : ''}`}>
        {outlineOpen && (
          <PdfOutlinePanel projectId={projectId} items={outline} position={position} onClose={toggleOutline}
            tags={tags?.tags} canTag={tags?.canTag}
            onTags={(title, ids) => send({ type: 'nm-pdf:set-tags', title, ids })}
            onManageTags={() => send({ type: 'nm-pdf:manage-tags' })}
            onPick={(item) => { if (item.page) viewerRef.current?.scrollToPoint(item.page, item.top, true); }} />
        )}
        <div className="nm-pdf-window-main">
        <PdfFindBar ref={findRef} viewerRef={viewerRef} pdfUrl={pdfUrl} />
        {pdfUrl ? (
          <PdfViewer
            ref={viewerRef}
            pdfUrl={pdfUrl}
            spread={false}
            dimming={pdfDimming.value}
            annotations={[]}
            annotateMode={false}
            onOutline={setOutline}
            onViewPosition={setPosition}
            onZoomChange={setZoom}
            onPageChange={(p, total) => setPage({ page: p, total })}
            rememberKey={`maziar.numenor.${projectId}.pdfPos`}
            onReverseSync={(p, x, y) => send({ type: 'nm-pdf:reverse', page: p, x, y })}
            onOOshee={oosheeReady ? (action, text, point) => { void askAboutPdf(projectId, action, text, point); } : undefined}
          />
        ) : (
          <div className="muted pdf-empty-message">{compiling ? t('编译中...') : t('尚未生成 PDF')}</div>
        )}
        </div>
      </div>
      {projectId && oosheeReady && <OOshee projectId={projectId} bridge={oosheeBridge} place="pdf" enabled={!orphan} />}
    </div>
  );
}
