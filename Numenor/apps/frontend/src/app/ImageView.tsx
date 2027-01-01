// Maziar: a project image opened in the editor pane, over the text. The text file stays open underneath, so
// "Insert at cursor" still knows where the cursor is. Opened from the file list or with Cmd/Ctrl + click on an
// \includegraphics path.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconClose, IconMinus, IconPlus } from './icons';

export function ImageView({ path, url, onClose, onInsert, onBeside }: {
  path: string;
  url: string;
  onClose: () => void;
  /** Absent when there is no text file to insert into. */
  onInsert?: () => void;
  onBeside: () => void;
}) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0); // 0 = fit the pane
  const [size, setSize] = useState<{ w: number; h: number }>();
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const pdf = /\.pdf$/i.test(path);

  useEffect(() => {
    setZoom(0); setSize(undefined); setFailed(/\.eps$/i.test(path)); setCopied(false);
    root.current?.focus();
  }, [path]);

  const step = (factor: number) => {
    const img = root.current?.querySelector('img');
    if (!img || !size) return;
    setZoom(Math.min(8, Math.max(0.05, (zoom || img.getBoundingClientRect().width / size.w) * factor)));
  };
  const width = zoom && size ? { width: size.w * zoom, maxWidth: 'none', maxHeight: 'none' } : undefined;

  return (
    <div className="nm-image-view" ref={root} tabIndex={-1} role="region" aria-label={path}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
      <div className="nm-image-bar">
        <span className="nm-image-path" title={path}>{path}</span>
        {size && <span className="muted">{size.w} × {size.h}</span>}
        <span className="toolbar-spacer" />
        {!pdf && !failed && (
          <div className="nm-zoom">
            <button className="nm-icon-btn borderless" onClick={() => step(1 / 1.25)} aria-label={t('Zoom out')}><IconMinus size={14} /></button>
            <button className="nm-zoom-label" onClick={() => setZoom(zoom ? 0 : 1)} title={t('Switch between fit and actual size')}>
              {zoom ? `${Math.round(zoom * 100)}%` : t('Fit')}
            </button>
            <button className="nm-icon-btn borderless" onClick={() => step(1.25)} aria-label={t('Zoom in')}><IconPlus size={14} /></button>
          </div>
        )}
        {onInsert && <button className="nm-icon-btn" onClick={onInsert} title={t('Insert a figure with this image at the cursor')}>{t('Insert figure')}</button>}
        <button className="nm-icon-btn" onClick={() => { void navigator.clipboard.writeText(path).then(() => setCopied(true), () => {}); }}>
          {copied ? t('Copied') : t('Copy path')}
        </button>
        <button className="nm-icon-btn" onClick={onBeside} title={t('Show it in the right pane, beside the text')}>{t('Show beside')}</button>
        <button className="nm-icon-btn borderless" onClick={onClose} title={t('Back to the text (Esc)')} aria-label={t('Close')}><IconClose size={15} /></button>
      </div>
      <div className="nm-image-stage">
        {failed ? <div className="muted">{t('This image can’t be shown here. It can still be used in the document.')}</div>
          : pdf ? <object data={url} type="application/pdf" aria-label={path} />
            : <img key={path} src={url} alt={path} style={width} onError={() => setFailed(true)}
                onLoad={(event) => setSize({ w: event.currentTarget.naturalWidth || 300, h: event.currentTarget.naturalHeight || 150 })} />}
      </div>
    </div>
  );
}
