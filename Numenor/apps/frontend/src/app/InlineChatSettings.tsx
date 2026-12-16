import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cliModelList, getInlineChat, inlineChatSettings, type InlineChatStatus } from '../api/client';
import { CHAT_TRIGGERS, answerMarker, chatPrefixes } from '../latex/chatPrefixes';
import { CHAT_TRIGGER_INFO } from './CommentSettings';

// Settings → Inline chat: what the chat commands (Settings → Comments) do, and the command-line tools (Claude Code,
// Codex, Gemini CLI, Muse Code): Set up checks one is installed and signed in on this computer and turns it on.
const tools = {
  claude: { name: 'Claude Code', install: 'curl -fsSL https://claude.ai/install.sh | bash', login: 'claude auth login',
    placeholder: 'default — e.g. sonnet, opus' },
  codex: { name: 'Codex', install: 'npm install -g @openai/codex', login: 'codex login',
    placeholder: 'default — e.g. gpt-5' },
  gemini: { name: 'Gemini CLI', install: 'npm install -g @google/gemini-cli', login: 'gemini',
    placeholder: 'default — e.g. gemini-2.5-pro' },
  muse: { name: 'Muse Code (Meta)', install: 'curl -fsSL https://dev.meta.ai/install.sh | bash', login: 'muse',
    placeholder: 'default — e.g. muse-spark-1.2' }
} as const;
const modelKey = { claude: 'claudeModel', codex: 'codexModel', gemini: 'geminiModel', muse: 'museModel' } as const;
type Tool = keyof typeof tools;

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  try { return JSON.parse(message).error ?? message; } catch { return message; }
}

function CopyCommand({ command }: { command: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <span className="nm-cli-step">
      <code>{command}</code>
      <button type="button" className="btn small ghost" onClick={() => {
        navigator.clipboard.writeText(command).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }).catch(() => {});
      }}>{copied ? t('Copied') : t('Copy')}</button>
    </span>
  );
}

