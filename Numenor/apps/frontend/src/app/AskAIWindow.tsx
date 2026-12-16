import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { askAIRewrite, checkSpelling, type AIStatus, type SpellingResult } from '../api/client';
import { TaskModelPicker } from './AIModels';

// "Ask AI" on selected text (right-click menu or its shortcut): the AI rewrites the selection following the
// instructions in Settings → AI & Models (default: professional style). The result can be edited, then copied,
// put in place of the selection, or rewritten again. Server side: services/ai/inlineChat.js rewriteSelection.
// `instruction`: what the author typed in the right-click menu's box ("add these points", "make it shorter"…).
export type AskAIRequest = { spelling?: boolean; instruction?: string; text: string; from: number; to: number; file: string; before: string; after: string };

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  try { return JSON.parse(message).error ?? message; } catch { return message; }
}

export default function AskAIWindow({ request, canReplace, onReplace, onClose, aiStatus, onAIStatus }: {
  request: AskAIRequest;
  /** Shown at the top so the model can be seen and changed (it is the Ask AI task's model in Settings). */
  aiStatus?: AIStatus;
  onAIStatus?: (status: AIStatus) => void;
  canReplace: boolean;
  /** Puts `text` in place of the selection; returns an error message, or '' when done. */
  onReplace: (text: string) => string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [words, setWords] = useState<SpellingResult | null>(null);
  const title = request.spelling ? t('Check Spelling') : t('Ask AI');
  const [result, setResult] = useState('');
  const [instruction, setInstruction] = useState(request.instruction || '');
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
      if (request.spelling) {
        const suggestions = await checkSpelling(request.text, request.before, request.after, controller.signal);
        if (!controller.signal.aborted) setWords(suggestions);
        return;
      }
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
    void rewrite(request.spelling ? '' : request.instruction || '');
    return () => controllerRef.current?.abort();
  }, [rewrite, request]);

  function suggestion(word: string) {
    return <button key={word} type="button" className="btn ghost" disabled={!canReplace}
      onClick={() => {
        const problem = onReplace(word);
        if (problem) setMessage(problem);
        else onClose();
      }}>{word}</button>;
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal nm-ask-ai" role="dialog" aria-label={title} onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
        <div className="modal-header">
          <div className="nm-ask-ai-title">✦ {title}</div>
          <button className="icon-btn" onClick={onClose} aria-label={t('Close')}>✕</button>
        </div>
        {aiStatus && onAIStatus && (
          <div className="nm-ask-ai-model">
            <span>{t('Model')}</span>
            <TaskModelPicker task="askAI" status={aiStatus} onUpdate={onAIStatus} label={t('Model for Ask AI')}
              onChanged={() => { if (request.spelling) setWords(null); void rewrite(request.spelling ? '' : instruction); }} />
          </div>
        )}
        <div className="modal-body">
          {request.spelling ? <>
            <strong dir="auto">{request.text}</strong>
            {busy && <p role="status">{t('Checking spelling…')}</p>}
            {words && <>
              <p>{words.correction ? t('Suggested correction') : t('No spelling error found.')}</p>
              {words.correction && suggestion(words.correction)}
              <p>{words.alternatives.length ? t('Alternative words') : t('No alternatives suggested.')}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{words.alternatives.map(suggestion)}</div>
              {canReplace && (words.correction || words.alternatives.length > 0) &&
                <small>{t('Click a suggestion to replace the selected word.')}</small>}
            </>}
          </> : <>
          <details className="nm-ask-ai-original">
            <summary>{t('Selected text')} ({request.text.length} {t('characters')})</summary>
            <pre>{request.text}</pre>
          </details>
          <label className="field">{busy ? t('Rewriting…') : t('Rewritten text (you can edit it)')}
            {/* While the AI rewrites, a small gold light runs around the box. */}
            <div className={`nm-ask-ai-result-frame${busy ? ' is-busy' : ''}`}>
              <textarea className="input nm-ask-ai-result" rows={10} value={result} disabled={busy} autoFocus
                placeholder={busy ? t('Waiting for the AI…') : ''}
                onChange={(event) => setResult(event.target.value)} />
            </div>
          </label>
          <label className="field">{t('Your instruction for the AI (optional)')}
            <input className="input" value={instruction} placeholder={t('e.g. add these points into it, shorter, more formal')}
              onChange={(event) => setInstruction(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && !busy) { event.preventDefault(); void rewrite(instruction); } }} />
          </label>
          </>}
          {message && <p role="alert">{message}</p>}
        </div>
        <div className="modal-actions nm-ask-ai-actions">
          {/* Left: Rewrite / Check again (and Stop while it runs). Right: Copy and Replace text, or Close. */}
          <div className="nm-ask-ai-actions-start">
            {request.spelling
              ? !busy && <button type="button" className="btn ghost" onClick={() => { setWords(null); void rewrite(''); }}>{t('Check again')}</button>
              : <button type="button" className="btn ghost" disabled={busy} onClick={() => void rewrite(instruction)}>{t('Rewrite')}</button>}
            {busy && <button type="button" className="btn ghost" onClick={() => { controllerRef.current?.abort(); setBusy(false); }}>{t('Stop')}</button>}
          </div>
          {request.spelling ? <>
            <button type="button" className="btn" autoFocus onClick={onClose}>{t('Close')}</button>
          </> : <>
          <button type="button" className="btn ghost" disabled={busy || !result} onClick={() => {
            navigator.clipboard.writeText(result)
              .then(() => setMessage(t('Copied.')))
              .catch(() => setMessage(t('Couldn’t copy — select the text and copy it instead.')));
          }}>{t('Copy')}</button>
          <button type="button" className="btn nm-ask-ai-replace" disabled={busy || !result || !canReplace}
            title={canReplace ? '' : t('This file can’t be changed here.')}
            onClick={() => {
              const problem = onReplace(result);
              if (problem) setMessage(problem);
              else onClose();
            }}>{t('Replace text')}</button>
          </>}
        </div>
      </div>
    </div>
  );
}
