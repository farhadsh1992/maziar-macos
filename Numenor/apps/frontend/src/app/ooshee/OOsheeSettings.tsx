// Settings → OO-shee (spec §15): General, Appearance, AI Providers, AI Models, Commands, Intelligent Autocomplete,
// Adaptive RAG, Knowledge Base, Web Search, Academic Research, Project Review, Permissions, Privacy and Security,
// Advanced. Every change is saved at once (one setting file per computer, backend services/ooshee/settings.js);
// API keys go to the macOS Keychain and are never shown again — only whether one is saved.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import OOsheeIcon, { type IconColours, type IconStyle } from './OOsheeIcon';
import { ProviderBadge } from './ProviderWheel';
import { ooshee, type ActivityState, type ProvidersInfo, type Settings } from './api';
import { OOSHEE_COMMANDS } from './suggestions';

const SECTIONS = [
  ['general', 'General'], ['appearance', 'Appearance'], ['providers', 'AI Providers'], ['models', 'AI Models'], ['commands', 'Commands'],
  ['autocomplete', 'Intelligent Autocomplete'], ['rag', 'Adaptive RAG'], ['knowledge', 'Knowledge Base'], ['web', 'Web Search'],
  ['academic', 'Academic Research'], ['review', 'Project Review'], ['permissions', 'Permissions'], ['privacy', 'Privacy and Security'], ['advanced', 'Advanced']
] as const;
type Section = typeof SECTIONS[number][0];

const MODES: [string, string][] = [
  ['auto', 'Automatic (chosen per request)'], ['general', 'General assistant'], ['academic', 'Academic writing'], ['latex', 'LaTeX expert'],
  ['math', 'Mathematics expert'], ['research', 'Research'], ['citation', 'Citation'], ['proofreader', 'Proofreader'],
  ['reviewer', 'Project reviewer'], ['compile', 'Compilation debugger'], ['agent', 'Project agent']
];

export function notifySettingsChanged() { window.dispatchEvent(new Event('numenor-ooshee-settings')); }

function Row({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="oo-set-row">
      <div className="oo-set-label"><span>{label}</span>{note && <small className="muted">{note}</small>}</div>
      <div className="oo-set-control">{children}</div>
    </div>
  );
}
function Toggle({ value, onChange, disabled }: { value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <input type="checkbox" className="oo-switch" checked={Boolean(value)} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />;
}
function Choice({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return <select value={value} onChange={(event) => onChange(event.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
}
function NumberInput({ value, min, max, step = 1, onChange, suffix }: { value: number; min: number; max: number; step?: number; onChange: (value: number) => void; suffix?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <span className="oo-number">
      <input type="number" value={text} min={min} max={max} step={step} onChange={(event) => setText(event.target.value)}
        onBlur={() => { const n = Number(text); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))); else setText(String(value)); }} />
      {suffix && <span className="muted">{suffix}</span>}
    </span>
  );
}
function Slider({ value, min, max, step, onChange, format }: { value: number; min: number; max: number; step: number; onChange: (value: number) => void; format?: (value: number) => string }) {
  return (
    <span className="oo-slider">
      <input type="range" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} />
      <span className="muted">{format ? format(value) : value}</span>
    </span>
  );
}
function KeyField({ saved, onSave, placeholder }: { saved: boolean; onSave: (value: string) => Promise<void>; placeholder: string }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <span className="oo-key">
      <input type="password" autoComplete="off" value={value} placeholder={saved ? 'Saved in the Keychain — type to replace' : placeholder} onChange={(event) => setValue(event.target.value)} />
      <button type="button" className="btn ghost" disabled={!value.trim() || busy} onClick={async () => { setBusy(true); try { await onSave(value.trim()); setValue(''); } finally { setBusy(false); } }}>Save</button>
      {saved && <button type="button" className="btn ghost" disabled={busy} onClick={async () => { if (!window.confirm('Remove this key from the Keychain?')) return; setBusy(true); try { await onSave(''); } finally { setBusy(false); } }}>Remove</button>}
    </span>
  );
}

