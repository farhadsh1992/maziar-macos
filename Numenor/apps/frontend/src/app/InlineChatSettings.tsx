import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getInlineChat, inlineChatSettings, type InlineChatStatus } from '../api/client';

// Settings → Inline chat: what %%%chat: / %%%ai: / %%%chatgpt: do, and the state of the two command-line tools.
const triggers: { prefix: string; who: string; note: string }[] = [
  { prefix: '%%%chat:', who: 'Chatbot',
    note: 'The provider chosen in AI & Models: a local model on this Mac, Apple Foundation Models, Ollama, an OpenAI-compatible endpoint or Gemini.' },
  { prefix: '%%%ai:', who: 'Agent (Claude Code)',
    note: 'Claude Code on this computer, signed in with your own Claude account (Pro/Max). It can read the project’s files to answer.' },
  { prefix: '%%%chatgpt:', who: 'ChatGPT worker (Codex)',
    note: 'The Codex command-line tool on this computer, signed in with your own ChatGPT account (Plus/Pro/Team).' }
];

const tools = {
  claude: { name: 'Claude Code (%%%ai:)', install: 'curl -fsSL https://claude.ai/install.sh | bash', login: 'claude auth login',
    placeholder: 'default — e.g. sonnet, opus' },
  codex: { name: 'Codex (%%%chatgpt:)', install: 'npm install -g @openai/codex', login: 'codex login',
    placeholder: 'default — e.g. gpt-5' }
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
  const savedModel = tool === 'claude' ? chat.claudeModel : chat.codexModel;
  const [model, setModel] = useState(savedModel);
  useEffect(() => setModel(savedModel), [savedModel]);
  return (
    <div className="nm-inline-chat-tool">
      <p>
        <strong>{t(tools[tool].name)}:</strong>{' '}
        {!status.installed ? <span className="nm-inline-chat-warn">{t('not found on this computer.')}</span>
          : status.signedIn ? <span className="nm-inline-chat-ok">{t(status.detail)}</span>
            : <span className="nm-inline-chat-warn">{t(status.detail)}</span>}
        {status.path && <><br /><code>{status.path}</code></>}
      </p>
      {(!status.installed || !status.signedIn) && <p className="muted">
        {t('Connect it in Maziar → Settings → Accounts, or in Terminal:')}{' '}
        {!status.installed && <><code>{tools[tool].install}</code>{t(', then ')}</>}
        <code>{tools[tool].login}</code>
      </p>}
      <label className="field">{t('Model (optional)')}
        <input className="input" value={model} placeholder={t(tools[tool].placeholder)} disabled={busy}
          onChange={(event) => setModel(event.target.value)}
          onBlur={() => {
            if (model.trim() !== savedModel) void save(tool === 'claude' ? { claudeModel: model } : { codexModel: model });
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
      <legend>{t('Inline chat (%%%chat:, %%%ai:, %%%chatgpt:)')}</legend>
      <div className="nm-inline-chat-help">
        <p>{t('Chat with an AI right inside your .tex file. On a new line type one of these prefixes and your question, then press Enter. Typing %% suggests them.')}</p>
        <table className="nm-inline-chat-triggers">
          <tbody>
            {triggers.map((item) => (
              <tr key={item.prefix}>
                <td><code>{item.prefix}</code></td>
                <td><strong>{t(item.who)}</strong> — {t(item.note)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <pre>{'%%%ai: change all subsections into sections\n%%%ai> I will change every \\subsection into \\section.\n%%%ai> Apply? Choose Yes or No below.\n%%%ai: and make the title bold'}</pre>
        <ul>
          <li>{t('The answer appears below as %%%chat> / %%%ai> / %%%chatgpt> comment lines, so the document still compiles.')}</li>
          <li>{t('Ask for a change and it proposes the edits with Yes / No buttons: Yes applies them, and either way the conversation is removed.')}</li>
          <li>{t('Type another question line right under an answer to follow up: the lines above it are the conversation.')}</li>
          <li>{t('The AI sees the whole file. Shift+Enter makes a normal new line. Only works on the computer that owns the project.')}</li>
        </ul>
      </div>
      {!chat ? <p role="status">{message || t('Loading…')}</p> : <>
        <ToolRow tool="claude" chat={chat} busy={busy} save={save} />
        <ToolRow tool="codex" chat={chat} busy={busy} save={save} />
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
