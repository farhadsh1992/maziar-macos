// The window that explains a compile that made no PDF: what is wrong, where, and how to fix it. The cause comes from
// the backend (services/compileFailure.js). A compile the user didn't start (the automatic one every 2 minutes) shows
// CompileFailureNotice in the corner instead, so a window never takes the keyboard while someone is typing.
import { useTranslation } from 'react-i18next';
import type { CompileFailureInfo } from '../api/client';
import { IconAlert, IconClose } from './icons';

const place = (failure: CompileFailureInfo) => (failure.file ? `${failure.file}${failure.line ? `:${failure.line}` : ''}` : '');

export function CompileFailureWindow({ failure, onClose, onGoTo, onLog, onAskAI }: {
  failure: CompileFailureInfo;
  onClose: () => void;
  onGoTo?: () => void;
  onLog: () => void;
  onAskAI?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal nm-failure" role="alertdialog" aria-modal="true" aria-labelledby="nm-failure-title" aria-describedby="nm-failure-why"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
        <div className="modal-header">
          <div className="nm-failure-heading"><IconAlert size={18} /> {t('Compile failed: no PDF was made')}</div>
          <button type="button" className="nm-icon-btn borderless" onClick={onClose} aria-label={t('Close')}><IconClose size={15} /></button>
        </div>
        <div className="modal-body">
          <h3 id="nm-failure-title">{failure.title}</h3>
          {failure.file && <code className="nm-failure-place">{place(failure)}</code>}
          <p id="nm-failure-why">{failure.explain}</p>
          {failure.excerpt.length > 0 && (
            <div className="nm-failure-source" tabIndex={0} aria-label={t('Source')}>
              {failure.excerpt.map((row) => (
                <div key={row.line} className={row.line === failure.line ? 'is-cause' : undefined}><span>{row.line}</span><code>{row.text || ' '}</code></div>
              ))}
            </div>
          )}
          <p className="nm-failure-fix"><strong>{t('How to fix it')}</strong> {failure.fix}</p>
          {failure.message && (
            <details>
              <summary>{t('LaTeX’s own message')}</summary>
              <pre>{failure.message}</pre>
            </details>
          )}
          {failure.otherErrors > 0 && (
            <p className="muted">{t('The log has {{count}} more errors. They are listed in Problems.', { count: failure.otherErrors })}</p>
          )}
          <div className="nm-close-prompt-actions">
            <button type="button" className="btn ghost" onClick={onLog}>{t('Full log')}</button>
            {onAskAI && <button type="button" className="btn ghost" onClick={onAskAI}>{t('Ask AI to fix it')}</button>}
            <div className="nm-spacer" />
            <button type="button" className="btn ghost" autoFocus={!onGoTo} onClick={onClose}>{t('Close')}</button>
            {onGoTo && <button type="button" className="btn nm-primary" autoFocus onClick={onGoTo}>{failure.line ? t('Go to line {{line}}', { line: failure.line }) : t('Open the file')}</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CompileFailureNotice({ failure, onOpen, onClose }: { failure: CompileFailureInfo; onOpen: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="nm-failure-notice" role="alert">
      <IconAlert size={18} />
      <div>
        <strong>{t('Compile failed: no PDF was made')}</strong>
        <span>{failure.title}{failure.file ? ` · ${place(failure)}` : ''}</span>
        <button type="button" className="btn small nm-primary" onClick={onOpen}>{t('Show details')}</button>
      </div>
      <button type="button" className="nm-icon-btn borderless" onClick={onClose} aria-label={t('Close')}><IconClose size={13} /></button>
    </div>
  );
}