export default function OOsheeSettings() {
  const [section, setSection] = useState<Section>('general');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [usage, setUsage] = useState<{ total: number; byProvider: Record<string, number> } | null>(null);
  const [webLabels, setWebLabels] = useState<Record<string, string>>({});
  const [providers, setProviders] = useState<ProvidersInfo | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [preview, setPreview] = useState<ActivityState>('idle');

  const load = useCallback(async () => {
    try {
      const data = await ooshee.settings();
      setSettings(data.settings);
      setUsage(data.usage);
      setWebLabels(data.webProviders || {});
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }, []);
  const loadProviders = useCallback(async (refresh = false) => {
    try { setProviders(await ooshee.providers(refresh)); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }, []);
  useEffect(() => { void load(); void loadProviders(); }, [load, loadProviders]);

  const patch = useCallback(async (part: Settings) => {
    setError('');
    try {
      const { settings: next } = await ooshee.saveSettings(part);
      setSettings(next);
      setSaved('Saved');
      window.setTimeout(() => setSaved(''), 1200);
      notifySettingsChanged();
      if (part.providers || part.privacy) void loadProviders();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }, [loadProviders]);
  const set = (group: string, key: string) => (value: unknown) => patch({ [group]: { [key]: value } });

  const saveKey = async (name: string, value: string) => {
    setError('');
    try {
      const result = await ooshee.saveKey(name, value);
      if (result.settings) setSettings(result.settings);
      notifySettingsChanged();
      void loadProviders(true);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  };

  if (!settings) return <div className="oo-settings">{error ? <div className="oo-error">{error}</div> : 'Loading…'}</div>;
  const s = settings;

  return (
    <div className="oo-settings">
      <nav className="oo-set-nav">
        {SECTIONS.map(([id, label]) => (
          <button key={id} type="button" className={section === id ? 'on' : ''} onClick={() => setSection(id)}>{label}</button>
        ))}
      </nav>
      <div className="oo-set-body">
        <div className="oo-set-status">{saved && <span className="oo-good">{saved}</span>}{error && <span className="oo-bad">{error}</span>}</div>

        {section === 'general' && <>
          <h3>General</h3>
          <Row label="OO-shee is on" note="Off hides the icon and the commands; nothing is sent anywhere."><Toggle value={s.general.enabled} onChange={set('general', 'enabled')} /></Row>
          <Row label="Mode" note="How OO-shee answers. Automatic picks a mode for each request (proofreading for %%fix:, citations for %%cite:, …)."><Choice value={s.general.mode} options={MODES} onChange={set('general', 'mode')} /></Row>
          <Row label="Choose the mode automatically"><Toggle value={s.general.autoMode} onChange={set('general', 'autoMode')} /></Row>
          <Row label="Answer language" note="Empty = the language of the question."><input value={s.general.answerLanguage} placeholder="e.g. English" onChange={(event) => setSettings({ ...s, general: { ...s.general, answerLanguage: event.target.value } })} onBlur={(event) => patch({ general: { answerLanguage: event.target.value } })} /></Row>
          <Row label="Show sources with answers"><Toggle value={s.general.showSources} onChange={set('general', 'showSources')} /></Row>
          <Row label="Ask before “Project is Done”" note="The review reads every file and may take a few minutes."><Toggle value={s.general.confirmProjectDone} onChange={set('general', 'confirmProjectDone')} /></Row>
        </>}

        {section === 'appearance' && <>
          <h3>Appearance</h3>
          <div className="oo-preview">
            <OOsheeIcon style={s.appearance.style as IconStyle} size={Math.max(56, s.appearance.size)} speed={s.appearance.speed} glow={s.appearance.glow}
              animations={s.appearance.animations} colours={s.appearance.colours as IconColours} state={preview} />
            <div>
              <div className="muted">Preview a state:</div>
              <select value={preview} onChange={(event) => setPreview(event.target.value as ActivityState)}>
                {['idle', 'listening', 'thinking', 'searching', 'retrieving', 'editing', 'compiling', 'approval', 'done', 'error'].map((state) => <option key={state} value={state}>{state}</option>)}
              </select>
            </div>
          </div>
          <Row label="Open OO-shee in" note="A separate window can sit beside the editor or on another screen. The icon, the PDF right-click menu and inline “Open in OO-shee” then go to that window; ⧉ in the panel opens it once."><Choice value={s.appearance.openIn || 'panel'} options={[['panel', 'A floating panel over the page'], ['window', 'A separate window']]} onChange={set('appearance', 'openIn')} /></Row>
          <Row label="Icon style"><Choice value={s.appearance.style} options={[['orbit', 'Orbit Ring'], ['sun', 'Sun'], ['star', 'Minimal star (still)']]} onChange={set('appearance', 'style')} /></Row>
          <Row label="Colours"><Choice value={s.appearance.colours} options={[['numenor', 'Númenor gold'], ['prism', 'Prism'], ['solar', 'Solar gold'], ['aurora', 'Aurora']]} onChange={set('appearance', 'colours')} /></Row>
          <Row label="Size"><Slider value={s.appearance.size} min={28} max={96} step={2} onChange={set('appearance', 'size')} format={(v) => `${v} px`} /></Row>
          <Row label="Animation speed"><Slider value={s.appearance.speed} min={0.25} max={3} step={0.25} onChange={set('appearance', 'speed')} format={(v) => `${v}×`} /></Row>
          <Row label="Glow"><Slider value={s.appearance.glow} min={0} max={1} step={0.05} onChange={set('appearance', 'glow')} format={(v) => `${Math.round(v * 100)}%`} /></Row>
          <Row label="Opacity"><Slider value={s.appearance.opacity} min={0.2} max={1} step={0.05} onChange={set('appearance', 'opacity')} format={(v) => `${Math.round(v * 100)}%`} /></Row>
          <Row label="Position"><Choice value={s.appearance.position} options={[['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-right', 'Top right'], ['top-left', 'Top left']]} onChange={set('appearance', 'position')} /></Row>
          <Row label="Fade when not in use"><Toggle value={s.appearance.autoHide} onChange={set('appearance', 'autoHide')} /></Row>
          <Row label="Animations" note="Also still when the system asks to reduce motion."><Toggle value={s.appearance.animations} onChange={set('appearance', 'animations')} /></Row>
          <Row label="Show in the LaTeX editor"><Toggle value={s.appearance.inEditor} onChange={set('appearance', 'inEditor')} /></Row>
          <Row label="Show in the PDF window"><Toggle value={s.appearance.inPdf} onChange={set('appearance', 'inPdf')} /></Row>
        </>}

        {section === 'providers' && <>
          <h3>AI Providers</h3>
          <p className="muted">OO-shee uses official APIs, the providers set in Settings → AI &amp; Models, and the command-line tools you are signed in to (Claude Code, Codex). A subscription to a chat product does not by itself give API access: Claude API needs an API key from the Anthropic Console. Two-finger scrolling over the logo next to the ask box steps through this list.</p>
          <Row label="Default provider"><Choice value={s.providers.active} options={[['auto', 'Automatic: the first ready provider below'], ...(providers?.providers || []).map((item) => [item.id, item.label] as [string, string])]} onChange={(value) => ooshee.setActive(value).then((next) => { setProviders(next); void load(); notifySettingsChanged(); })} /></Row>
          <div className="oo-provider-list">
            {(providers?.providers || []).map((item, index, list) => (
              <div key={item.id} className={`oo-provider-row${item.ready ? ' ready' : ''}`}>
                <ProviderBadge id={item.id} label={item.short} />
                <div className="oo-provider-info">
                  <b>{item.label}</b> <span className="muted">{item.external ? 'external' : 'on this Mac'}</span>
                  <small className={item.ready ? 'oo-good' : 'muted'}>{item.blocked ? 'Blocked by local-only mode.' : item.status}</small>
                </div>
                <ProviderTest id={item.id} disabled={!item.ready || item.blocked} />
                <label className="oo-check"><input type="checkbox" checked={!item.hidden} onChange={(event) => patch({ providers: { hidden: event.target.checked ? s.providers.hidden.filter((id: string) => id !== item.id) : [...s.providers.hidden, item.id] } })} /> shown</label>
                <button type="button" className="oo-mini" disabled={index === 0} onClick={() => { const order = list.map((p) => p.id); [order[index - 1], order[index]] = [order[index], order[index - 1]]; void patch({ providers: { order } }); }} aria-label="Move up">↑</button>
                <button type="button" className="oo-mini" disabled={index === list.length - 1} onClick={() => { const order = list.map((p) => p.id); [order[index + 1], order[index]] = [order[index], order[index + 1]]; void patch({ providers: { order } }); }} aria-label="Move down">↓</button>
              </div>
            ))}
          </div>
          <button type="button" className="btn ghost" onClick={() => loadProviders(true)}>Check again</button>
          <h4>Claude API</h4>
          <Row label="API key" note="From console.anthropic.com. Stored in the macOS Keychain."><KeyField saved={s.providers.claudeApi.hasKey} placeholder="sk-ant-…" onSave={(value) => saveKey('claude-api', value)} /></Row>
          <h4>Apple Intelligence, Claude Code, Codex, GPT, Gemini, Ollama</h4>
          <p className="muted">Apple Intelligence needs macOS 26 with Apple Intelligence turned on and Númenor running inside Maziar. Claude Code and Codex are set up in Settings → AI &amp; Models → Inline chat (signing in happens in their own tools). GPT, Gemini, Ollama and the built-in local model use the keys and servers of Settings → AI &amp; Models.</p>
          <h4>Other OpenAI-compatible servers</h4>
          <CustomEndpoints settings={s} onChanged={(next) => { if (next) setProviders(next); void load(); notifySettingsChanged(); }} saveKey={saveKey} />
        </>}

        {section === 'models' && <>
          <h3>AI Models</h3>
          <Row label="Reasoning" note="Fast reads less context; Deep lets Claude API think first (extended thinking)."><Choice value={s.providers.reasoning} options={[['fast', 'Fast'], ['standard', 'Standard'], ['deep', 'Deep']]} onChange={set('providers', 'reasoning')} /></Row>
          {(providers?.providers || []).map((item) => <ModelRow key={item.id} entry={item} onChanged={(next) => setProviders(next)} />)}
        </>}

        {section === 'commands' && <>
          <h3>Commands</h3>
          <p className="muted">Inline commands are LaTeX comments (<code>%%fix: …</code>), so the document always compiles. They run only when you press Enter at the end of the line, the Run shortcut (Settings → Shortcuts) or the ▶ button — never while typing.</p>
          <Row label="Inline commands"><Toggle value={s.commands.enabled} onChange={set('commands', 'enabled')} /></Row>
          <Row label="%%ai: goes to OO-shee" note="Off: the inline chat's agent (Claude Code) answers, as before."><Toggle value={s.commands.routeAi} onChange={set('commands', 'routeAi')} /></Row>
          <Row label="%%?: goes to OO-shee" note="Off: the chatbot of AI & Models answers."><Toggle value={s.commands.routeChat} onChange={set('commands', 'routeChat')} /></Row>
          <Row label="%%gpt: goes to OO-shee" note="Off: Codex answers through the inline chat."><Toggle value={s.commands.routeGpt} onChange={set('commands', 'routeGpt')} /></Row>
          <Row label="LaTeX in an answer" note="Ask = a box with Insert below / Replace / Open in OO-shee."><Choice value={s.commands.insertMode} options={[['ask', 'Ask each time'], ['below', 'Insert below the command'], ['panel', 'Open in OO-shee']]} onChange={set('commands', 'insertMode')} /></Row>
          <h4>Commands that are on</h4>
          <div className="oo-grid">
            {OOSHEE_COMMANDS.map((command) => (
              <label key={command.name} className="oo-check"><input type="checkbox" checked={!s.commands.disabled.includes(command.name)}
                onChange={(event) => patch({ commands: { disabled: event.target.checked ? s.commands.disabled.filter((name: string) => name !== command.name) : [...s.commands.disabled, command.name] } })} />
                <code>%%{command.name}:</code> <span className="muted">{command.detail}</span></label>
            ))}
          </div>
        </>}

        {section === 'autocomplete' && <>
          <h3>Intelligent Autocomplete</h3>
          <Row label="Command menu after %%"><Toggle value={s.autocomplete.commands} onChange={set('autocomplete', 'commands')} /></Row>
          <Row label="Task suggestions after a command"><Toggle value={s.autocomplete.tasks} onChange={set('autocomplete', 'tasks')} /></Row>
          <Row label="Suggestions that fit where the cursor is" note="In an equation, a table, a figure, after a compile error, the current section."><Toggle value={s.autocomplete.contextual} onChange={set('autocomplete', 'contextual')} /></Row>
          <Row label="Ghost text (Tab takes it)"><Toggle value={s.autocomplete.ghost} onChange={set('autocomplete', 'ghost')} /></Row>
          <Row label="Learn from my earlier instructions" note="Kept in this browser only."><Toggle value={s.autocomplete.history} onChange={set('autocomplete', 'history')} /></Row>
          <Row label="Suggestions in OO-shee's ask box"><Toggle value={s.autocomplete.chatBox} onChange={set('autocomplete', 'chatBox')} /></Row>
          <Row label="Delay"><NumberInput value={s.autocomplete.delay} min={0} max={2000} step={20} suffix="ms" onChange={set('autocomplete', 'delay')} /></Row>
          <Row label="Most suggestions"><NumberInput value={s.autocomplete.max} min={3} max={20} onChange={set('autocomplete', 'max')} /></Row>
          <Row label="Suggestions come from" note="Local = Númenor's own lists, instant and private. A model sends the line to the active provider."><Choice value={s.autocomplete.model} options={[['local', 'This computer (lightweight)'], ['remote', 'The active AI provider']]} onChange={set('autocomplete', 'model')} /></Row>
        </>}

        {section === 'rag' && <>
          <h3>Adaptive RAG</h3>
          <p className="muted">For each request OO-shee decides what to look up — nothing, the project, the bibliography, the compiled PDF, the LaTeX documentation, the web or academic databases — and sends the model only the passages it found (hybrid search: BM25, local vectors, exact terms and LaTeX structure, fused). The index is built on this computer and updated file by file.</p>
          <Row label="Retrieval is on"><Toggle value={s.rag.enabled} onChange={set('rag', 'enabled')} /></Row>
          <Row label="Search the project files"><Toggle value={s.rag.project} onChange={set('rag', 'project')} /></Row>
          <Row label="Search the bibliography"><Toggle value={s.rag.bibliography} onChange={set('rag', 'bibliography')} /></Row>
          <Row label="Search the compiled PDF"><Toggle value={s.rag.pdf} onChange={set('rag', 'pdf')} /></Row>
          <Row label="Search the LaTeX documentation"><Toggle value={s.rag.latexDocs} onChange={set('rag', 'latexDocs')} /></Row>
          <Row label="Rerank with the AI model" note="Better order, one more model call per request."><Toggle value={s.rag.rerank} onChange={set('rag', 'rerank')} /></Row>
          <Row label="Most passages per request"><NumberInput value={s.rag.maxChunks} min={2} max={24} onChange={set('rag', 'maxChunks')} /></Row>
          <h4>Dense embeddings (optional)</h4>
          <p className="muted">An OpenAI-compatible /embeddings server (e.g. Ollama at http://127.0.0.1:11434/v1 with nomic-embed-text) adds semantic vectors to the local ones.</p>
          <Row label="Server"><input defaultValue={s.rag.embeddings.endpoint} placeholder="http://127.0.0.1:11434/v1" onBlur={(event) => patch({ rag: { embeddings: { ...s.rag.embeddings, endpoint: event.target.value } } })} /></Row>
          <Row label="Model"><input defaultValue={s.rag.embeddings.model} placeholder="nomic-embed-text" onBlur={(event) => patch({ rag: { embeddings: { ...s.rag.embeddings, model: event.target.value } } })} /></Row>
          <Row label="API key (if the server needs one)"><KeyField saved={s.rag.embeddings.hasKey} placeholder="optional" onSave={(value) => saveKey('embeddings', value)} /></Row>
        </>}

        {section === 'knowledge' && <KnowledgeSection settings={s} patch={patch} />}

        {section === 'web' && <>
          <h3>Web Search</h3>
          <p className="muted">Web search runs only when you turn on “Web” in the ask box (or ask to search). It needs a search API key. Google’s own Custom Search JSON API is closed to new customers and ends on 1 January 2027, so OO-shee offers SerpApi (Google results), Brave Search and Tavily instead.</p>
          <Row label="Web search is available"><Toggle value={s.web.enabled} onChange={set('web', 'enabled')} disabled={s.privacy.localOnly} /></Row>
          <Row label="Search service"><Choice value={s.web.provider} options={[['none', 'None'], ...Object.entries(webLabels).filter(([id]) => id !== 'none')]} onChange={set('web', 'provider')} /></Row>
          <Row label="API key" note="Stored in the macOS Keychain."><KeyField saved={s.web.hasKey} placeholder="key of the search service" onSave={(value) => saveKey('web', value)} /></Row>
          <Row label="Results per search"><NumberInput value={s.web.results} min={3} max={10} onChange={set('web', 'results')} /></Row>
        </>}

        {section === 'academic' && <>
          <h3>Academic Research</h3>
          <p className="muted">%%cite: and “find references for …” search these databases, then fetch every BibTeX entry from doi.org or arXiv — OO-shee never writes BibTeX itself, and lists only papers it found.</p>
          <Row label="Academic search is on"><Toggle value={s.academic.enabled} onChange={set('academic', 'enabled')} disabled={s.privacy.localOnly} /></Row>
          <Row label="arXiv"><Toggle value={s.academic.arxiv} onChange={set('academic', 'arxiv')} /></Row>
          <Row label="Crossref"><Toggle value={s.academic.crossref} onChange={set('academic', 'crossref')} /></Row>
          <Row label="OpenAlex"><Toggle value={s.academic.openalex} onChange={set('academic', 'openalex')} /></Row>
          <Row label="Semantic Scholar"><Toggle value={s.academic.semanticScholar} onChange={set('academic', 'semanticScholar')} /></Row>
          <Row label="PubMed"><Toggle value={s.academic.pubmed} onChange={set('academic', 'pubmed')} /></Row>
          <Row label="CTAN (LaTeX packages)"><Toggle value={s.academic.ctan} onChange={set('academic', 'ctan')} /></Row>
          <Row label="Contact e-mail for Crossref / OpenAlex" note="Optional: their “polite pool” answers faster. Sent only to them."><input type="email" defaultValue={s.academic.mailto} placeholder="optional" onBlur={(event) => patch({ academic: { mailto: event.target.value } })} /></Row>
        </>}

        {section === 'review' && <>
          <h3>Project Review (“Project is Done”)</h3>
          <Row label="Spelling"><Toggle value={s.review.spelling} onChange={set('review', 'spelling')} /></Row>
          <Row label="Grammar"><Toggle value={s.review.grammar} onChange={set('review', 'grammar')} /></Row>
          <Row label="Style, clarity and repetition"><Toggle value={s.review.style} onChange={set('review', 'style')} /></Row>
          <Row label="LaTeX and compilation"><Toggle value={s.review.latex} onChange={set('review', 'latex')} /></Row>
          <Row label="References, citations and the bibliography"><Toggle value={s.review.references} onChange={set('review', 'references')} /></Row>
          <Row label="AI pass over the text" note="Sends passages to the active provider."><Toggle value={s.review.aiPass} onChange={set('review', 'aiPass')} /></Row>
          <Row label="Most files"><NumberInput value={s.review.maxFiles} min={5} max={400} onChange={set('review', 'maxFiles')} /></Row>
          <Row label="Most passages for the AI pass"><NumberInput value={s.review.maxAiChunks} min={0} max={400} onChange={set('review', 'maxAiChunks')} /></Row>
        </>}

        {section === 'permissions' && <>
          <h3>Permissions</h3>
          <p className="muted">What OO-shee may do without asking. Changes to files are always proposals you approve; “Approve” here means the agent also asks before it even prepares them.</p>
          <Row label="Read project files"><Choice value={s.permissions.read} options={[['auto', 'Automatically'], ['approve', 'Ask first']]} onChange={set('permissions', 'read')} /></Row>
          <Row label="Propose edits"><Choice value={s.permissions.edit} options={[['auto', 'Automatically'], ['approve', 'Ask first'], ['off', 'Never']]} onChange={set('permissions', 'edit')} /></Row>
          <Row label="Propose new files"><Choice value={s.permissions.create} options={[['auto', 'Automatically'], ['approve', 'Ask first'], ['off', 'Never']]} onChange={set('permissions', 'create')} /></Row>
          <Row label="Compile"><Choice value={s.permissions.compile} options={[['auto', 'Automatically'], ['approve', 'Ask first'], ['off', 'Never']]} onChange={set('permissions', 'compile')} /></Row>
          <Row label="Search outside this computer" note="Web, academic databases, doi.org, CTAN."><Choice value={s.permissions.external} options={[['auto', 'Automatically'], ['approve', 'Ask first'], ['off', 'Never']]} onChange={set('permissions', 'external')} /></Row>
        </>}

        {section === 'privacy' && <>
          <h3>Privacy and Security</h3>
          <Row label="Local only" note="Only Apple Intelligence, Ollama, the built-in model and servers on this computer; no web or academic search."><Toggle value={s.privacy.localOnly} onChange={set('privacy', 'localOnly')} /></Row>
          <Row label="Say what was sent to an external provider"><Toggle value={s.privacy.disclose} onChange={set('privacy', 'disclose')} /></Row>
          <Row label="Most context sent per request" note="OO-shee sends the smallest part of the project that answers the request, never more than this."><NumberInput value={s.privacy.maxContextChars} min={2000} max={200000} step={1000} suffix="characters" onChange={set('privacy', 'maxContextChars')} /></Row>
          <Row label="Prompt-injection guard" note="Text from files, PDFs and web pages is marked as data, and instruction-like lines in it are removed."><Toggle value={s.privacy.injectionGuard} onChange={set('privacy', 'injectionGuard')} /></Row>
          <p className="muted">API keys are kept in the macOS Keychain. Conversations, checkpoints and review reports stay on this computer (Númenor's state folder), not in the project folder.</p>
        </>}

        {section === 'advanced' && <>
          <h3>Advanced</h3>
          <Row label="Longest answer"><NumberInput value={s.advanced.maxTokens} min={256} max={32000} step={256} suffix="tokens" onChange={set('advanced', 'maxTokens')} /></Row>
          <Row label="Daily token limit" note={`0 = no limit. Today: ${usage?.total?.toLocaleString() ?? 0} tokens.`}><NumberInput value={s.advanced.dailyTokenLimit} min={0} max={100000000} step={10000} onChange={set('advanced', 'dailyTokenLimit')} /></Row>
          <Row label="Time limit per answer"><NumberInput value={s.advanced.timeoutSec} min={20} max={1800} step={10} suffix="s" onChange={set('advanced', 'timeoutSec')} /></Row>
          <Row label="Temperature"><Slider value={s.advanced.temperature} min={0} max={1} step={0.05} onChange={set('advanced', 'temperature')} /></Row>
          <Row label="Most agent steps"><NumberInput value={s.advanced.agentSteps} min={2} max={40} onChange={set('advanced', 'agentSteps')} /></Row>
          <Row label="Retries after a provider error"><NumberInput value={s.advanced.retries} min={0} max={5} onChange={set('advanced', 'retries')} /></Row>
        </>}
      </div>
    </div>
  );
}

function ProviderTest({ id, disabled }: { id: string; disabled: boolean }) {
  const [state, setState] = useState<{ busy: boolean; text: string; ok?: boolean }>({ busy: false, text: '' });
  return (
    <span className="oo-test">
      <button type="button" className="oo-mini" disabled={disabled || state.busy} onClick={async () => {
        setState({ busy: true, text: 'Testing…' });
        try {
          const result = await ooshee.test(id);
          setState({ busy: false, ok: true, text: `OK in ${result.seconds} s` });
        } catch (err) { setState({ busy: false, ok: false, text: err instanceof Error ? err.message : String(err) }); }
      }}>Test</button>
      {state.text && <small className={state.ok ? 'oo-good' : state.ok === false ? 'oo-bad' : 'muted'} title={state.text}>{state.text.slice(0, 60)}</small>}
    </span>
  );
}

function ModelRow({ entry, onChanged }: { entry: ProvidersInfo['providers'][number]; onChanged: (next: ProvidersInfo) => void }) {
  const [models, setModels] = useState<{ id: string; name?: string }[] | null>(null);
  const [error, setError] = useState('');
  const [custom, setCustom] = useState('');
  const fetchable = ['claude', 'codex', 'claude-api'].includes(entry.id) || entry.id.startsWith('custom:');
  return (
    <Row label={entry.label} note={entry.ready ? `Now: ${entry.model || 'default'}` : entry.status}>
      {fetchable ? (
        <span className="oo-model">
          {models ? (
            <select value="" onChange={(event) => { if (event.target.value) void ooshee.setModel(entry.id, event.target.value).then(onChanged).catch((err) => setError(String(err.message || err))); }}>
              <option value="">Choose a model…</option>
              {models.map((model) => <option key={model.id} value={model.id}>{model.name || model.id}</option>)}
            </select>
          ) : (
            <button type="button" className="oo-mini" disabled={!entry.ready} onClick={() => ooshee.models(entry.id).then((data) => setModels(data.models)).catch((err) => setError(String(err.message || err)))}>List models</button>
          )}
          {entry.id === 'claude-api' && (
            <span className="oo-key"><input value={custom} placeholder="or a model id, e.g. claude-sonnet-5-6" onChange={(event) => setCustom(event.target.value)} />
              <button type="button" className="oo-mini" disabled={!custom.trim()} onClick={() => ooshee.setModel(entry.id, custom.trim()).then(onChanged).catch((err) => setError(String(err.message || err)))}>Use</button></span>
          )}
          {error && <small className="oo-bad">{error}</small>}
        </span>
      ) : <span className="muted">{['openai', 'gemini', 'ollama', 'local', 'gemini-cli'].includes(entry.id) ? 'Chosen in Settings → AI & Models.' : entry.id === 'apple' ? 'The on-device model (fixed).' : ''}</span>}
    </Row>
  );
}

function CustomEndpoints({ settings, onChanged, saveKey }: { settings: Settings; onChanged: (next?: ProvidersInfo) => void; saveKey: (name: string, value: string) => Promise<void> }) {
  const [draft, setDraft] = useState({ name: '', endpoint: '', model: '', kind: 'lmstudio' });
  const [error, setError] = useState('');
  const kinds: [string, string][] = [['lmstudio', 'LM Studio'], ['llamacpp', 'llama.cpp server'], ['mlx', 'MLX (mlx_lm.server)'], ['vllm', 'vLLM'], ['openai-compatible', 'Other OpenAI-compatible']];
  const examples: Record<string, string> = { lmstudio: 'http://127.0.0.1:1234/v1', llamacpp: 'http://127.0.0.1:8080/v1', mlx: 'http://127.0.0.1:8080/v1', vllm: 'http://127.0.0.1:8000/v1', 'openai-compatible': 'https://…/v1' };
  return (
    <div className="oo-custom">
      {settings.providers.custom.map((item: any) => (
        <div key={item.id} className="oo-custom-row">
          <b>{item.name}</b> <span className="muted">{item.endpoint} · {item.model || 'no model set'}</span>
          <KeyField saved={item.hasKey} placeholder="API key (if needed)" onSave={(value) => saveKey(`custom:${item.id}`, value)} />
          <button type="button" className="oo-mini" onClick={() => { if (window.confirm(`Remove ${item.name}?`)) void ooshee.custom('remove', { id: item.id }).then(onChanged); }}>Remove</button>
        </div>
      ))}
      <div className="oo-custom-add">
        <select value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value })}>{kinds.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <input placeholder="Name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        <input placeholder={examples[draft.kind]} value={draft.endpoint} onChange={(event) => setDraft({ ...draft, endpoint: event.target.value })} />
        <input placeholder="Model id" value={draft.model} onChange={(event) => setDraft({ ...draft, model: event.target.value })} />
        <button type="button" className="btn ghost" disabled={!draft.endpoint.trim()} onClick={async () => {
          setError('');
          try { onChanged(await ooshee.custom('add', { ...draft, name: draft.name || kinds.find(([v]) => v === draft.kind)?.[1] })); setDraft({ name: '', endpoint: '', model: '', kind: draft.kind }); }
          catch (err) { setError(err instanceof Error ? err.message : String(err)); }
        }}>Add</button>
      </div>
      {error && <div className="oo-error">{error}</div>}
    </div>
  );
}

function KnowledgeSection({ settings, patch }: { settings: Settings; patch: (part: Settings) => Promise<void> }) {
  const [sources, setSources] = useState<any[]>([]);
  const [busy, setBusy] = useState('');
  const [draft, setDraft] = useState({ title: '', url: '', topic: 'other', license: '' });
  const [error, setError] = useState('');
  const load = useCallback(() => ooshee.knowledge().then((data) => setSources(data.sources)).catch(() => {}), []);
  useEffect(() => { void load(); }, [load, settings.knowledge.sources.length]);
  const run = async (action: 'refresh' | 'remove', id: string) => {
    setBusy(id); setError('');
    try { await ooshee.knowledgeAction(action, id); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(''); void load(); }
  };
  return <>
    <h3>Knowledge Base</h3>
    <p className="muted">LaTeX documentation OO-shee searches before writing LaTeX, kept on this computer with its source and licence. Pages are fetched only if the site’s robots.txt allows it, and every answer links back to the original.</p>
    <Row label="Use the knowledge base"><Toggle value={settings.knowledge.enabled} onChange={(value) => patch({ knowledge: { enabled: value } })} /></Row>
    <div className="oo-kb">
      {sources.map((source) => (
        <div key={source.id} className="oo-kb-row">
          <label className="oo-check"><input type="checkbox" checked={source.enabled} onChange={(event) => patch({ knowledge: { sources: settings.knowledge.sources.map((item: any) => item.id === source.id ? { ...item, enabled: event.target.checked } : item) } })} /></label>
          <div className="oo-kb-info">
            <a href={source.url} target="_blank" rel="noreferrer noopener"><b>{source.title}</b></a>
            <small className="muted">{source.license}</small>
            <small className={source.lastError ? 'oo-bad' : 'muted'}>{source.lastError || (source.downloaded ? `${source.sections} sections · ${Math.round(source.chars / 1000)}k characters · ${new Date(source.fetchedAt).toLocaleDateString()}` : 'Not downloaded yet')}</small>
          </div>
          <button type="button" className="oo-mini" disabled={busy !== ''} onClick={() => run('refresh', source.id)}>{busy === source.id ? 'Fetching…' : source.downloaded ? 'Refresh' : 'Download'}</button>
          {source.downloaded && <button type="button" className="oo-mini" disabled={busy !== ''} onClick={() => run('remove', source.id)}>Delete copy</button>}
          {!['wikibooks-math', 'overleaf-30min'].includes(source.id) && <button type="button" className="oo-mini" onClick={() => patch({ knowledge: { sources: settings.knowledge.sources.filter((item: any) => item.id !== source.id) } })}>Remove</button>}
        </div>
      ))}
    </div>
    <h4>Add a source</h4>
    <div className="oo-custom-add">
      <input placeholder="Title (e.g. CTAN — booktabs documentation)" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
      <input placeholder="https://… (HTML page or PDF)" value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} />
      <select value={draft.topic} onChange={(event) => setDraft({ ...draft, topic: event.target.value })}>
        <option value="math">Mathematics</option><option value="general">General LaTeX</option><option value="package">A package</option><option value="other">Other</option>
      </select>
      <input placeholder="Licence (as the site states it)" value={draft.license} onChange={(event) => setDraft({ ...draft, license: event.target.value })} />
      <button type="button" className="btn ghost" disabled={!draft.url.trim() || !draft.title.trim()} onClick={async () => {
        const id = draft.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'source';
        if (settings.knowledge.sources.some((item: any) => item.id === id)) { setError('A source with that name exists.'); return; }
        await patch({ knowledge: { sources: [...settings.knowledge.sources, { id, title: draft.title, url: draft.url, topic: draft.topic, license: draft.license, enabled: true }] } });
        setDraft({ title: '', url: '', topic: 'other', license: '' });
      }}>Add</button>
    </div>
    {error && <div className="oo-error">{error}</div>}
  </>;
}
