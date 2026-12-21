import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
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

/** Where the file picker of the Apply box is: the word "file" (and what was typed after it) it will replace. */
type FilePicker = { start: number; end: number; query: string; index: number };

export default function AskAIWindow({ request, canReplace, onReplace, onClose, aiStatus, onAIStatus, files = [], onApply }: {
  request: AskAIRequest;
  /** Shown at the top so the model can be seen and changed (it is the Ask AI task's model in Settings). */
  aiStatus?: AIStatus;
  onAIStatus?: (status: AIStatus) => void;
  canReplace: boolean;
  /** Puts `text` in place of the selection; returns an error message, or '' when done. */
  onReplace: (text: string) => string;
  onClose: () => void;
  /** The project's text files, for the Apply box's file picker ("file" + Tab). */
  files?: string[];
  /** Carries out the Apply box's order (with the rewritten text); resolves to an error message, or '' when the
   *  proposed edits are open for review. Without it the Apply box isn't shown. */
  onApply?: (order: string, rewritten: string, signal: AbortSignal) => Promise<string>;
}) {
  const { t } = useTranslation();
  const [words, setWords] = useState<SpellingResult | null>(null);
  const title = request.spelling ? t('Check Spelling') : t('Ask AI');
  const [result, setResult] = useState('');
  const [instruction, setInstruction] = useState(request.instruction || '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const controllerRef = useRef<AbortController | null>(null);
  // The Apply box: an order for changing a file ("add this citation to refs.bib"), closed until opened.
  const [applyOpen, setApplyOpen] = useState(false);
  const [order, setOrder] = useState('');
  const [applying, setApplying] = useState(false);
  const [picker, setPicker] = useState<FilePicker | null>(null);
  const orderRef = useRef<HTMLTextAreaElement | null>(null);
  const applyControllerRef = useRef<AbortController | null>(null);
  const choices = useMemo(() => {
    if (!picker) return [];
    const query = picker.query.toLowerCase();
    return files.filter((path) => path.toLowerCase().includes(query)).slice(0, 30);
  }, [files, picker]);

  useEffect(() => () => applyControllerRef.current?.abort(), []);

  const apply = async () => {
    if (!onApply || applying) return;
    if (!applyOpen || !order.trim()) {
      setApplyOpen(true);
      setMessage(order.trim() ? '' : t('Write in the Apply box what to change, then press Apply.'));
      window.setTimeout(() => orderRef.current?.focus(), 0);
      return;
    }
    const controller = new AbortController();
    applyControllerRef.current = controller;
    setApplying(true);
    setMessage('');
    try {
      const problem = await onApply(order.trim(), result, controller.signal);
      if (!controller.signal.aborted && problem) setMessage(problem);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(errorText(error));
    } finally {
      if (applyControllerRef.current === controller) { applyControllerRef.current = null; setApplying(false); }
    }
  };

  /** Puts the chosen file in place of "file…" in the order. */
  const pickFile = (path: string) => {
    if (!picker) return;
    const next = `${order.slice(0, picker.start)}${path}${order.slice(picker.end)}`;
    const caret = picker.start + path.length;
    setOrder(next);
    setPicker(null);
    window.setTimeout(() => { orderRef.current?.focus(); orderRef.current?.setSelectionRange(caret, caret); }, 0);
  };

  /** The picker follows typing: what comes after "file" up to the caret filters the list. */
  const updatePicker = (text: string, caret: number) => {
    setPicker((current) => {
      if (!current) return current;
      if (caret < current.start + 4 || text.slice(current.start, current.start + 4).toLowerCase() !== 'file') return null;
      const query = text.slice(current.start + 4, caret).replace(/^[\s:]+/, '');
      if (/\s{2}|\n/.test(text.slice(current.start + 4, caret))) return null;
      return { ...current, end: caret, query, index: 0 };
    });
  };

  const orderKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const box = event.currentTarget;
    if (picker) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setPicker({ ...picker, index: (picker.index + step + Math.max(1, choices.length)) % Math.max(1, choices.length) });
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && choices.length) {
        event.preventDefault();
        pickFile(choices[Math.min(picker.index, choices.length - 1)]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setPicker(null);
        return;
      }
    }
    if (event.key === 'Tab' && !event.shiftKey && box.selectionStart === box.selectionEnd) {
      // "file" right before the caret (optionally with a few letters after it) + Tab: list the project's files.
      const before = order.slice(0, box.selectionStart);
      const match = /(^|[\s(,;:"'`])(file)(?::?\s?([^\s]*))?$/i.exec(before);
      if (match && files.length) {
        event.preventDefault();
        const start = match.index + match[1].length;
        setPicker({ start, end: box.selectionStart, query: match[3] ?? '', index: 0 });
        return;
      }
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void apply();
    }
  };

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
          {onApply && (
            <div className={`nm-ask-ai-apply${applyOpen ? ' open' : ''}`}>
              <button type="button" className="nm-ask-ai-apply-toggle" aria-expanded={applyOpen}
                onClick={() => {
                  setApplyOpen((open) => !open);
                  if (!applyOpen) window.setTimeout(() => orderRef.current?.focus(), 0);
                }}>
                <span className="nm-ask-ai-apply-chevron" aria-hidden="true">▸</span>{t('Apply box')}
                <small>{t('change a file of the project')}</small>
              </button>
              {applyOpen && (
                <div className="nm-ask-ai-apply-body">
                  <div className="nm-ask-ai-order-wrap">
                  <div className={`nm-ask-ai-result-frame${applying ? ' is-busy' : ''}`}>
                    <textarea ref={orderRef} className="input nm-ask-ai-order" rows={3} value={order} disabled={applying}
                      aria-label={t('Apply box')}
                      placeholder={t('e.g. add this citation in BibTeX format to file — type “file” and press Tab to choose one')}
                      onChange={(event) => { setOrder(event.target.value); updatePicker(event.target.value, event.target.selectionStart); }}
                      onKeyDown={orderKeyDown}
                      onBlur={() => window.setTimeout(() => setPicker(null), 150)} />
                  </div>
                  {picker && (
                    <ul className="nm-ask-ai-file-picker" role="listbox" aria-label={t('Project files')}>
                      {choices.length === 0 && <li className="muted">{t('No file matches.')}</li>}
                      {choices.map((path, index) => (
                        <li key={path} role="option" aria-selected={index === picker.index}
                          className={index === picker.index ? 'active' : ''}
                          onMouseDown={(event) => { event.preventDefault(); pickFile(path); }}>
                          <span className="nm-ask-ai-file-name">{path.split('/').pop()}</span>
                          {path.includes('/') && <span className="nm-ask-ai-file-dir">{path.slice(0, path.lastIndexOf('/'))}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                  </div>
                  <small className="muted">{t('Name the file to change (type “file” + Tab to pick it); without one, the open file is changed. “The rewritten text” means the text above. You review the change before it is saved.')}</small>
                </div>
              )}
            </div>
          )}
          </>}
          {message && <p role="alert">{message}</p>}
        </div>
        <div className="modal-actions nm-ask-ai-actions">
          {/* Left: Rewrite / Check again (and Stop while it runs). Right: Copy and Replace text, or Close. */}
          <div className="nm-ask-ai-actions-start">
            {request.spelling
              ? !busy && <button type="button" className="btn ghost" onClick={() => { setWords(null); void rewrite(''); }}>{t('Check again')}</button>
              : <button type="button" className="btn ghost" disabled={busy} onClick={() => void rewrite(instruction)}>{t('Rewrite')}</button>}
            {!request.spelling && onApply && (
              <button type="button" className="btn nm-ask-ai-apply-btn" disabled={busy || applying || !canReplace}
                title={canReplace ? t('Carry out the Apply box’s order (⌘↵ in the box)') : t('This file can’t be changed here.')}
                onClick={() => void apply()}>{applying ? t('Applying…') : t('Apply')}</button>
            )}
            {applying && <button type="button" className="btn ghost" onClick={() => { applyControllerRef.current?.abort(); applyControllerRef.current = null; setApplying(false); }}>{t('Stop')}</button>}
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
