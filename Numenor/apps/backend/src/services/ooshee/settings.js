// OO-shee settings (Settings → OO-shee). One JSON file per computer, next to the other AI settings
// (services/ai/storage.js aiDirectory), never inside a project. Secrets are not stored here: API keys live in the
// macOS Keychain (credentials.js); this file only records that a key was saved (`hasKey`).
//
// Every section has defaults; a stored file missing a field (an older version) gets the default for it, and a value of
// the wrong type or outside its range is replaced by the default, so a hand-edited file can't break the assistant.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { aiDirectory, atomicJSON } from '../ai/storage.js';

const FILE = path.join(aiDirectory, 'ooshee-settings.json');

export const MODES = ['auto', 'general', 'academic', 'latex', 'math', 'research', 'citation', 'proofreader', 'reviewer', 'compile', 'agent'];
export const ICON_STYLES = ['orbit', 'sun', 'star'];
export const POSITIONS = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];
/** Where OO-shee opens: a floating panel over the page, or its own window. */
export const OPEN_IN = ['panel', 'window'];
export const WEB_PROVIDERS = ['none', 'serpapi', 'brave', 'tavily'];
const PERMISSION = ['auto', 'approve', 'off'];

export const DEFAULT_KNOWLEDGE_SOURCES = [
  { id: 'wikibooks-math', title: 'Wikibooks — LaTeX/Mathematics', url: 'https://en.wikibooks.org/wiki/LaTeX/Mathematics', topic: 'math',
    license: 'CC BY-SA 4.0 (Wikibooks contributors)', enabled: true },
  { id: 'overleaf-30min', title: 'Overleaf — Learn LaTeX in 30 minutes', url: 'https://www.overleaf.com/learn/latex/Learn_LaTeX_in_30_minutes', topic: 'general',
    license: '© Overleaf — fetched for personal reference, shown with a link to the original', enabled: true }
];

export const DEFAULTS = {
  general: { enabled: true, mode: 'auto', autoMode: true, answerLanguage: '', showSources: true, confirmProjectDone: true },
  appearance: {
    style: 'orbit', size: 46, speed: 1, glow: 0.8, opacity: 1, position: 'bottom-right', autoHide: false,
    animations: true, inEditor: true, inPdf: true, colours: 'numenor', openIn: 'panel'
  },
  providers: {
    // The order the provider wheel shows them in (two-finger scroll over the logo steps through it).
    order: ['apple', 'claude', 'codex', 'claude-api', 'openai', 'gemini', 'ollama', 'local', 'gemini-cli'],
    // 'auto' = the first provider in `order` that is ready on this computer.
    active: 'auto',
    hidden: [],
    claudeApi: { model: 'claude-sonnet-5-6', hasKey: false },
    custom: [],
    reasoning: 'standard'
  },
  commands: { enabled: true, routeAi: true, routeChat: true, routeGpt: true, insertMode: 'ask', disabled: [] },
  autocomplete: {
    commands: true, tasks: true, contextual: true, ghost: true, history: true, chatBox: true,
    delay: 120, max: 8, model: 'local'
  },
  rag: {
    enabled: true, project: true, bibliography: true, pdf: true, latexDocs: true, rerank: false, maxChunks: 8,
    embeddings: { endpoint: '', model: '', hasKey: false }
  },
  knowledge: { enabled: true, sources: DEFAULT_KNOWLEDGE_SOURCES },
  web: { enabled: false, provider: 'none', hasKey: false, results: 6 },
  academic: { enabled: true, arxiv: true, crossref: true, openalex: true, semanticScholar: true, pubmed: false, ctan: true, mailto: '' },
  review: { spelling: true, grammar: true, style: true, latex: true, references: true, aiPass: true, maxFiles: 80, maxAiChunks: 40 },
  permissions: { read: 'auto', edit: 'approve', create: 'approve', compile: 'auto', external: 'auto' },
  privacy: { localOnly: false, disclose: true, maxContextChars: 24000, injectionGuard: true },
  advanced: { maxTokens: 4096, dailyTokenLimit: 0, timeoutSec: 300, temperature: 0.3, agentSteps: 10, retries: 2 }
};

const clamp = (value, min, max, fallback) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
const oneOf = (value, list, fallback) => (list.includes(value) ? value : fallback);
const str = (value, fallback, max = 400) => (typeof value === 'string' ? value.trim().slice(0, max) : fallback);
const id = (value) => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,40}$/.test(value);

function cleanUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    return url.href.replace(/\/+$/, '');
  } catch { return ''; }
}

