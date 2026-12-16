import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  aiAction, getAIStatus, getInlineChat, inlineChatSettings,
  type AIModel, type AIProvider, type AIStatus, type AITask, type CliTool, type AITaskProvider, type InlineChatStatus, type RemoteAIProvider
} from '../api/client';
import { chatPrefixes } from '../latex/chatPrefixes';
import { CliToolsSetup } from './InlineChatSettings';

const providerNames: Record<AIProvider, string> = {
  off: 'Off', local: 'Local models', apple: 'Apple Foundation Models', ollama: 'Ollama endpoint',
  openai: 'OpenAI-compatible endpoint', gemini: 'Gemini API'
};

export function useAIStatus(enabled: boolean) {
  const [status, setStatus] = useState<AIStatus>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: number;
    const refresh = async () => {
      try { setStatus(await getAIStatus(controller.signal)); } catch {}
      if (!controller.signal.aborted) timer = window.setTimeout(refresh, 1400);
    };
    void refresh();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [enabled]);
  return { status, setStatus };
}

function isLoopback(endpoint: string) {
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(endpoint).hostname); }
  catch { return false; }
}

export function AIIndicator({ status, open, label: buttonLabel }: { status?: AIStatus; open: () => void; label?: string }) {
  const { t } = useTranslation();
  const state = status?.localStatus;
  let label = status ? t(status.active === 'off' ? 'AI Off' : providerNames[status.active]) : '';
  if (status?.active === 'local') {
    const model = status.catalog.find((item) => item.id === status.local);
    label = !model?.installed || state?.runtime === 'unavailable' ? t('Local AI unavailable')
      : state?.runtime === 'loading' ? t('AI loading') : status.generating ? t('AI generating')
        : state?.runtime === 'ready' ? t('AI ready') : model.name;
  } else if (status?.generating) {
    label = t('AI generating');
  }
  const active = status?.active;
  const remote = active === 'openai' || active === 'gemini' || active === 'ollama';
  const offDevice = remote && !isLoopback(status?.remote[active]?.endpoint ?? '');
  const action = buttonLabel ?? t('Open AI chat');
  const title = [action, label, offDevice ? t('Off-device') : '', status?.lastError].filter(Boolean).join(' · ');
  return (
    <div className="nm-ai-indicator">
      <button type="button" className="nm-icon-btn nm-ai-star" onClick={open} title={title} aria-label={action}>
        <span aria-hidden="true">✦</span>
      </button>
      {status?.generating && (
        <button type="button" className="nm-icon-btn" onClick={() => { void aiAction('cancel-generation').catch(() => {}); }}>
          {t('Cancel AI')}
        </button>
      )}
    </div>
  );
}

