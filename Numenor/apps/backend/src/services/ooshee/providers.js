// OO-shee's providers: one adapter per way of reaching a model, all answering the same call
//   complete({ messages, maxTokens, temperature, reasoning }, signal) → { text, usage, provider, model }
// so the router, agent and review never care which one is active. Adding a provider = adding an adapter here.
//
//   apple       Apple Foundation Models on this Mac (macOS 26+, Apple Intelligence on) through the NumenorAI helper
//   claude      Claude Code (the `claude` CLI), signed in with the user's own Claude account
//   codex       OpenAI Codex (the `codex` CLI), signed in with the user's own ChatGPT account
//   claude-api  The Claude API (Messages API) with an API key from console.anthropic.com, kept in the Keychain
//   openai      An OpenAI-compatible endpoint set up in AI & Models (OpenAI GPT models or any compatible server)
//   gemini      Google Gemini API (AI & Models)          ollama   Ollama (AI & Models)
//   local       The built-in llama.cpp model (AI & Models)   gemini-cli   the Gemini CLI
//   custom:<id> Extra OpenAI-compatible endpoints added in Settings → OO-shee → AI Providers: LM Studio,
//               llama.cpp server, MLX (mlx_lm.server), vLLM …
//
// Subscriptions are not API access: Claude Code and Codex run as the user's own signed-in tools (the way their makers
// support), and the Claude API needs its own key. Nothing here assumes more access than the user set up.
import { getAIStatus, checkApple, providerCompletion } from '../ai/providers.js';
import { cliProviders, getInlineChatStatus, setInlineChatSettings } from '../ai/inlineChat.js';
import { readKey } from './credentials.js';
import { getSettings } from './settings.js';
import { addUsage, checkBudget } from './usage.js';

export const PROVIDER_INFO = {
  apple: { label: 'Apple Intelligence', short: 'Apple', kind: 'apple', external: false, tools: false, images: false },
  claude: { label: 'Claude (Claude Code)', short: 'Claude', kind: 'cli', external: true, tools: false, images: true },
  codex: { label: 'OpenAI Codex', short: 'Codex', kind: 'cli', external: true, tools: false, images: true },
  'claude-api': { label: 'Claude API', short: 'Claude API', kind: 'api', external: true, tools: false, images: true },
  openai: { label: 'OpenAI GPT / compatible', short: 'GPT', kind: 'numenor', external: true, tools: true, images: true },
  gemini: { label: 'Google Gemini', short: 'Gemini', kind: 'numenor', external: true, tools: true, images: true },
  ollama: { label: 'Ollama', short: 'Ollama', kind: 'numenor', external: false, tools: true, images: true },
  local: { label: 'Built-in local model', short: 'Local', kind: 'numenor', external: false, tools: false, images: false },
  'gemini-cli': { label: 'Gemini CLI', short: 'Gemini CLI', kind: 'cli', external: true, tools: false, images: true }
};
const CUSTOM_KINDS = { lmstudio: 'LM Studio', llamacpp: 'llama.cpp server', mlx: 'MLX (mlx_lm.server)', vllm: 'vLLM', 'openai-compatible': 'OpenAI-compatible' };
const ANTHROPIC = 'https://api.anthropic.com/v1';

const isLoopback = (endpoint) => {
  try { return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(endpoint).hostname); } catch { return false; }
};

// The AI & Models providers share one request slot (services/ai/providers.js refuses a second request while one runs).
// OO-shee queues its own calls to them instead of failing when, say, autocomplete and a chat answer overlap.
let slot = Promise.resolve();
function queued(task) {
  const run = slot.then(task, task);
  slot = run.catch(() => {});
  return run;
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Cancelled.')); }, { once: true });
});
const retryable = (error) => /HTTP (429|500|502|503|504|529)|overloaded|rate.?limit|ECONNRESET|socket hang up/i.test(error?.message || '');

/** Calls `fn` again after 1.5 s, 3 s … when the provider says it is busy or rate-limited. */
async function withRetries(fn, retries, signal) {
  for (let attempt = 0; ; attempt++) {
    try { return await fn(); }
    catch (error) {
      if (signal?.aborted || attempt >= retries || !retryable(error)) throw error;
      await sleep(1500 * 2 ** attempt, signal);
    }
  }
}

function custom(settings, id) {
  return settings.providers.custom.find((item) => `custom:${item.id}` === id);
}