/** Fills in defaults and drops anything malformed. */
export function normalize(input = {}) {
  const d = DEFAULTS;
  const g = input.general || {};
  const a = input.appearance || {};
  const p = input.providers || {};
  const c = input.commands || {};
  const ac = input.autocomplete || {};
  const r = input.rag || {};
  const k = input.knowledge || {};
  const w = input.web || {};
  const ar = input.academic || {};
  const rv = input.review || {};
  const pm = input.permissions || {};
  const pv = input.privacy || {};
  const ad = input.advanced || {};
  const custom = Array.isArray(p.custom) ? p.custom.filter((item) => id(item?.id) && cleanUrl(item.endpoint)).slice(0, 12).map((item) => ({
    id: item.id, name: str(item.name, item.id, 60) || item.id, endpoint: cleanUrl(item.endpoint), model: str(item.model, '', 200),
    kind: oneOf(item.kind, ['lmstudio', 'llamacpp', 'mlx', 'vllm', 'openai-compatible'], 'openai-compatible'), hasKey: bool(item.hasKey, false)
  })) : [];
  const knownProviders = [...d.providers.order, ...custom.map((item) => `custom:${item.id}`)];
  const order = Array.isArray(p.order) ? p.order.filter((item) => knownProviders.includes(item)) : [];
  for (const item of knownProviders) if (!order.includes(item)) order.push(item);
  const sources = Array.isArray(k.sources) ? k.sources.filter((item) => id(item?.id) && cleanUrl(item.url)).slice(0, 40).map((item) => ({
    id: item.id, title: str(item.title, item.id, 160) || item.id, url: cleanUrl(item.url),
    topic: oneOf(item.topic, ['math', 'general', 'package', 'other'], 'other'), license: str(item.license, '', 200), enabled: bool(item.enabled, true)
  })) : d.knowledge.sources;
  // The two primary sources are always listed (they can be turned off, not removed).
  for (const source of DEFAULT_KNOWLEDGE_SOURCES) if (!sources.some((item) => item.id === source.id)) sources.unshift({ ...source });
  return {
    general: {
      enabled: bool(g.enabled, d.general.enabled), mode: oneOf(g.mode, MODES, d.general.mode), autoMode: bool(g.autoMode, d.general.autoMode),
      answerLanguage: str(g.answerLanguage, '', 40), showSources: bool(g.showSources, true), confirmProjectDone: bool(g.confirmProjectDone, true)
    },
    appearance: {
      style: oneOf(a.style, ICON_STYLES, d.appearance.style), size: clamp(a.size, 28, 96, d.appearance.size),
      speed: clamp(a.speed, 0.25, 3, d.appearance.speed), glow: clamp(a.glow, 0, 1, d.appearance.glow),
      opacity: clamp(a.opacity, 0.2, 1, d.appearance.opacity), position: oneOf(a.position, POSITIONS, d.appearance.position),
      autoHide: bool(a.autoHide, false), animations: bool(a.animations, true), inEditor: bool(a.inEditor, true), inPdf: bool(a.inPdf, true),
      openIn: oneOf(a.openIn, OPEN_IN, d.appearance.openIn),
      colours: oneOf(a.colours, ['numenor', 'prism', 'solar', 'aurora'], 'numenor')
    },
    providers: {
      order, active: p.active === 'auto' || knownProviders.includes(p.active) ? p.active : d.providers.active,
      hidden: Array.isArray(p.hidden) ? p.hidden.filter((item) => knownProviders.includes(item)) : [],
      claudeApi: { model: str(p.claudeApi?.model, d.providers.claudeApi.model, 120) || d.providers.claudeApi.model, hasKey: bool(p.claudeApi?.hasKey, false) },
      custom, reasoning: oneOf(p.reasoning, ['fast', 'standard', 'deep'], 'standard')
    },
    commands: {
      enabled: bool(c.enabled, true), routeAi: bool(c.routeAi, true), routeChat: bool(c.routeChat, true), routeGpt: bool(c.routeGpt, true),
      insertMode: oneOf(c.insertMode, ['ask', 'below', 'panel'], 'ask'),
      disabled: Array.isArray(c.disabled) ? c.disabled.filter((item) => typeof item === 'string' && /^[a-z?]{1,12}$/.test(item)).slice(0, 40) : []
    },
    autocomplete: {
      commands: bool(ac.commands, true), tasks: bool(ac.tasks, true), contextual: bool(ac.contextual, true), ghost: bool(ac.ghost, true),
      history: bool(ac.history, true), chatBox: bool(ac.chatBox, true), delay: clamp(ac.delay, 0, 2000, 120), max: clamp(ac.max, 3, 20, 8),
      model: oneOf(ac.model, ['local', 'remote'], 'local')
    },
    rag: {
      enabled: bool(r.enabled, true), project: bool(r.project, true), bibliography: bool(r.bibliography, true), pdf: bool(r.pdf, true),
      latexDocs: bool(r.latexDocs, true), rerank: bool(r.rerank, false), maxChunks: clamp(r.maxChunks, 2, 24, 8),
      embeddings: { endpoint: cleanUrl(r.embeddings?.endpoint), model: str(r.embeddings?.model, '', 200), hasKey: bool(r.embeddings?.hasKey, false) }
    },
    knowledge: { enabled: bool(k.enabled, true), sources },
    web: { enabled: bool(w.enabled, false), provider: oneOf(w.provider, WEB_PROVIDERS, 'none'), hasKey: bool(w.hasKey, false), results: clamp(w.results, 3, 10, 6) },
    academic: {
      enabled: bool(ar.enabled, true), arxiv: bool(ar.arxiv, true), crossref: bool(ar.crossref, true), openalex: bool(ar.openalex, true),
      semanticScholar: bool(ar.semanticScholar, true), pubmed: bool(ar.pubmed, false), ctan: bool(ar.ctan, true),
      mailto: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(ar.mailto, '', 200)) ? str(ar.mailto, '', 200) : ''
    },
    review: {
      spelling: bool(rv.spelling, true), grammar: bool(rv.grammar, true), style: bool(rv.style, true), latex: bool(rv.latex, true),
      references: bool(rv.references, true), aiPass: bool(rv.aiPass, true), maxFiles: clamp(rv.maxFiles, 5, 400, 80), maxAiChunks: clamp(rv.maxAiChunks, 0, 400, 40)
    },
    permissions: {
      read: oneOf(pm.read, ['auto', 'approve'], 'auto'), edit: oneOf(pm.edit, PERMISSION, 'approve'), create: oneOf(pm.create, PERMISSION, 'approve'),
      compile: oneOf(pm.compile, PERMISSION, 'auto'), external: oneOf(pm.external, PERMISSION, 'auto')
    },
    privacy: {
      localOnly: bool(pv.localOnly, false), disclose: bool(pv.disclose, true), maxContextChars: clamp(pv.maxContextChars, 2000, 200000, 24000),
      injectionGuard: bool(pv.injectionGuard, true)
    },
    advanced: {
      maxTokens: clamp(ad.maxTokens, 256, 32000, 4096), dailyTokenLimit: clamp(ad.dailyTokenLimit, 0, 100_000_000, 0),
      timeoutSec: clamp(ad.timeoutSec, 20, 1800, 300), temperature: clamp(ad.temperature, 0, 1.5, 0.3), agentSteps: clamp(ad.agentSteps, 1, 30, 10),
      retries: clamp(ad.retries, 0, 5, 2)
    }
  };
}

