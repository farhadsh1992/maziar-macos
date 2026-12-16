import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { askAIRewrite } from '../api/client';

// "Ask AI" on selected text (right-click menu or its shortcut): the AI rewrites the selection following the
// instructions in Settings → AI & Models (default: professional style). The result can be edited, then copied,
// put in place of the selection, or rewritten again. Server side: services/ai/inlineChat.js rewriteSelection.
export type AskAIRequest = { text: string; from: number; to: number; file: string; before: string; after: string };

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  try { return JSON.parse(message).error ?? message; } catch { return message; }
}

export default function AskAIWindow({ request, canReplace, onReplace, onClose }: {
  request: AskAIRequest;
  canReplace: boolean;
  /** Puts `text` in place of the selection; returns an error message, or '' when done. */
  onReplace: (text: string) => string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [result, setResult] = useState('');
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  const rewrite = useCallback(async (extra: string) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const answer = await askAIRewrite({
        text: request.text, instruction: extra, file: request.file, before: request.before, after: request.after
      }, controller.signal);
      if (!controller.signal.aborted) setResult(answer.text);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(errorText(error));
    } finally {
      if (controllerRef.current === controller) { setBusy(false); controllerRef.current = null; }
    }
  }, [request]);

  useEffect(() => {
    void rewrite('');
    return () => controllerRef.current?.abort();
  }, [rewrite]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal nm-ask-ai" role="dialog" aria-label={t('Ask AI')} onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
        <div className="modal-header">
          <div>✦ {t('Ask AI')}</div>
          <button className="icon-btn" onClick={onClose} aria-label={t('Close')}>✕</button>
        </div>
        <div className="modal-body">
          <details className="nm-ask-ai-original">
            <summary>{t('Selected text')} ({request.text.length} {t('characters')})</summary>
            <pre>{request.text}</pre>
          </details>
          <label className="field">{busy ? t('Rewriting…') : t('Rewritten text (you can edit it)')}
            <textarea className="input nm-ask-ai-result" rows={10} value={result} disabled={busy} autoFocus
              placeholder={busy ? t('Waiting for the AI…') : ''}
              onChange={(event) => setResult(event.target.value)} />
          </label>
          <label className="field">{t('Extra instruction for Rewrite (optional)')}
            <input className="input" value={instruction} placeholder={t('e.g. shorter, more formal, simpler words')}
              onChange={(event) => setInstruction(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && !busy) { event.preventDefault(); void rewrite(instruction); } }} />
          </label>
          {message && <p role="alert">{message}</p>}
        </div>
        <div className="modal-actions">
          {busy && <button type="button" className="btn ghost" onClick={() => { controllerRef.current?.abort(); setBusy(false); }}>{t('Stop')}</button>}
          <button type="button" className="btn ghost" disabled={busy || !result} onClick={() => {
            navigator.clipboard.writeText(result)
              .then(() => setMessage(t('Copied.')))
              .catch(() => setMessage(t('Couldn’t copy — select the text and copy it instead.')));
          }}>{t('Copy')}</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void rewrite(instruction)}>{t('Rewrite')}</button>
          <button type="button" className="btn" disabled={busy || !result || !canReplace}
            title={canReplace ? '' : t('This file can’t be changed here.')}
            onClick={() => {
              const problem = onReplace(result);
              if (problem) setMessage(problem);
              else onClose();
            }}>{t('Replace text')}</button>
        </div>
      </div>
    </div>
  );
}