/** Every provider with its state on this computer: for the wheel and Settings → OO-shee → AI Providers. */
export async function listProviders({ refresh = false } = {}) {
  const settings = await getSettings();
  const [ai, cli] = await Promise.all([getAIStatus().catch(() => null), getInlineChatStatus({ refresh }).catch(() => null)]);
  let apple = ai?.apple || '';
  if (refresh || /^Check/.test(apple)) apple = await checkApple().catch((error) => error.message);
  const cliState = (key, tool) => {
    const state = cli?.[key];
    const enabled = cli?.enabled?.[key] !== false;
    if (!state?.installed) return { ready: false, status: `${tool} is not installed on this computer.` };
    if (!state.signedIn && !state.signInUnknown) return { ready: false, status: `${tool} is installed but not signed in.` };
    if (!enabled) return { ready: false, status: `${tool} is turned off in Settings → Inline chat (use Set up).` };
    return { ready: true, status: state.detail || 'Ready.' };
  };
  const list = [];
  for (const id of settings.providers.order) {
    const info = PROVIDER_INFO[id];
    let entry;
    if (info) {
      entry = { id, ...info, model: '', ready: false, status: '' };
      if (id === 'apple') Object.assign(entry, { ready: apple === 'available', status: apple === 'available' ? 'Available on this Mac.' : apple, model: 'Apple on-device model' });
      if (id === 'claude') Object.assign(entry, cliState('claude', 'Claude Code'), { model: cli?.claudeModel || 'default' });
      if (id === 'codex') Object.assign(entry, cliState('codex', 'Codex'), { model: cli?.codexModel || 'default' });
      if (id === 'gemini-cli') Object.assign(entry, cliState('gemini', 'Gemini CLI'), { model: cli?.geminiModel || 'default' });
      if (id === 'claude-api') {
        const { model, hasKey } = settings.providers.claudeApi;
        Object.assign(entry, { ready: hasKey, model, status: hasKey ? 'API key saved in the Keychain.' : 'Add a Claude API key (console.anthropic.com) in Settings → OO-shee → AI Providers.' });
      }
      if (['openai', 'gemini', 'ollama'].includes(id)) {
        const remote = ai?.remote?.[id];
        Object.assign(entry, {
          ready: Boolean(remote?.model), model: remote?.model || '',
          status: remote?.model ? `Set up in AI & Models (${remote.endpoint || 'Gemini API'}).` : 'Set it up in Settings → AI & Models first.',
          external: id === 'ollama' ? !isLoopback(remote?.endpoint || 'http://127.0.0.1') : info.external
        });
      }
      if (id === 'local') {
        const installed = ai?.catalog?.find((model) => model.id === ai?.local && model.installed);
        Object.assign(entry, { ready: Boolean(installed), model: installed?.name || '', status: installed ? 'Installed on this Mac.' : 'Install a local model in Settings → AI & Models.' });
      }
    } else {
      const item = custom(settings, id);
      if (!item) continue;
      entry = {
        id, label: item.name, short: item.name, kind: 'custom', customKind: item.kind, kindLabel: CUSTOM_KINDS[item.kind],
        external: !isLoopback(item.endpoint), tools: false, images: false, model: item.model, endpoint: item.endpoint,
        ready: Boolean(item.model), status: item.model ? `${CUSTOM_KINDS[item.kind]} at ${item.endpoint}` : 'Choose a model.'
      };
    }
    entry.hidden = settings.providers.hidden.includes(id);
    entry.blocked = settings.privacy.localOnly && entry.external;
    if (entry.blocked) entry.status = `Local-only mode is on: ${entry.short} would send text off this computer.`;
    list.push(entry);
  }
  return { providers: list, active: settings.providers.active, resolved: resolveActive(settings, list), localOnly: settings.privacy.localOnly };
}

function resolveActive(settings, list) {
  const usable = (entry) => entry && entry.ready && !entry.blocked;
  const chosen = list.find((entry) => entry.id === settings.providers.active);
  if (usable(chosen)) return chosen.id;
  return list.find((entry) => usable(entry) && !entry.hidden)?.id || '';
}

/** Which provider answers: the requested one, else the active one, else the first ready one. Throws a helpful error. */
export async function pickProvider(requested) {
  const { providers, active, resolved } = await listProviders();
  const id = requested && requested !== 'auto' ? requested : resolved || active;
  const entry = providers.find((item) => item.id === id);
  if (!entry) throw new Error('No AI provider is ready. Set one up in Settings → OO-shee → AI Providers.');
  if (entry.blocked) throw new Error(entry.status);
  if (!entry.ready) throw new Error(`${entry.label}: ${entry.status}`);
  return entry;
}