let loaded;
export async function getSettings() {
  loaded ??= fs.readFile(FILE, 'utf8').then((text) => normalize(JSON.parse(text))).catch(() => normalize({}));
  return loaded;
}

/** Saves a partial change: `{ section: { field: value } }` merged into the current settings. */
export async function updateSettings(patch = {}) {
  const current = await getSettings();
  const next = { ...current };
  for (const [section, value] of Object.entries(patch || {})) {
    if (!Object.hasOwn(DEFAULTS, section) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    next[section] = { ...current[section], ...value };
  }
  const clean = normalize(next);
  await fs.mkdir(aiDirectory, { recursive: true, mode: 0o700 });
  await atomicJSON(FILE, clean);
  loaded = Promise.resolve(clean);
  return clean;
}

/** Internal: flips a stored `hasKey` flag after the key itself was written to (or removed from) the Keychain. */
export async function markKey(section, field, value) {
  const current = await getSettings();
  if (section === 'providers.claudeApi') return updateSettings({ providers: { claudeApi: { ...current.providers.claudeApi, hasKey: value } } });
  if (section === 'rag.embeddings') return updateSettings({ rag: { embeddings: { ...current.rag.embeddings, hasKey: value } } });
  if (section === 'web') return updateSettings({ web: { hasKey: value } });
  if (section === 'providers.custom') {
    return updateSettings({ providers: { custom: current.providers.custom.map((item) => item.id === field ? { ...item, hasKey: value } : item) } });
  }
  return current;
}
