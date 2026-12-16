import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CHAT_TRIGGERS, DEFAULT_CHAT_PREFIXES, LEGACY_CHAT_PREFIXES, answerMarker, chatPrefixes, prefixesProblem, saveChatPrefixes,
  type ChatPrefixes, type ChatTrigger
} from '../latex/chatPrefixes';
import { LatexCommentHelp } from './LatexCommentHelp';

// Settings → Comments: the inline chat prefixes (latex/chatPrefixes.ts) and the comment rules.
export const CHAT_TRIGGER_INFO: Record<ChatTrigger, { who: string; note: string }> = {
  chat: { who: 'Chatbot',
    note: 'The provider set in AI & Models: a local model on this Mac, Apple Foundation Models, Ollama, an OpenAI-compatible endpoint or Gemini.' },
  ai: { who: 'Agent (Claude Code)',
    note: 'Claude Code on this computer, signed in with your own Claude account (Pro/Max). It can read the project’s files to answer.' },
  chatgpt: { who: 'ChatGPT worker (Codex)',
    note: 'The Codex command-line tool on this computer, signed in with your own ChatGPT account (Plus/Pro/Team).' }
};

export default function CommentSettings({ onSaved }: { onSaved?: () => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<ChatPrefixes>(() => ({ ...chatPrefixes() }));
  const [message, setMessage] = useState('');
  const saved = chatPrefixes();
  const changed = CHAT_TRIGGERS.some((trigger) => draft[trigger] !== saved[trigger]);
  const problem = prefixesProblem(draft);

  const save = (next: ChatPrefixes) => {
    try {
      saveChatPrefixes(next);
      setDraft({ ...next });
      setMessage(t('Saved. Older lines with %%%chat:, %%%ai: or %%%chatgpt: still work.'));
      onSaved?.();
    } catch (error) {
      setMessage((error as Error).message);
    }
  };

  return (
    <>
      <fieldset className="nm-latex-settings nm-comment-settings">
        <legend>{t('Inline chat commands')}</legend>
        <p className="muted">{t('Type a command at the start of a line, then your question, and press Enter. The answer appears below with > instead of the colon. Commands start with %% and end with a colon.')}</p>
        <table className="nm-inline-chat-triggers nm-prefix-table">
          <tbody>
            {CHAT_TRIGGERS.map((trigger) => (
              <tr key={trigger}>
                <td>
                  <input className="input nm-prefix-input" value={draft[trigger]} spellCheck={false}
                    aria-label={t(CHAT_TRIGGER_INFO[trigger].who)}
                    onChange={(event) => { setMessage(''); setDraft({ ...draft, [trigger]: event.target.value.trim() }); }} />
                  <div className="muted">{t('answer:')} <code>{answerMarker(draft[trigger] || ':')}</code></div>
                </td>
                <td>
                  <strong>{t(CHAT_TRIGGER_INFO[trigger].who)}</strong> — {t(CHAT_TRIGGER_INFO[trigger].note)}
                  <div className="muted">{t('Also understood:')} <code>{LEGACY_CHAT_PREFIXES[trigger]}</code></div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {changed && problem && <p role="alert">{problem}</p>}
        {message && <p role="status">{message}</p>}
        <div className="nm-ai-actions">
          <button type="button" className="btn" disabled={!changed || Boolean(problem)} onClick={() => save(draft)}>{t('Save commands')}</button>
          <button type="button" className="btn ghost" disabled={!changed} onClick={() => { setMessage(''); setDraft({ ...saved }); }}>{t('Undo changes')}</button>
          <button type="button" className="btn ghost"
            disabled={CHAT_TRIGGERS.every((trigger) => saved[trigger] === DEFAULT_CHAT_PREFIXES[trigger])}
            onClick={() => save({ ...DEFAULT_CHAT_PREFIXES })}>
            {t('Restore defaults')} ({CHAT_TRIGGERS.map((trigger) => DEFAULT_CHAT_PREFIXES[trigger]).join(' ')})
          </button>
        </div>
      </fieldset>
      <fieldset className="nm-latex-settings">
        <legend>{t('Comment rules')}</legend>
        <LatexCommentHelp open />
      </fieldset>
    </>
  );
}