const flatten = (content) => Array.isArray(content)
  ? content.map((part) => (part?.type === 'text' ? part.text : part?.type === 'image_url' ? '[image]' : '')).join('\n')
  : String(content ?? '');

function estimateTokens(messages, text) {
  const chars = messages.reduce((sum, message) => sum + flatten(message.content).length, 0) + String(text || '').length;
  return Math.ceil(chars / 4);
}

/** The Claude API (Messages API). Images become base64 image blocks; system messages become the system prompt. */
async function claudeApi(settings, { messages, maxTokens, temperature, reasoning }, signal) {
  const key = await readKey('claude-api', signal);
  if (!key) throw new Error('Add a Claude API key in Settings → OO-shee → AI Providers.');
  const system = messages.filter((message) => message.role === 'system').map((message) => flatten(message.content)).join('\n\n');
  const turns = [];
  for (const message of messages) {
    if (message.role === 'system') continue;
    const role = message.role === 'assistant' ? 'assistant' : 'user';
    const parts = Array.isArray(message.content) ? message.content : [{ type: 'text', text: String(message.content ?? '') }];
    const blocks = [];
    for (const part of parts) {
      if (part?.type === 'text' && part.text) blocks.push({ type: 'text', text: part.text });
      const match = part?.type === 'image_url' && String(part.image_url?.url || '').match(/^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/);
      if (match) blocks.push({ type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } });
    }
    if (!blocks.length) continue;
    const last = turns[turns.length - 1];
    if (last?.role === role) last.content.push(...blocks);
    else turns.push({ role, content: blocks });
  }
  if (turns[0]?.role !== 'user') turns.unshift({ role: 'user', content: [{ type: 'text', text: '(continue)' }] });
  const body = { model: settings.providers.claudeApi.model, max_tokens: maxTokens, messages: turns, ...(system ? { system } : {}) };
  const deep = reasoning === 'deep';
  if (deep) body.thinking = { type: 'enabled', budget_tokens: Math.max(1024, Math.min(16000, Math.floor(maxTokens / 2))) };
  else body.temperature = temperature;
  const send = async (payload) => {
    const response = await fetch(`${ANTHROPIC}/messages`, {
      method: 'POST', signal, redirect: 'error',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Claude API returned HTTP ${response.status}: ${data?.error?.message || 'no details'}`);
    return data;
  };
  let data;
  try { data = await send(body); }
  catch (error) {
    // A model without extended thinking: ask again without it rather than failing.
    if (!deep || !/HTTP 400/.test(error.message)) throw error;
    const { thinking, ...plain } = body;
    data = await send({ ...plain, temperature });
  }
  const text = (data.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('');
  return { text, usage: { input: data.usage?.input_tokens || 0, output: data.usage?.output_tokens || 0 }, model: data.model || body.model };
}

/** An extra OpenAI-compatible endpoint (LM Studio, llama.cpp server, MLX, vLLM …). */
async function customEndpoint(item, { messages, maxTokens, temperature }, signal) {
  const key = item.hasKey ? await readKey(`custom:${item.id}`, signal) : '';
  const base = /\/v\d+$/.test(item.endpoint) ? item.endpoint : `${item.endpoint}/v1`;
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST', signal, redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model: item.model, messages: messages.map((message) => ({ role: message.role, content: flatten(message.content) })), max_tokens: maxTokens, temperature, stream: false })
  }).catch((error) => { throw new Error(`Could not reach ${item.name} at ${item.endpoint}: ${error.message}`); });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${item.name} returned HTTP ${response.status}: ${data?.error?.message || data?.error || 'no details'}`);
  const text = data.choices?.[0]?.message?.content;
  if (typeof text !== 'string') throw new Error(`${item.name} did not return text.`);
  return { text, usage: { input: data.usage?.prompt_tokens || 0, output: data.usage?.completion_tokens || 0 }, model: data.model || item.model };
}

/**
 * One completion with OO-shee's provider (or `provider`). Applies local-only mode, the daily token limit, retries for
 * rate limits, and the timeout from Settings → OO-shee → Advanced. Returns { text, usage, provider, model, external }.
 */
export async function complete({ messages, provider, maxTokens, temperature, reasoning }, signal) {
  const settings = await getSettings();
  const entry = await pickProvider(provider);
  await checkBudget(settings);
  const limits = {
    messages,
    maxTokens: Math.min(maxTokens || settings.advanced.maxTokens, settings.advanced.maxTokens),
    temperature: temperature ?? settings.advanced.temperature,
    reasoning: reasoning || settings.providers.reasoning
  };
  if (!entry.images && messages.some((message) => Array.isArray(message.content) && message.content.some((part) => part?.type === 'image_url'))) {
    limits.messages = messages.map((message) => ({ ...message, content: flatten(message.content) }));
  }
  const timeout = AbortSignal.timeout(settings.advanced.timeoutSec * 1000);
  const both = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const run = async () => {
    if (entry.id === 'claude-api') return claudeApi(settings, limits, both);
    if (entry.kind === 'custom') return customEndpoint(custom(settings, entry.id), limits, both);
    const payload = { messages: limits.messages, temperature: limits.temperature, max_tokens: limits.maxTokens };
    const call = () => providerCompletion(payload, both, undefined, entry.id);
    const result = cliProviders.includes(entry.id) ? await call() : await queued(call);
    const text = result.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new Error(`${entry.label} did not return text.`);
    return { text: text.replace(/<think>[\s\S]*?<\/think>/g, '').trim(), usage: { input: result.usage?.prompt_tokens || 0, output: result.usage?.completion_tokens || 0 }, model: entry.model };
  };
  try {
    const result = await withRetries(run, settings.advanced.retries, both);
    const tokens = (result.usage.input + result.usage.output) || estimateTokens(limits.messages, result.text);
    await addUsage(entry.id, tokens);
    return { ...result, provider: entry.id, providerLabel: entry.label, external: entry.external };
  } catch (error) {
    if (signal?.aborted) throw new Error('Stopped.');
    if (timeout.aborted) throw new Error(`${entry.label} did not answer within ${settings.advanced.timeoutSec} s (Settings → OO-shee → Advanced).`);
    throw error;
  }
}

/** Models a provider offers, for the model menu (empty when the provider has no list). */
export async function providerModels(id) {
  const settings = await getSettings();
  if (id === 'claude' || id === 'codex') {
    const { cliModels } = await import('../ai/inlineChat.js');
    return cliModels(id);
  }
  if (id === 'claude-api') {
    const key = await readKey('claude-api');
    if (!key) throw new Error('Add a Claude API key first.');
    const response = await fetch(`${ANTHROPIC}/models?limit=100`, { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(15000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Claude API returned HTTP ${response.status}: ${data?.error?.message || 'no details'}`);
    return (data.data || []).map((model) => ({ id: model.id, name: model.display_name || model.id }));
  }
  const item = custom(settings, id);
  if (item) {
    const key = item.hasKey ? await readKey(`custom:${item.id}`) : '';
    const base = /\/v\d+$/.test(item.endpoint) ? item.endpoint : `${item.endpoint}/v1`;
    const response = await fetch(`${base}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(10000) })
      .catch((error) => { throw new Error(`Could not reach ${item.endpoint}: ${error.message}`); });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`${item.endpoint} returned HTTP ${response.status}.`);
    return (data.data || []).map((model) => ({ id: model.id, name: model.id }));
  }
  return [];
}

/** Sets the model of a provider that has one OO-shee controls (CLI models are shared with Inline chat). */
export async function setProviderModel(id, model) {
  const clean = String(model || '').trim();
  if (clean.length > 200 || /[^\w.:\-/[\]@]/.test(clean)) throw new Error('That is not a model name.');
  if (id === 'claude') return setInlineChatSettings({ claudeModel: clean });
  if (id === 'codex') return setInlineChatSettings({ codexModel: clean });
  if (id === 'gemini-cli') return setInlineChatSettings({ geminiModel: clean });
  const { updateSettings } = await import('./settings.js');
  const settings = await getSettings();
  if (id === 'claude-api') return updateSettings({ providers: { claudeApi: { ...settings.providers.claudeApi, model: clean || 'claude-sonnet-5-6' } } });
  if (custom(settings, id)) {
    return updateSettings({ providers: { custom: settings.providers.custom.map((item) => `custom:${item.id}` === id ? { ...item, model: clean } : item) } });
  }
  throw new Error('This provider’s model is chosen in Settings → AI & Models.');
}

/** A real test question: the provider is only called ready once it answered. */
export async function testProvider(id) {
  const started = Date.now();
  const result = await complete({ provider: id, maxTokens: 300, messages: [{ role: 'user', content: 'This is a connection test. Reply with the single word OK.' }] });
  return { ok: true, seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), reply: result.text.slice(0, 80), model: result.model };
}
