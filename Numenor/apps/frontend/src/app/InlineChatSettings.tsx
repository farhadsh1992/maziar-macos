import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getInlineChat, inlineChatSettings, type InlineChatStatus } from '../api/client';
import { CHAT_TRIGGERS, answerMarker, chatPrefixes } from '../latex/chatPrefixes';
import { CHAT_TRIGGER_INFO } from './CommentSettings';

// Settings → Inline chat: what the chat commands (Settings → Comments) do, and the state of the two command-line tools.
const tools = {
  claude: { name: 'Claude Code', install: 'curl -fsSL https://claude.ai/install.sh | bash', login: 'claude auth login',
    placeholder: 'default — e.g. sonnet, opus' },
  codex: { name: 'Codex', install: 'npm install -g @openai/codex', login: 'codex login',
    placeholder: 'default — e.g. gpt-5' },
  gemini: { name: 'Gemini CLI', install: 'npm install -g @google/gemini-cli', login: 'gemini',
    placeholder: 'default — e.g. gemini-2.5-pro' }
} as const;
type Tool = keyof typeof tools;

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  try { return JSON.parse(message).error ?? message; } catch { return message; }
}

function ToolRow({ tool, chat, busy, save }: {
  tool: Tool; chat: InlineChatStatus; busy: boolean; save: (fields: Parameters<typeof inlineChatSettings>[0]) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const status = chat[tool];
  const savedModel = tool === 'claude' ? chat.claudeModel : tool === 'codex' ? chat.codexModel : chat.geminiModel;
  const prefix = tool === 'claude' ? chatPrefixes().ai : tool === 'codex' ? chatPrefixes().chatgpt : '';
  const [model, setModel] = useState(savedModel);
  useEffect(() => setModel(savedModel), [savedModel]);
  return (
    <div className="nm-inline-chat-tool">
      <p>
        <strong>{t(tools[tool].name)}{prefix ? ` (${prefix})` : ''}:</strong>{' '}
        {!status.installed ? <span className="nm-inline-chat-warn">{t('not found on this computer.')}</span>
          : status.signedIn ? <span className="nm-inline-chat-ok">{t(status.detail)}</span>
            : <span className="nm-inline-chat-warn">{t(status.detail)}</span>}
        {status.path && <><br /><code>{status.path}</code></>}
      </p>
      {(!status.installed || !status.signedIn) && <p className="muted">
        {tool === 'gemini' ? t('Set it up in Terminal (sign in with your Google account when it asks):')
          : t('Connect it in Maziar → Settings → Accounts, or in Terminal:')}{' '}
        {!status.installed && <><code>{tools[tool].install}</code>{t(', then ')}</>}
        <code>{tools[tool].login}</code>
      </p>}
      <label className="field">{t('Model (optional)')}
        <input className="input" value={model} placeholder={t(tools[tool].placeholder)} disabled={busy}
          onChange={(event) => setModel(event.target.value)}
          onBlur={() => {
            if (model.trim() !== savedModel) {
              void save(tool === 'claude' ? { claudeModel: model } : tool === 'codex' ? { codexModel: model } : { geminiModel: model });
            }
          }} />
      </label>
    </div>
  );
}

export default function InlineChatSettings() {
  const { t } = useTranslation();
  const [chat, setChat] = useState<InlineChatStatus>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const p = chatPrefixes();

  useEffect(() => {
    getInlineChat().then(setChat).catch((error) => setMessage(errorText(error)));
  }, []);

  const save = async (fields: Parameters<typeof inlineChatSettings>[0]) => {
    setBusy(true);
    setMessage('');
    try {
      setChat(await inlineChatSettings(fields));
    } catch (error) {
      setMessage(errorText(error));
    } finally { setBusy(false); }
  };

  return (
    <fieldset className="nm-ai-settings nm-inline-chat">
      <legend>{t('Inline chat')} ({p.chat}, {p.ai}, {p.chatgpt})</legend>
      <div className="nm-inline-chat-help">
        <p>{t('Chat with an AI right inside your .tex file. On a new line type one of these commands and your question, then press Enter. Typing %% suggests them; change them in Settings → Comments.')}</p>
        <table className="nm-inline-chat-triggers">
          <tbody>
            {CHAT_TRIGGERS.map((trigger) => (
              <tr key={trigger}>
                <td><code>{p[trigger]}</code></td>
                <td><strong>{t(CHAT_TRIGGER_INFO[trigger].who)}</strong> — {t(CHAT_TRIGGER_INFO[trigger].note)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <pre>{`${p.ai} change all subsections into sections\n${answerMarker(p.ai)} I will change every \\subsection into \\section.\n${answerMarker(p.ai)} Apply? Choose Yes or No below.\n${p.ai} and make the title bold`}</pre>
        <ul>
          <li>{t('The answer appears below as {{answers}} comment lines, so the document still compiles.', { answers: CHAT_TRIGGERS.map((trigger) => answerMarker(p[trigger])).join(' / '), interpolation: { escapeValue: false } })}</li>
          <li>{t('Ask for a change and it proposes the edits with Yes / No buttons: Yes applies them, and either way the conversation is removed.')}</li>
          <li>{t('Type another question line right under an answer to follow up: the lines above it are the conversation.')}</li>
          <li>{t('The AI sees the whole file. Shift+Enter makes a normal new line. Only works on the computer that owns the project.')}</li>
        </ul>
      </div>
      {!chat ? <p role="status">{message || t('Loading…')}</p> : <>
        <ToolRow tool="claude" chat={chat} busy={busy} save={save} />
        <ToolRow tool="codex" chat={chat} busy={busy} save={save} />
        {chat.gemini && <ToolRow tool="gemini" chat={chat} busy={busy} save={save} />}
        <p className="muted">{t('Each tool uses the account signed in on this computer. Numenor never stores or shares these sign-ins; anyone else who installs Numenor signs in to their own. Choose which parts of Numenor use them in AI & Models → Model for each task.')}</p>
        <label className="nm-latex-switch">
          <input type="checkbox" checked={chat.projectAccess} disabled={busy}
            onChange={(event) => save({ projectAccess: event.target.checked })} />
          {t('Let Claude Code and Codex read this project’s files to answer (read-only; they never change files themselves)')}
        </label>
        <div className="nm-ai-actions">
          <button type="button" className="btn ghost" disabled={busy} onClick={() => save({ check: true })}>
            {busy ? t('Checking…') : t('Check again')}
          </button>
        </div>
        {message && <p role="alert">{message}</p>}
      </>}
    </fieldset>
  );
}