const size = (bytes: number) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.round(bytes / 1e6)} MB`;

function errorMessage(error: unknown) {
  if (!(error instanceof Error)) return String(error);
  try { return JSON.parse(error.message).error ?? error.message; }
  catch { return error.message; }
}

type Run = (action: string, fields?: object) => Promise<boolean>;

function RemoteForm({ provider, status, run, busy }: {
  provider: RemoteAIProvider; status: AIStatus; run: Run; busy: boolean;
}) {
  const { t } = useTranslation();
  const saved = status.remote[provider];
  const [endpoint, setEndpoint] = useState(saved?.endpoint ?? (provider === 'ollama' ? 'http://127.0.0.1:11434' : ''));
  const [model, setModel] = useState(saved?.model ?? '');
  const [key, setKey] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [test, setTest] = useState('');
  const [testing, setTesting] = useState(false);
  const fields = { provider, endpoint, model, ...(key.trim() ? { key } : {}) };
  const locked = busy || testing;
  return (
    <div className="nm-ai-form">
      {provider === 'gemini' ? (
        <p>{t('Gemini sends the requested content to Google for cloud inference.')}{' '}
          <a href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noreferrer">{t('Pricing')}</a>{' · '}
          <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">{t('Data-use terms')}</a></p>
      ) : (
        <>
          <label className="field">{t('Base URL')}<input className="input" value={endpoint} onChange={(e) => {
            setEndpoint(e.target.value);
            setModels([]);
            setTest('');
            if (provider === 'ollama') setModel('');
          }}
            placeholder={provider === 'openai' ? 'http://evo-x2:8080/v1' : undefined} /></label>
          <p>{isLoopback(endpoint) ? t('Requests go to an endpoint on this Mac.') : t('Requests send the selected content to the configured server.')}</p>
        </>
      )}
      <label className="field">{t('API key')}<input className="input" type="password" value={key}
        autoComplete="off" onChange={(e) => setKey(e.target.value)} placeholder={t('Leave blank to keep the saved key')} /></label>
      {provider === 'openai' ? (
        <label className="field">{t('Model ID')}<input className="input" value={model} onChange={(e) => setModel(e.target.value)} /></label>
      ) : (
        <label className="field">{t('Model')}<select className="input" aria-label={t('Model')} value={model} onChange={(e) => setModel(e.target.value)}>
          <option value="">{t('Test connection to list models')}</option>
          {Array.from(new Set([model, ...models])).filter(Boolean).map((id) => <option key={id}>{id}</option>)}
        </select></label>
      )}
      <div className="nm-ai-actions">
        <button type="button" className="btn ghost" disabled={locked} onClick={async () => {
          setTesting(true);
          setTest('');
          try {
            const result = await aiAction<{ models: string[] }>('test', fields);
            setModels(result.models);
            if (!model && result.models[0]) setModel(result.models[0]);
            setTest(t('Connected. {{count}} models available.', { count: result.models.length }));
          } catch (error) { setTest(errorMessage(error)); }
          finally { setTesting(false); }
        }}>{testing ? t('Testing…') : t('Test connection')}</button>
        <button type="button" className="btn ghost" disabled={locked || !model} onClick={async () => {
          if (await run('configure', fields)) setKey('');
        }}>{t('Save settings')}</button>
        <button type="button" className="btn" disabled={locked || !model} onClick={async () => {
          if (await run('configure', fields)) {
            setKey('');
            await run('select', { provider });
          }
        }}>{t('Use provider')}</button>
        {saved && <button type="button" className="btn ghost" disabled={locked} onClick={async () => {
          if (await run('configure', { provider, ...saved, key: '' })) setKey('');
        }}>{t('Clear saved key')}</button>}
      </div>
      {test && <p role="status">{test}</p>}
    </div>
  );
}

export default function AIModels({ status, onUpdate }: { status?: AIStatus; onUpdate: (status: AIStatus) => void }) {
  const { t } = useTranslation();
  const [provider, setProvider] = useState<AIProvider>(status?.active ?? 'off');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmation, setConfirmation] = useState<{ remove: AIModel; next?: AIModel }>();

  const run: Run = async (action, fields) => {
    setBusy(true);
    setMessage('');
    try {
      onUpdate(await aiAction(action, fields));
      return true;
    } catch (error) {
      setMessage(errorMessage(error));
      return false;
    } finally { setBusy(false); }
  };

  if (!status) return <p role="status">{t('Loading AI settings…')}</p>;
  const { localStatus } = status;
  const progress = localStatus.progress;
  const installing = Boolean(progress && ['checking', 'runtime', 'model', 'verifying'].includes(progress.phase));
  const activeModel = status.active === 'local' ? status.catalog.find((item) => item.id === status.local && item.installed) : undefined;
  return (
    <>
    <fieldset className="nm-ai-settings">
      <legend>{t('AI & Models')}</legend>
      <p>{t('Active provider')}: <strong>{t(providerNames[status.active])}{activeModel && ` · ${activeModel.name}`}</strong></p>
      <label className="field">{t('Provider')}<select className="input" aria-label={t('Provider')} value={provider} onChange={(e) => {
        setProvider(e.target.value as AIProvider);
        setMessage('');
        setConfirmation(undefined);
      }}>
        {(Object.keys(providerNames) as AIProvider[]).map((id) => <option value={id} key={id}>{t(providerNames[id])}</option>)}
      </select></label>
      {provider === 'off' && (
        <button type="button" className="btn" disabled={busy || status.active === 'off'} onClick={() => run('select', { provider })}>
          {t('Turn off AI')}
        </button>
      )}
      {provider === 'local' && (
        <>
          <p>{t('Local inference stays on this Mac. Download size is disk storage. Runtime memory also includes the 2,048-token context and inference buffers.')}</p>
          {!localStatus.compatible && <p>{t('Managed models require Apple Silicon and macOS 14 or later.')}</p>}
          {localStatus.error && (
            <div role="alert" className="nm-ai-actions">
              <span>{localStatus.error}</span>
              {activeModel && <button type="button" className="btn ghost" disabled={busy || installing}
                onClick={() => run('install', { id: activeModel.id })}>{t('Check local installation')}</button>}
            </div>
          )}
          {status.active === 'local' && !activeModel && <p role="alert">{t('The active model is unavailable. Install it again or choose another model below.')}</p>}
          {status.catalog.map((model) => (
            <div className="nm-ai-model" key={model.id}>
              <div><strong>{model.name}</strong> · {model.quantization}</div>
              <div>{t('{{size}} download', { size: size(model.bytes) })} · {model.installed ? t('Installed') : t('Available')}</div>
              <div className="muted">{t(model.role)}{' · '}
                <a href={model.license} target="_blank" rel="noreferrer">Apache 2.0</a>
              </div>
              <div className="nm-ai-actions">
                {model.installed ? (
                  <>
                    <button type="button" className="btn" disabled={busy || activeModel?.id === model.id}
                      onClick={() => run('select', { provider: 'local', id: model.id })}>{t('Use model')}</button>
                    <button type="button" className="btn ghost" disabled={busy || installing}
                      onClick={() => setConfirmation({ remove: model })}>{t('Remove')}</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn" disabled={busy || installing || !localStatus.compatible}
                      onClick={() => run('install', { id: model.id })}>
                      {progress?.id === model.id && ['failed', 'cancelled'].includes(progress.phase) ? t('Retry download') : t('Download & Install')}
                    </button>
                    {activeModel && <button type="button" className="btn ghost" disabled={busy || installing}
                      onClick={() => setConfirmation({ remove: activeModel, next: model })}>{t('Remove current model and install another')}</button>}
                  </>
                )}
              </div>
              {progress?.id === model.id && (
                <div role="status">
                  {progress.phase === 'runtime' ? t('Downloading runtime') : progress.phase === 'model' ? t('Downloading model')
                    : progress.phase === 'verifying' ? t('Verifying checksum') : t(progress.phase)}
                  {installing && (
                    <div className="nm-ai-actions">
                      <progress aria-label={t('Download progress')} max={progress.total} value={progress.bytes} />
                      <button type="button" className="btn ghost" onClick={() => run('cancel-install')}>{t('Cancel download')}</button>
                    </div>
                  )}
                  {progress.error && <p role="alert">{progress.error}</p>}
                  {progress.phase === 'failed' && <button type="button" className="btn ghost"
                    disabled={busy} onClick={() => run('discard-install')}>{t('Clear download')}</button>}
                </div>
              )}
            </div>
          ))}
        </>
      )}
      {provider === 'apple' && (
        <>
          <p>{status.apple === 'available' ? t('Available on this Mac. Inference stays on-device.') : t(status.apple)}</p>
          <p>{t('Manage Apple Intelligence and its system model in macOS System Settings.')}</p>
          <div className="nm-ai-actions">
            <button type="button" className="btn ghost" disabled={busy} onClick={() => run('apple-status')}>{t('Check availability')}</button>
            <button type="button" className="btn" disabled={busy || status.apple !== 'available'}
              onClick={() => run('select', { provider })}>{t('Use Apple Foundation Models')}</button>
          </div>
        </>
      )}
      {provider !== 'off' && provider !== 'local' && provider !== 'apple' &&
        <RemoteForm key={provider} provider={provider} status={status} run={run} busy={busy} />}
      {confirmation && (
        <div className="nm-ai-confirm" role="alert">
          <p>{t('Remove {{name}} from this Mac and free {{size}}?', { name: confirmation.remove.name, size: size(confirmation.remove.bytes) })}
            {confirmation.next ? ' ' + t('Numenor will then download {{name}}.', { name: confirmation.next.name }) : ''}</p>
          <div className="nm-ai-actions">
            <button type="button" className="btn ghost" onClick={() => setConfirmation(undefined)}>{t('Keep model')}</button>
            <button type="button" className="btn" disabled={busy} onClick={async () => {
              if (await run('remove', { id: confirmation.remove.id })) {
                setConfirmation(undefined);
                if (confirmation.next) await run('install', { id: confirmation.next.id });
              }
            }}>{confirmation.next ? t('Remove and download') : t('Confirm removal')}</button>
          </div>
        </div>
      )}
      {(message || status.lastError) && <p role="alert">{message || status.lastError}</p>}
    </fieldset>
    <TaskModels status={status} onUpdate={onUpdate} />
    <fieldset className="nm-ai-settings nm-inline-chat">
      <legend>{t('Command-line tools (your own accounts)')}</legend>
      <p className="muted">{t('Claude Code (Claude), Codex (ChatGPT), Gemini CLI (Google) and Muse Code (Meta). Set up checks that a tool is installed and signed in on this computer, asks it a short test question, then turns it on — after that it can be chosen in Model for each task above. If something is missing it shows the Terminal commands to copy.')}</p>
      <CliToolsSetup />
    </fieldset>
    <AskAISettings />
    </>
  );
}

// ── Model for each task: a task can use another provider than the active one (backend providers.js). ──
const taskList: { id: AITask; label: string; note: string }[] = [
  { id: 'askAI', label: 'Ask AI (selected text)', note: 'Used by Ask AI and Check Spelling in the right-click menu.' },
  { id: 'chat', label: 'Inline chatbot', note: 'The chatbot command line in a .tex file.' },
  { id: 'assistant', label: 'AI chat & agent', note: 'The AI chat window, the project agent and AI suggestions while typing. With a command-line tool the agent answers directly (no tool calls).' },
  { id: 'llm', label: 'Search & translation', note: 'arXiv search, summaries and translating text in the PDF.' },
  { id: 'figures', label: 'Figures & images', note: 'Image to LaTeX and plots from tables.' },
  { id: 'transfer', label: 'Template transfer', note: 'Moving a paper to another conference template.' },
  { id: 'labels', label: 'Automatic labels', note: 'Names the \\label added after a new \\section{…} or equation (Settings → Editor). Short answers: a small, fast model is enough.' },
  { id: 'help', label: 'Help questions', note: 'Answers questions in Settings → Help from Numenor’s help pages.' }
];

// The choices for one task: model providers, then the command-line tools signed in on this computer.
function useTaskOptions(status: AIStatus) {
  const { t } = useTranslation();
  // Claude Code / Codex / Gemini CLI: installed and signed in on this computer (each with the user's own account).
  const [cli, setCli] = useState<InlineChatStatus>();
  useEffect(() => {
    const load = () => { getInlineChat().then(setCli).catch(() => {}); };
    load();
    window.addEventListener('numenor-cli-changed', load);
    return () => window.removeEventListener('numenor-cli-changed', load);
  }, []);
  // A CLI can be chosen once it is turned on with Set up (Settings → Inline chat).
  const cliLabel = (name: string, key: CliTool) => !cli ? name
    : !cli.enabled?.[key] ? `${name} (${t('off — Set up in Inline chat')})`
      : !cli[key]?.installed ? `${name} (${t('not installed')})`
        : cli[key].signedIn || cli[key].signInUnknown ? name : `${name} (${t('not signed in')})`;
  const cliReady = (key: CliTool) => !cli || Boolean(cli.enabled?.[key] && cli[key]?.installed);
  const localModel = status.catalog.find((item) => item.id === status.local && item.installed);
  const options: { value: AITaskProvider; label: string; ready: boolean; cli?: boolean }[] = [
    { value: 'local', label: localModel ? `${t('Local model')} · ${localModel.name}` : t('Local model (choose one above first)'), ready: Boolean(localModel) },
    { value: 'apple', label: t('Apple Foundation Models'), ready: status.apple === 'available' || status.active === 'apple' },
    ...(['ollama', 'openai', 'gemini'] as RemoteAIProvider[]).map((provider) => ({
      value: provider as AITaskProvider,
      label: status.remote[provider]?.model ? `${t(providerNames[provider])} · ${status.remote[provider]?.model}` : `${t(providerNames[provider])} (${t('not set up')})`,
      ready: Boolean(status.remote[provider]?.model)
    })),
    { value: 'claude', label: cliLabel(t('Claude Code CLI (your Claude account)'), 'claude'), ready: cliReady('claude'), cli: true },
    { value: 'codex', label: cliLabel(t('Codex CLI (your ChatGPT account)'), 'codex'), ready: cliReady('codex'), cli: true },
    { value: 'gemini-cli', label: cliLabel(t('Gemini CLI (your Google account)'), 'gemini'), ready: cliReady('gemini'), cli: true },
    { value: 'muse-code', label: cliLabel(t('Muse Code CLI (your Meta account)'), 'muse'), ready: cliReady('muse'), cli: true }
  ];
  const activeName = status.active === 'off' ? t('AI Off') : t(providerNames[status.active]);
  return { options, activeName };
}

/** The model dropdown for one task (Settings → Model for each task, and the top of the Ask AI window). */
export function TaskModelPicker({ task, status, onUpdate, label, onChanged }: {
  task: AITask;
  status: AIStatus;
  onUpdate: (status: AIStatus) => void;
  label: string;
  /** Called after the server saved a new choice. */
  onChanged?: () => void;
}) {
  const { t } = useTranslation();
  const { options, activeName } = useTaskOptions(status);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const value = status.tasks?.[task] ?? '';
  return (
    <>
      <select className="input" aria-label={label} value={value} disabled={busy} onChange={async (event) => {
        setBusy(true);
        setMessage('');
        try { onUpdate(await aiAction('task', { task, provider: event.target.value })); onChanged?.(); }
        catch (error) { setMessage(errorMessage(error)); }
        finally { setBusy(false); }
      }}>
        <option value="">{t('Active provider')} ({activeName})</option>
        <optgroup label={t('Models')}>
          {options.filter((option) => !option.cli).map((option) => (
            <option key={option.value} value={option.value} disabled={!option.ready && option.value !== value}>{option.label}</option>
          ))}
        </optgroup>
        <optgroup label={t('Command-line tools on this computer')}>
          {options.filter((option) => option.cli).map((option) => (
            <option key={option.value} value={option.value} disabled={!option.ready && option.value !== value}>{option.label}</option>
          ))}
        </optgroup>
      </select>
      {message && <p role="alert">{message}</p>}
    </>
  );
}

function TaskModels({ status, onUpdate }: { status: AIStatus; onUpdate: (status: AIStatus) => void }) {
  const { t } = useTranslation();
  return (
    <fieldset className="nm-ai-settings nm-ai-tasks">
      <legend>{t('Model for each task')}</legend>
      <p className="muted">{t('Each part of Numenor can use its own model. “Active provider” follows the choice above. The command-line tools use the account signed in on this computer — each person who installs Numenor signs in to their own (Settings → Inline chat shows their state).')}</p>
      <table className="nm-ai-task-table">
        <tbody>
          {taskList.map((task) => (
            <tr key={task.id}>
              <td>
                <strong>{t(task.label)}</strong>{task.id === 'chat' && <> <code>{chatPrefixes().chat}</code></>}
                <div className="muted">{t(task.note)}</div>
              </td>
              <td><TaskModelPicker task={task.id} status={status} onUpdate={onUpdate} label={t(task.label)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </fieldset>
  );
}

// ── Ask AI: the instructions used for selected text (stored with the inline chat settings on the server). ──
function AskAISettings() {
  const { t } = useTranslation();
  const [chat, setChat] = useState<InlineChatStatus>();
  const [prompt, setPrompt] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getInlineChat().then((value) => { setChat(value); setPrompt(value.askAIPrompt); }).catch((error) => setMessage(errorMessage(error)));
  }, []);
  const save = async (value: string) => {
    setBusy(true);
    setMessage('');
    try {
      const next = await inlineChatSettings({ askAIPrompt: value });
      setChat(next);
      setPrompt(next.askAIPrompt);
      setMessage(t('Saved.'));
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  };
  return (
    <fieldset className="nm-ai-settings nm-ask-ai-settings">
      <legend>{t('Ask AI')}</legend>
      <p className="muted">{t('Select text in the editor, right-click and choose Ask AI (or use its shortcut): the AI rewrites it following these instructions, and you can edit, copy or replace it. The model is set under “Ask AI (selected text)” above.')}</p>
      {!chat ? <p role="status">{message || t('Loading…')}</p> : <>
        <label className="field">{t('Instructions (system prompt)')}
          <textarea className="input nm-ask-ai-prompt" rows={4} value={prompt} disabled={busy}
            onChange={(event) => { setPrompt(event.target.value); setMessage(''); }} />
        </label>
        <div className="nm-ai-actions">
          <button type="button" className="btn" disabled={busy || prompt.trim() === chat.askAIPrompt} onClick={() => save(prompt)}>{t('Save instructions')}</button>
          <button type="button" className="btn ghost" disabled={busy || chat.askAIPrompt === chat.defaultAskAIPrompt}
            onClick={() => save('')}>{t('Use default (professional style)')}</button>
        </div>
        {message && <p role="status">{message}</p>}
      </>}
    </fieldset>
  );
}
