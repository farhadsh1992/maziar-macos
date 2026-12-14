import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getInlineChat, inlineChatSettings, type InlineChatStatus } from '../api/client';

const providers: { id: InlineChatStatus['provider']; name: string; note: string }[] = [
  { id: 'ai', name: 'Numenor AI (AI & Models)',
    note: 'Answers with the provider chosen in AI & Models: a local model on this Mac, Apple Foundation Models, Ollama, an OpenAI-compatible endpoint or Gemini.' },
  { id: 'claude', name: 'Claude (Claude Code)',
    note: 'Answers with the Claude Code command-line tool on this computer, signed in with your own Claude account (Pro/Max). No API key needed.' },
  { id: 'codex', name: 'ChatGPT (Codex)',
    note: 'Answers with the Codex command-line tool on this computer, signed in with your own ChatGPT account (Plus/Pro/Team). No API key needed.' }
];

const tools = {
  claude: { name: 'Claude Code', install: 'curl -fsSL https://claude.ai/install.sh | bash', login: 'claude auth login' },
  codex: { name: 'Codex', install: 'npm install -g @openai/codex', login: 'codex login' }
} as const;

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  try { return JSON.parse(message).error ?? message; } catch { return message; }
}

export default function InlineChatSettings() {
  const { t } = useTranslation();
  const [chat, setChat] = useState<InlineChatStatus>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [model, setModel] = useState('');

  useEffect(() => {
    getInlineChat().then((status) => {
      setChat(status);
      setModel(status.provider === 'codex' ? status.codexModel : status.claudeModel);
    }).catch((error) => setMessage(errorText(error)));
  }, []);

  const save = async (fields: Parameters<typeof inlineChatSettings>[0]) => {
    setBusy(true);
    setMessage('');
    try {
      const next = await inlineChatSettings(fields);
      setChat(next);
      return next;
    } catch (error) {
      setMessage(errorText(error));
    } finally { setBusy(false); }
  };

  const tool = chat && chat.provider !== 'ai' ? chat.provider : undefined;
  const toolStatus = tool && chat ? chat[tool] : undefined;
  return (
    <fieldset className="nm-ai-settings nm-inline-chat">
      <legend>{t('Inline chat (%%%chat:)')}</legend>
      <div className="nm-inline-chat-help">
        <p>{t('Chat with an AI right inside your .tex file. On a new line type %%%chat: and your question, then press Enter:')}</p>
        <pre>{'%%%chat: How do I put two figures side by side?\n%%%claude: Use two minipage environments inside one figure …\n%%%chat: And with subcaption instead?'}</pre>
        <ul>
          <li>{t('The answer appears below as %%%claude: / %%%chatgpt: / %%%ai: comment lines, so the document still compiles.')}</li>
          <li>{t('Type another %%%chat: line right under an answer to follow up: the lines above it are the conversation.')}</li>
          <li>{t('The AI also sees the text around the question. Shift+Enter makes a normal new line.')}</li>
          <li>{t('Delete the lines when you are done (or keep them as notes). Only works on the computer that owns the project.')}</li>
        </ul>
      </div>
      {!chat ? <p role="status">{message || t('Loading…')}</p> : <>
        <label className="field">{t('Who answers %%%chat:')}
          <select className="input" value={chat.provider} disabled={busy} onChange={async (event) => {
            const next = await save({ provider: event.target.value as InlineChatStatus['provider'] });
            if (next) setModel(next.provider === 'codex' ? next.codexModel : next.claudeModel);
          }}>
            {providers.map((item) => <option key={item.id} value={item.id}>{t(item.name)}</option>)}
          </select>
        </label>
        <p className="muted">{t(providers.find((item) => item.id === chat.provider)?.note ?? '')}</p>
        {tool && toolStatus && <div className="nm-inline-chat-tool">
          <p>
            <strong>{tools[tool].name}:</strong>{' '}
            {!toolStatus.installed ? t('not found on this computer.')
              : toolStatus.signedIn ? <span className="nm-inline-chat-ok">{t(toolStatus.detail)}</span>
                : <span className="nm-inline-chat-warn">{t(toolStatus.detail)}</span>}
            {toolStatus.path && <><br /><code>{toolStatus.path}</code></>}
          </p>
          {(!toolStatus.installed || !toolStatus.signedIn) && <p className="muted">
            {t('Connect it in Maziar → Settings → Accounts, or in Terminal:')}{' '}
            {!toolStatus.installed && <><code>{tools[tool].install}</code>{t(', then ')}</>}
            <code>{tools[tool].login}</code>
          </p>}
          <div className="nm-ai-actions">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => save({ check: true })}>
              {busy ? t('Checking…') : t('Check again')}
            </button>
          </div>
          <label className="field">{t('Model (optional)')}
            <input className="input" value={model} placeholder={tool === 'claude' ? t('default — e.g. sonnet, opus') : t('default — e.g. gpt-5')}
              onChange={(event) => setModel(event.target.value)}
              onBlur={() => {
                const saved = tool === 'claude' ? chat.claudeModel : chat.codexModel;
                if (model.trim() !== saved) void save(tool === 'claude' ? { claudeModel: model } : { codexModel: model });
              }} />
          </label>
          <label className="nm-latex-switch">
            <input type="checkbox" checked={chat.projectAccess} disabled={busy}
              onChange={(event) => save({ projectAccess: event.target.checked })} />
            {t('Let it read this project’s files to answer (read-only; it never changes files)')}
          </label>
        </div>}
        {message && <p role="alert">{message}</p>}
      </>}
    </fieldset>
  );
}