/** One command-line tool: its state on this computer, Set up (check → turn on) / Turn off, and its model. */
function ToolRow({ tool, chat, busy, save }: {
  tool: Tool; chat: InlineChatStatus; busy: boolean; save: (fields: Parameters<typeof inlineChatSettings>[0]) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const status = chat[tool];
  const active = Boolean(chat.enabled?.[tool]);
  const result = chat.setup?.tool === tool ? chat.setup : undefined;
  const savedModel = chat[modelKey[tool]] ?? '';
  const prefix = tool === 'claude' ? chatPrefixes().ai : tool === 'codex' ? chatPrefixes().chatgpt : '';
  const [model, setModel] = useState(savedModel);
  useEffect(() => setModel(savedModel), [savedModel]);
  const ready = status.installed && (status.signedIn || Boolean(status.signInUnknown));
  // Claude's model aliases and the models Codex lists for this account (Gemini / Muse: type a name).
  const [choices, setChoices] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!active || (tool !== 'claude' && tool !== 'codex')) return;
    cliModelList(tool).then((data) => setChoices(data.models)).catch(() => {});
  }, [active, tool]);
  return (
    <div className={`nm-inline-chat-tool ${active ? 'nm-cli-active' : ''}`}>
      <div className="nm-cli-head">
        <strong>{t(tools[tool].name)}{prefix ? ` (${prefix})` : ''}</strong>
        <span className={`nm-cli-badge ${active && ready ? 'on' : active ? 'warn' : 'off'}`}>
          {active && ready ? t('Active') : active ? t('Active — needs attention') : t('Off')}
        </span>
        <span className="nm-spacer" />
        {active ? <>
          <button type="button" className="btn small ghost" disabled={busy} onClick={() => save({ setup: tool })}>{t('Check again')}</button>
          <button type="button" className="btn small ghost" disabled={busy} onClick={() => save({ disable: tool })}>{t('Turn off')}</button>
        </> : (
          <button type="button" className="btn small" disabled={busy} onClick={() => save({ setup: tool })}>
            {busy ? t('Testing…') : t('Set up')}
          </button>
        )}
      </div>
      <p className="nm-cli-status">
        {!status.installed ? <span className="nm-inline-chat-warn">{t('Not installed on this computer.')}</span>
          : status.signedIn || status.signInUnknown ? <span className="nm-inline-chat-ok">{t(status.detail)}</span>
            : <span className="nm-inline-chat-warn">{t(status.detail)}</span>}
        {status.path && <><br /><code>{status.path}</code></>}
      </p>
      {result ? (
        <div className={result.ok ? 'nm-cli-result ok' : 'nm-cli-result warn'} role={result.ok ? 'status' : 'alert'}>
          <p>{t(result.message)}</p>
          {result.steps?.map((step) => <CopyCommand key={step} command={step} />)}
          {!result.ok && (tool === 'claude' || tool === 'codex') && <p className="muted">{t('Or use Maziar → Settings → Accounts → AI Command-Line Tools.')}</p>}
        </div>
      ) : !active && <p className="muted">{t('Click Set up: Numenor checks that it is installed and signed in with your own account on this computer, asks it a short test question, then turns it on.')}</p>}
      {active && (choices.length > 0 ? (
        <label className="field">{t('Model')}
          <select className="input" value={savedModel} disabled={busy}
            onChange={(event) => void save({ [modelKey[tool]]: event.target.value })}>
            <option value="">{t(tool === 'codex' ? 'Codex’s own default (from its settings)' : 'Claude Code’s own default')}</option>
            {savedModel && !choices.some((choice) => choice.id === savedModel) && <option value={savedModel}>{savedModel}</option>}
            {choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}{choice.name !== choice.id ? ` (${choice.id})` : ''}</option>)}
          </select>
        </label>
      ) : (
        <label className="field">{t('Model (optional)')}
          <input className="input" value={model} placeholder={t(tools[tool].placeholder)} disabled={busy}
            onChange={(event) => setModel(event.target.value)}
            onBlur={() => {
              if (model.trim() !== savedModel) {
                void save({ [modelKey[tool]]: model });
              }
            }} />
        </label>
      ))}
      {active && tool === 'codex' && (
        <label className="field">{t('Thinking effort')}
          <select className="input" value={chat.codexEffort ?? 'medium'} disabled={busy}
            onChange={(event) => void save({ codexEffort: event.target.value as InlineChatStatus['codexEffort'] })}>
            <option value="low">{t('Low — fastest')}</option>
            <option value="medium">{t('Medium (recommended)')}</option>
            <option value="high">{t('High — slower')}</option>
            <option value="">{t('Codex’s own setting')}</option>
          </select>
        </label>
      )}
    </div>
  );
}

/** The four command-line tools with Set up (also shown in Settings → AI & Models). */
export function CliToolsSetup() {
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
      // Model for each task lists the tools that are on: let it refresh.
      window.dispatchEvent(new Event('numenor-cli-changed'));
    }
    catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  };
  if (!chat) return <p role="status">{message || t('Loading…')}</p>;
  return <>
    <ToolRow tool="claude" chat={chat} busy={busy} save={save} />
    <ToolRow tool="codex" chat={chat} busy={busy} save={save} />
    {chat.gemini && <ToolRow tool="gemini" chat={chat} busy={busy} save={save} />}
    {chat.muse && <ToolRow tool="muse" chat={chat} busy={busy} save={save} />}
    {message && <p role="alert">{message}</p>}
  </>;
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
        {chat.muse && <ToolRow tool="muse" chat={chat} busy={busy} save={save} />}
        <p className="muted">{t('Each tool uses the account signed in on this computer. Numenor never stores or shares these sign-ins; anyone else who installs Numenor signs in to their own. Choose which parts of Numenor use them in AI & Models → Model for each task.')}</p>
        <label className="nm-latex-switch">
          <input type="checkbox" checked={chat.projectAccess} disabled={busy}
            onChange={(event) => save({ projectAccess: event.target.checked })} />
          {t('Let Claude Code and Codex read this project’s files to answer (read-only; they never change files themselves)')}
        </label>
        <div className="nm-ai-actions">
          <button type="button" className="btn ghost" disabled={busy} onClick={() => save({ check: true })}>
            {busy ? t('Checking…') : t('Check all again')}
          </button>
        </div>
        {message && <p role="alert">{message}</p>}
      </>}
    </fieldset>
  );
}
