import { isWord, parseSpelling, spellingPrompt } from './spelling.js';

// Inline chat in the editor: a one-line question typed into a .tex file ("%%?:", "%%ai:", "%%gpt:" by default —
// the prefixes are set in Settings → Comments), answered below it as comment lines. Also "Ask AI" on selected
// text (rewriteSelection below). Who answers:
//   ai     — the provider set for the task in AI & Models (local model, Apple, Ollama, OpenAI-compatible, Gemini,
//            or Claude Code / Codex when "Model for each task" says so)
//   claude — the Claude Code CLI (`claude`), signed in with the user's own Claude account
//   codex  — the Codex CLI (`codex`), signed in with the user's own ChatGPT account
//   gemini-cli — the Gemini CLI (`gemini`), signed in with the user's own Google account (or GEMINI_API_KEY)
//   muse-code  — Meta's Muse Code CLI (`muse`), signed in with the user's own Meta account (or META_API_KEY)
// Each person's computer uses its own CLI sign-in; nothing about these accounts is stored by Numenor.
// cliCompletion (below) also lets the other AI tasks (AI chat & agent, search, figures, template transfer) use
// a CLI when Settings → AI & Models → Model for each task says so.
// The CLIs run on this computer only (the /api/ai routes are local-only), never with write access: Claude Code
// gets the read-only tools (or none), Codex runs in its read-only sandbox.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { aiDirectory, atomicJSON } from './storage.js';
import { providerCompletion, taskProvider } from './providers.js';

const settingsFile = path.join(aiDirectory, 'inline-chat.json');
const chatProviders = ['ai', 'claude', 'codex'];
const cliNames = { claude: 'claude', codex: 'codex', 'gemini-cli': 'gemini', 'muse-code': 'muse' };
const envOverride = { claude: 'NUMENOR_CLAUDE_CLI', codex: 'NUMENOR_CODEX_CLI', 'gemini-cli': 'NUMENOR_GEMINI_CLI', 'muse-code': 'NUMENOR_MUSE_CLI' };
export const cliProviders = ['claude', 'codex', 'gemini-cli', 'muse-code'];
const cliLabel = { claude: 'Claude Code', codex: 'Codex', 'gemini-cli': 'Gemini CLI', 'muse-code': 'Muse Code' };
/** Provider id ('gemini-cli', 'muse-code') ↔ status / settings key ('gemini', 'muse'). */
const toolForKey = { claude: 'claude', codex: 'codex', gemini: 'gemini-cli', muse: 'muse-code' };
export const DEFAULT_ASK_AI_PROMPT = 'Rewrite the selected text in a clear, professional academic style. Keep its meaning, '
  + 'and keep every LaTeX command, citation, reference, label and math exactly as it is.';
// Which command-line tools are turned on (Settings → Inline chat → Set up). Claude Code and Codex start on (they
// worked before this switch existed); the Gemini CLI starts off until set up. Keys are the status keys below.
const defaultEnabled = { claude: true, codex: true, gemini: false, muse: false };
const defaults = {
  provider: 'ai', projectAccess: true, claudeModel: '', codexModel: '', geminiModel: '', museModel: '', askAIPrompt: DEFAULT_ASK_AI_PROMPT,
  // How hard Codex thinks for Numenor's requests ('' = the user's own Codex setting, which may be very slow).
  codexEffort: 'medium',
  enabled: { ...defaultEnabled }
};
const statusKey = (tool) => Object.keys(toolForKey).find((key) => toolForKey[key] === tool) ?? tool;
const setupHelp = {
  claude: { account: 'Claude (Pro/Max)', install: 'curl -fsSL https://claude.ai/install.sh | bash', login: 'claude auth login' },
  codex: { account: 'ChatGPT (Plus/Pro/Team)', install: 'npm install -g @openai/codex', login: 'codex login' },
  gemini: { account: 'Google', install: 'npm install -g @google/gemini-cli', login: 'gemini' },
  muse: { account: 'Meta', install: 'curl -fsSL https://dev.meta.ai/install.sh | bash', login: 'muse' }
};
const TIMEOUT_MS = 5 * 60 * 1000;
const codexEfforts = ['', 'low', 'medium', 'high'];
// Claude Code accepts these aliases for its current models.
const claudeModels = [
  { id: 'sonnet', name: 'Sonnet (latest)' }, { id: 'opus', name: 'Opus (latest)' }, { id: 'haiku', name: 'Haiku (latest, fastest)' }
];

let loaded;
const resolved = {};
const status = {};
let running = 0;

async function readSettings() {
  try {
    const stored = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
    return {
      provider: chatProviders.includes(stored.provider) ? stored.provider : defaults.provider,
      projectAccess: stored.projectAccess !== false,
      claudeModel: typeof stored.claudeModel === 'string' ? stored.claudeModel : '',
      codexModel: typeof stored.codexModel === 'string' ? stored.codexModel : '',
      geminiModel: typeof stored.geminiModel === 'string' ? stored.geminiModel : '',
      museModel: typeof stored.museModel === 'string' ? stored.museModel : '',
      codexEffort: codexEfforts.includes(stored.codexEffort) ? stored.codexEffort : defaults.codexEffort,
      askAIPrompt: typeof stored.askAIPrompt === 'string' && stored.askAIPrompt.trim() ? stored.askAIPrompt : DEFAULT_ASK_AI_PROMPT,
      enabled: Object.fromEntries(Object.entries(defaultEnabled).map(([key, value]) =>
        [key, typeof stored.enabled?.[key] === 'boolean' ? stored.enabled[key] : value]))
    };
  } catch { return { ...defaults }; }
}
const settings = () => loaded ??= readSettings();

export async function setInlineChatSettings(input = {}) {
  const current = await settings();
  const next = { ...current };
  if (input.provider !== undefined) {
    if (!chatProviders.includes(input.provider)) throw new Error('Unknown chat provider.');
    next.provider = input.provider;
  }
  if (input.projectAccess !== undefined) next.projectAccess = input.projectAccess === true;
  for (const key of ['claudeModel', 'codexModel', 'geminiModel', 'museModel']) {
    if (input[key] === undefined) continue;
    const model = String(input[key]).trim();
    if (model.length > 120 || /[^\w.:\-/[\]]/.test(model)) throw new Error('Enter a model name like “sonnet” or “gpt-5”, or leave it blank.');
    next[key] = model;
  }
  if (input.codexEffort !== undefined) {
    if (!codexEfforts.includes(input.codexEffort)) throw new Error('Unknown reasoning effort.');
    next.codexEffort = input.codexEffort;
  }
  if (input.askAIPrompt !== undefined) {
    const prompt = String(input.askAIPrompt).trim();
    if (prompt.length > 4000) throw new Error('Keep the Ask AI instructions under 4,000 characters.');
    next.askAIPrompt = prompt || DEFAULT_ASK_AI_PROMPT;
  }
  if (input.enabled && typeof input.enabled === 'object') {
    next.enabled = { ...current.enabled };
    for (const key of Object.keys(defaultEnabled)) {
      if (typeof input.enabled[key] === 'boolean') next.enabled[key] = input.enabled[key];
    }
  }
  await fs.mkdir(aiDirectory, { recursive: true, mode: 0o700 });
  await atomicJSON(settingsFile, next);
  loaded = Promise.resolve(next);
  return next;
}

/**
 * Settings → Inline chat → "Set up": checks that the tool is installed and signed in on this computer and, if so,
 * turns it on. Otherwise says what is missing and how to fix it. Returns { ok, message, steps? }.
 * Nothing about the account is stored — only "on" — and the sign-in stays the tool's own.
 */
export async function setupTool(key) {
  if (!Object.hasOwn(defaultEnabled, key)) throw new Error('Unknown command-line tool.');
  const tool = toolForKey[key];
  const help = setupHelp[key];
  const check = await checkTool(tool);
  status[key] = check;
  const name = cliLabel[tool];
  if (!check.installed) {
    return {
      ok: false,
      message: `${name} is not installed on this computer. Install it in Terminal, sign in with your own ${help.account} account, then click Set up again.`,
      steps: [help.install, help.login]
    };
  }
  if (!check.signedIn && !check.signInUnknown) {
    return {
      ok: false,
      message: `${name} is installed but not signed in. Run this in Terminal and sign in with your own ${help.account} account, then click Set up again.`,
      steps: [help.login]
    };
  }
  // A real (tiny) question: being installed and signed in isn't enough — the model, the plan or the tool's own
  // settings can still make every request fail (e.g. a Codex default model the ChatGPT account can't use).
  const started = Date.now();
  const folder = await workFolder('', false);
  try {
    const answer = await askTool(tool, 'This is a connection test. Reply with the single word OK.', { cwd: folder.cwd });
    if (!answer.trim()) throw new Error(`${name} gave an empty answer.`);
  } catch (error) {
    const signIn = /not signed in|sign in/i.test(error.message);
    return {
      ok: false,
      message: `${name} is installed but the test question failed: ${error.message}`,
      steps: signIn ? [help.login] : undefined
    };
  } finally {
    await folder.cleanup();
  }
  await setInlineChatSettings({ enabled: { [key]: true } });
  const config = await settings();
  const model = config[`${key}Model`] || '';
  const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
  return {
    ok: true,
    message: `${name} is active: it answered a test question in ${seconds} s${model ? ` with ${model}` : ''}. ${check.signInUnknown ? '' : check.detail}`.trim()
  };
}

/** Models offered in Settings for a tool: Claude's aliases, the models Codex lists for this account. */
let codexCatalog;
export async function cliModels(key) {
  if (key === 'claude') return claudeModels;
  if (key !== 'codex') return [];
  if (codexCatalog && Date.now() - codexCatalog.at < 10 * 60 * 1000) return codexCatalog.models;
  const cli = resolved.codex || (await getInlineChatStatus({ refresh: true })).codex.path;
  if (!cli) return [];
  const result = await run(cli, ['debug', 'models'], { timeout: 30000 });
  let models = [];
  try {
    const parsed = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
    models = (parsed.models ?? [])
      .filter((item) => item && typeof item.slug === 'string' && item.visibility === 'list')
      .map((item) => ({ id: item.slug, name: typeof item.display_name === 'string' ? item.display_name : item.slug }));
  } catch {}
  codexCatalog = { at: Date.now(), models };
  return models;
}

async function executable(file) {
  try { await fs.access(file, constants.X_OK); return (await fs.stat(file)).isFile(); }
  catch { return false; }
}

function run(binary, args, { input = '', cwd, signal, timeout = 20000 } = {}) {
  return new Promise((resolve) => {
    // A GUI-started server has a short PATH: add the CLI's own folder and Node's (Codex is a Node script).
    const extra = [path.dirname(binary), path.dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin',
      path.join(homedir(), '.local', 'bin')];
    const env = { ...process.env, PATH: [...extra, process.env.PATH || '/usr/bin:/bin'].join(':') };
    const child = spawn(binary, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let finished = false;
    const stop = () => { if (!finished) child.kill('SIGTERM'); };
    const timer = setTimeout(stop, timeout);
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk) => { if (stdout.length < 4e6) stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { if (stderr.length < 2e5) stderr += chunk; });
    child.stdin.on('error', () => {});
    child.on('error', (error) => { finished = true; clearTimeout(timer); resolve({ code: -1, stdout, stderr: error.message }); });
    child.on('close', (code) => {
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve({ code: signal?.aborted ? -2 : code, stdout, stderr });
    });
    child.stdin.end(input);
  });
}

async function resolveCli(tool) {
  const override = process.env[envOverride[tool]];
  if (override && await executable(override)) return override;
  const name = cliNames[tool];
  const home = homedir();
  const candidates = tool === 'claude'
    ? [`${home}/.local/bin/claude`, '/opt/homebrew/bin/claude', '/usr/local/bin/claude', `${home}/.claude/local/claude`]
    : [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, `${home}/.local/bin/${name}`, `${home}/.npm-global/bin/${name}`,
      ...(tool === 'muse-code' ? [`${home}/.muse/bin/muse`, `${home}/.meta/bin/muse`] : [])];
  for (const file of candidates) if (await executable(file)) return file;
  // Ask the login shell, the way Terminal would find it.
  const shell = process.env.SHELL && await executable(process.env.SHELL) ? process.env.SHELL : '/bin/zsh';
  const found = await run(shell, ['-l', '-c', `command -v ${name}`], { timeout: 8000 });
  const file = found.stdout.trim().split('\n').pop();
  return file && file.startsWith('/') && await executable(file) ? file : '';
}

async function checkTool(tool) {
  const cli = await resolveCli(tool);
  resolved[tool] = cli;
  if (!cli) return { installed: false, signedIn: false, path: '', detail: 'Not installed on this computer.' };
  if (tool === 'claude') {
    const result = await run(cli, ['auth', 'status']);
    try {
      const info = JSON.parse(result.stdout);
      return {
        installed: true, path: cli, signedIn: info.loggedIn === true,
        detail: info.loggedIn ? `Signed in${info.email ? ` as ${info.email}` : ''}${info.authMethod ? ` (${info.authMethod})` : ''}.` : 'Not signed in.'
      };
    } catch {
      return { installed: true, path: cli, signedIn: false, detail: (result.stderr || result.stdout).trim().slice(0, 200) || 'Could not read the sign-in status.' };
    }
  }
  if (tool === 'muse-code') {
    // Muse Code documents no "auth status" command: an API key (META_API_KEY) counts as signed in; otherwise the
    // sign-in can't be checked from here (signInUnknown) and a missing sign-in shows up as an error on first use.
    const keyed = Boolean(process.env.META_API_KEY);
    return {
      installed: true, path: cli, signedIn: keyed, signInUnknown: !keyed,
      detail: keyed ? 'Uses the META_API_KEY of this computer.' : 'Installed. Sign-in is checked the first time it answers.'
    };
  }
  if (tool === 'gemini-cli') {
    // The Gemini CLI has no "auth status" command: a Google sign-in leaves oauth_creds.json, an API key is an env var.
    let keyed = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
    // …or a key saved for the CLI in ~/.gemini/.env (only checked for, never read out or stored).
    try { keyed ||= /^\s*(?:GEMINI|GOOGLE)_API_KEY\s*=\s*\S/m.test(await fs.readFile(path.join(homedir(), '.gemini', '.env'), 'utf8')); } catch {}
    let oauth = false;
    try { oauth = (await fs.stat(path.join(homedir(), '.gemini', 'oauth_creds.json'))).isFile(); } catch {}
    const signedIn = keyed || oauth;
    return {
      installed: true, path: cli, signedIn,
      detail: oauth ? 'Signed in with a Google account.' : keyed ? 'Uses a Gemini API key saved on this computer.' : 'Not signed in.'
    };
  }
  const result = await run(cli, ['login', 'status']);
  const text = `${result.stdout}\n${result.stderr}`.trim();
  const signedIn = result.code === 0 && /logged in/i.test(text) && !/not logged in/i.test(text);
  return { installed: true, path: cli, signedIn, detail: signedIn ? `${text.split('\n')[0]}.` : 'Not signed in.' };
}

export async function getInlineChatStatus({ refresh = false } = {}) {
  if (refresh || !status.claude) {
    const [claude, codex, gemini, muse] = await Promise.all([checkTool('claude'), checkTool('codex'), checkTool('gemini-cli'), checkTool('muse-code')]);
    status.claude = claude;
    status.codex = codex;
    status.gemini = gemini;
    status.muse = muse;
  }
  return {
    ...(await settings()), defaultAskAIPrompt: DEFAULT_ASK_AI_PROMPT,
    claude: status.claude, codex: status.codex, gemini: status.gemini, muse: status.muse, running: running > 0
  };
}

function cleanTranscript(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((item) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string')
    .slice(-20)
    .map((item) => ({ role: item.role, content: item.content.slice(0, 8000) }));
}

function systemText({ file, context, projectAccess, tool, limit }) {
  const documentText = context ? context.slice(0, limit) : '';
  return [
    'You are a helpful assistant chatting with a LaTeX author inside the Numenor LaTeX editor.',
    'The author typed the request on an inline-chat comment line of their document (such as "%%ai:"); your reply is shown right below it as LaTeX comment lines.',
    'Reply directly and concisely, in plain text (LaTeX code is fine when it helps). No Markdown headings, no tables in Markdown.',
    'Do not start your lines with %: Numenor turns every line of your reply into a comment itself.',
    'Never edit any file yourself.',
    '',
    'If the author asks you to CHANGE the document (rename, replace, rewrite, fix, reformat, add or delete text, …), do not paste the changed text.',
    'Instead write one short sentence saying what you will change, then propose the change as edit blocks. Numenor shows them to the author with',
    'Yes / No buttons and applies them only if the author says Yes. Edit block format (repeat the block for every change):',
    '<numenor-edit>',
    '<find>',
    'exact text copied from the document, character for character',
    '</find>',
    '<replace>',
    'the new text',
    '</replace>',
    '</numenor-edit>',
    'Every occurrence of the <find> text in the document is replaced. Keep each <find> short but specific: for a change that repeats',
    'the same way (e.g. every \\subsection{ → \\section{) one block with just that text is enough. To delete text, leave <replace> empty.',
    'To insert text, find a nearby line and replace it with itself plus the new text. Only change what was asked.',
    'Questions that do not ask for a change get a normal answer without edit blocks.',
    '',
    file ? `The author is editing the file "${file}".` : '',
    tool && projectAccess ? 'Your working folder is the author’s project: you may read its files if that helps, but edits only apply to the file above.' : '',
    documentText ? `The file's current text (the inline chat conversation is marked where it is):\n<<<DOCUMENT\n${documentText}\nDOCUMENT>>>` : '',
    documentText.length < (context?.length ?? 0) ? '(The file was cut off here because it is long.)' : ''
  ].filter((line) => line !== null && line !== undefined).join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Splits the model's reply into its text and the proposed edits (<numenor-edit> blocks). */
function splitEdits(reply) {
  const edits = [];
  const blocks = /<numenor-edit>\s*<find>\n?([\s\S]*?)\n?<\/find>\s*<replace>\n?([\s\S]*?)\n?<\/replace>\s*<\/numenor-edit>/g;
  const text = reply.replace(blocks, (_, find, replace) => {
    if (find.length) edits.push({ find, replace });
    return '';
  });
  return { answer: text.replace(/```[a-z]*\s*```/g, '').replace(/\n{3,}/g, '\n\n').trim(), edits: edits.slice(0, 200) };
}

function transcriptPrompt(system, messages) {
  const turns = messages.map((item) => `${item.role === 'user' ? 'Author' : 'Assistant'}: ${item.content}`).join('\n\n');
  return `${system}\n\nConversation so far (answer the author's last message):\n\n${turns}\n\nAssistant:`;
}

async function workFolder(projectRoot, projectAccess) {
  if (projectAccess && projectRoot) return { cwd: projectRoot, cleanup: async () => {} };
  const cwd = path.join(tmpdir(), `numenor-chat-${randomUUID()}`);
  await fs.mkdir(cwd, { recursive: true });
  return { cwd, cleanup: () => fs.rm(cwd, { recursive: true, force: true }) };
}

function cliError(tool, result, model = '') {
  if (result.code === -2) return new Error('Chat cancelled.');
  const name = cliLabel[tool] || tool;
  // Lines about the tool's own MCP servers (e.g. one that wants its own sign-in) say nothing about this request.
  const lines = `${result.stderr}\n${result.stdout}`.split('\n').map((line) => line.trim())
    .filter((line) => line && !/rmcp|mcp[_ ]?server|\bmcp\b|transport::/i.test(line));
  const text = lines.join('\n');
  // Codex prints the API's error as `ERROR: {json}`: use its message.
  let apiMessage = '';
  let apiCode = '';
  for (const line of lines) {
    const json = line.match(/^ERROR:\s*(\{.*\})\s*$/)?.[1];
    if (!json) continue;
    try {
      const parsed = JSON.parse(json);
      apiMessage = String(parsed.error?.message ?? parsed.message ?? '').slice(0, 400);
      apiCode = String(parsed.error?.code ?? '');
    } catch {}
  }
  if (apiCode === 'model_not_found' || /model.{0,60}(not supported|not found|does not exist|not available|unknown)|unsupported model|invalid model/i.test(apiMessage || text)) {
    const error = new Error(`${name} can't use the model ${model ? `“${model}”` : 'set as its default'}${apiMessage ? ` (${apiMessage})` : ''}. Choose another model in Settings → Inline chat → ${name} → Model.`);
    error.modelProblem = true;
    return error;
  }
  if (/not (logged|signed) in|please (log|sign) ?in|log ?in required|login required|run .{0,20}login|401 unauthorized|\b401\b|unauthenticated|authentication (failed|required)|invalid (api key|token|credentials)|token (has )?expired|auth(entication)? token/i.test(text)) {
    const login = { claude: 'claude auth login', codex: 'codex login', 'gemini-cli': 'gemini', 'muse-code': 'muse' }[tool];
    const viaMaziar = tool === 'claude' || tool === 'codex';
    return new Error(`${name} is not signed in. Sign in with your own account: run “${login}” in Terminal${viaMaziar ? ' (or Maziar → Settings → Accounts)' : ''}.`);
  }
  if (apiMessage) return new Error(`${name}: ${apiMessage}`);
  const last = lines.slice(-3).join(' ').slice(0, 400);
  return new Error(`${name} stopped: ${last || `exit code ${result.code}`}`);
}

async function askClaude(prompt, { cwd, projectAccess, model, signal, images = [] }) {
  const cli = resolved.claude || (await getInlineChatStatus({ refresh: true })).claude.path;
  if (!cli) throw new Error('Claude Code is not installed. Install it (claude.ai/code) or connect it in Maziar → Settings → Accounts.');
  // Pictures are files in the work folder: Claude Code needs its Read tool to look at them.
  const args = ['-p', '--output-format', 'json', '--tools', projectAccess ? 'Read,Glob,Grep' : images.length ? 'Read' : ''];
  if (model) args.push('--model', model);
  const result = await run(cli, args, { input: prompt, cwd, signal, timeout: TIMEOUT_MS });
  let parsed;
  try { parsed = JSON.parse(result.stdout.trim().split('\n').pop()); } catch {}
  if (parsed?.is_error) throw new Error(`Claude Code: ${String(parsed.result || 'error').slice(0, 400)}`);
  if (result.code !== 0 || typeof parsed?.result !== 'string') throw cliError('claude', result);
  return parsed.result;
}

async function askCodex(prompt, { cwd, model, effort, signal, images = [] }) {
  const cli = resolved.codex || (await getInlineChatStatus({ refresh: true })).codex.path;
  if (!cli) throw new Error('Codex is not installed. Install it (npm install -g @openai/codex) or connect it in Maziar → Settings → Accounts.');
  const outFile = path.join(tmpdir(), `numenor-codex-${randomUUID()}.txt`);
  // No MCP servers from the user's Codex config: Numenor doesn't need them, they slow every request down and a
  // server that wants its own sign-in only adds errors.
  const args = ['exec', '-s', 'read-only', '--skip-git-repo-check', '-c', 'mcp_servers={}', '-o', outFile];
  if (model) args.push('-m', model);
  if (effort) args.push('-c', `model_reasoning_effort="${effort}"`);
  for (const image of images) args.push('-i', image);
  args.push('-');
  try {
    const result = await run(cli, args, { input: prompt, cwd, signal, timeout: TIMEOUT_MS });
    let answer = '';
    try { answer = await fs.readFile(outFile, 'utf8'); } catch {}
    if (result.code !== 0 || !answer.trim()) throw cliError('codex', result, model);
    return answer;
  } finally {
    await fs.rm(outFile, { force: true });
  }
}

/**
 * Codex with Numenor's settings. When no model is chosen and Codex's own default model can't be used with this
 * account, Numenor picks the first model Codex lists for the account, remembers it (Settings → Inline chat →
 * Codex → Model) and asks again.
 */
async function askCodexWithSettings(prompt, options) {
  const config = await settings();
  try {
    return await askCodex(prompt, { ...options, model: config.codexModel, effort: config.codexEffort });
  } catch (error) {
    if (!error.modelProblem || config.codexModel) throw error;
    const models = await cliModels('codex');
    for (const candidate of models.slice(0, 3)) {
      try {
        const answer = await askCodex(prompt, { ...options, model: candidate.id, effort: config.codexEffort });
        await setInlineChatSettings({ codexModel: candidate.id });
        return answer;
      } catch (retryError) {
        if (!retryError.modelProblem) throw retryError;
      }
    }
    throw error;
  }
}

async function askGemini(prompt, { cwd, model, signal }) {
  const cli = resolved['gemini-cli'] || (await getInlineChatStatus({ refresh: true })).gemini.path;
  if (!cli) throw new Error('The Gemini CLI is not installed. Install it (npm install -g @google/gemini-cli), then run “gemini” once in Terminal to sign in.');
  // The prompt goes in on standard input (non-interactive); without --yolo, tools that change files are not allowed.
  const args = ['--output-format', 'json'];
  if (model) args.push('-m', model);
  const result = await run(cli, args, { input: prompt, cwd, signal, timeout: TIMEOUT_MS });
  let parsed;
  try { parsed = JSON.parse(result.stdout.slice(result.stdout.indexOf('{'))); } catch {}
  if (parsed?.error) throw new Error(`Gemini CLI: ${String(parsed.error.message || parsed.error).slice(0, 400)}`);
  const answer = typeof parsed?.response === 'string' ? parsed.response : result.code === 0 ? result.stdout : '';
  if (result.code !== 0 || !answer.trim()) throw cliError('gemini-cli', result);
  return answer;
}

/** The last assistant text in Muse Code's --json (JSONL) events. The event format isn't documented, so this looks
 *  for the usual shapes ({type: …message/result/final…, text|content|result|output|message}). */
function museAnswer(stdout) {
  let answer = '';
  const pick = (value) => typeof value === 'string' ? value
    : Array.isArray(value) ? value.map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('')
      : value && typeof value === 'object' ? pick(value.text ?? value.content) : '';
  for (const line of stdout.split('\n')) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (!event || typeof event !== 'object') continue;
    const type = String(event.type ?? event.event ?? '');
    if (/user|tool|delta|start|reasoning|thinking/i.test(type) && !/final|result|complete/i.test(type)) continue;
    if (event.role && event.role !== 'assistant') continue;
    const text = pick(event.result ?? event.final ?? event.output ?? event.text ?? event.content ?? event.message ?? event.item);
    if (text.trim()) answer = text;
  }
  return answer;
}

async function askMuse(prompt, { cwd, model, signal }) {
  const cli = resolved['muse-code'] || (await getInlineChatStatus({ refresh: true })).muse.path;
  if (!cli) throw new Error('Muse Code is not installed. Install it (curl -fsSL https://dev.meta.ai/install.sh | bash), then run “muse” once in Terminal to sign in.');
  // Headless run in Numenor's throwaway work folder: prompt from a file, no network for its tools, everything
  // that isn't allowed by default stops (and so isn't done), no session kept.
  // (The prompt file goes to the system's temp folder: the work folder can be the project itself.)
  const promptFile = path.join(tmpdir(), `numenor-muse-${randomUUID()}.txt`);
  await fs.writeFile(promptFile, prompt, { mode: 0o600 });
  const args = ['exec', '--prompt-file', promptFile, '--json', '--approval-mode', 'untrusted', '--sandbox-network', 'restricted',
    '--no-session-log', '--max-model-steps', '24'];
  if (model) args.push('--model', model);
  let result;
  try { result = await run(cli, args, { cwd, signal, timeout: TIMEOUT_MS }); }
  finally { await fs.rm(promptFile, { force: true }); }
  const answer = museAnswer(result.stdout) || (result.code === 0 && !result.stdout.trim().startsWith('{') ? result.stdout : '');
  if (result.code !== 0 || !answer.trim()) throw cliError('muse-code', result);
  return answer;
}

/** One question to a CLI in a work folder. `images`: file paths inside that folder. */
async function askCli(tool, prompt, options) {
  const config = await settings();
  if (!config.enabled?.[statusKey(tool)]) {
    throw new Error(`${cliLabel[tool]} is turned off. Open Settings → Inline chat and click Set up next to it.`);
  }
  return askTool(tool, prompt, options);
}

/** askCli without the on/off check (Set up's test question runs before the tool is turned on). */
async function askTool(tool, prompt, { cwd, projectAccess = false, signal, images = [] }) {
  const config = await settings();
  if (tool === 'claude') {
    const note = images.length ? `\n\nImages for this request (read them with the Read tool): ${images.map((file) => path.basename(file)).join(', ')}` : '';
    return askClaude(prompt + note, { cwd, projectAccess, model: config.claudeModel, signal, images });
  }
  if (tool === 'codex') return askCodexWithSettings(prompt, { cwd, signal, images });
  if (tool === 'muse-code') {
    const note = images.length ? `\n\nImages for this request (files in the working folder): ${images.map((file) => path.basename(file)).join(', ')}` : '';
    return askMuse(prompt + note, { cwd, model: config.museModel, signal });
  }
  const note = images.length ? `\n\nImages for this request: ${images.map((file) => `@${path.basename(file)}`).join(' ')}` : '';
  return askGemini(prompt + note, { cwd, model: config.geminiModel, signal });
}

/**
 * Any AI task through a CLI (Settings → AI & Models → Model for each task): turns an OpenAI-style chat request
 * into one prompt and returns an OpenAI-style completion, so llmService / LangChain callers need no change.
 * Pictures (image_url data URLs) are written into a temporary folder for the CLI to look at.
 * Native tool calls (the agent's tool mode) can't go through a CLI.
 */
export async function cliCompletion(tool, payload, signal) {
  if (!cliProviders.includes(tool)) throw new Error('Unknown command-line tool.');
  if (payload.tools?.length) {
    throw new Error(`${cliLabel[tool]} can't run the agent's tools. Choose an API model (local, Ollama, OpenAI-compatible or Gemini API) for “AI chat & agent” in Settings → AI & Models.`);
  }
  const folder = await workFolder('', false);
  running++;
  try {
    const images = [];
    const lines = [];
    for (const message of Array.isArray(payload.messages) ? payload.messages : []) {
      const parts = Array.isArray(message.content) ? message.content : [{ type: 'text', text: String(message.content ?? '') }];
      const text = [];
      for (const part of parts) {
        if (part?.type === 'text') text.push(part.text);
        const url = part?.type === 'image_url' ? part.image_url?.url : '';
        const match = typeof url === 'string' && url.match(/^data:image\/(png|jpe?g|gif|webp);base64,(.+)$/);
        if (match && images.length < 8) {
          const file = path.join(folder.cwd, `image-${images.length + 1}.${match[1] === 'jpeg' ? 'jpg' : match[1]}`);
          await fs.writeFile(file, Buffer.from(match[2], 'base64'));
          images.push(file);
          text.push(`[image: ${path.basename(file)}]`);
        }
      }
      const role = message.role === 'system' ? 'Instructions' : message.role === 'assistant' ? 'Assistant' : 'User';
      lines.push(`${role}:\n${text.join('\n')}`);
    }
    const prompt = `${lines.join('\n\n')}\n\nReply to the last User message, following the Instructions exactly (keep any required output format). Do not use your own file tools to edit files: answer in text only (any changes go in the reply, in the format the Instructions give).`;
    const answer = await askCli(tool, prompt, { cwd: folder.cwd, signal, images });
    const content = answer.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    return { choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] };
  } finally {
    running--;
    await folder.cleanup();
  }
}

/** Answers the last user message. Returns { provider, answer, edits: [{ find, replace }] } (edits only for change requests). */
export async function inlineChat({ messages, file, context, projectRoot, provider: requested }, signal) {
  const config = await settings();
  const provider = chatProviders.includes(requested) ? requested : config.provider;
  const transcript = cleanTranscript(messages);
  if (!transcript.length || transcript[transcript.length - 1].role !== 'user') throw new Error('Type a question after the chat prefix.');
  running++;
  try {
    // The chatbot (%%?:) can be set to Claude Code or Codex in AI & Models → Model for each task.
    let tool = provider;
    if (provider === 'ai') {
      const chosen = await taskProvider('chat');
      if (cliProviders.includes(chosen)) tool = chosen;
    }
    if (tool === 'ai') {
      const system = systemText({ file, context, projectAccess: false, tool: false, limit: 40000 });
      const result = await providerCompletion({ messages: [{ role: 'system', content: system }, ...transcript], temperature: 0.3 }, signal, 'chat');
      const answer = result.choices?.[0]?.message?.content;
      if (typeof answer !== 'string' || !answer.trim()) throw new Error('The AI provider did not return text.');
      return { provider, ...splitEdits(answer.replace(/<think>[\s\S]*?<\/think>/g, '').trim()) };
    }
    const projectAccess = config.projectAccess && Boolean(projectRoot);
    const prompt = transcriptPrompt(systemText({ file, context, projectAccess, tool: true, limit: 200000 }), transcript);
    const folder = await workFolder(projectRoot, projectAccess);
    try {
      const answer = await askCli(tool, prompt, { cwd: folder.cwd, projectAccess, signal });
      return { provider, ...splitEdits(answer.trim()) };
    } finally {
      await folder.cleanup();
    }
  } finally {
    running--;
  }
}

const fence = /^```[a-z]*\n?([\s\S]*?)\n?```$/i;

/**
 * "Ask AI" on selected text: rewrites `text` following the instructions saved in Settings → AI & Models
 * (default: professional style), plus an optional one-off `instruction` from the Ask AI window.
 * The provider is the one set for the "askAI" task. Returns { text, provider }.
 */
export async function rewriteSelection({ text, spelling = false, instruction, file, before, after }, signal) {
  const config = await settings();
  const selected = typeof text === 'string' ? text.slice(0, 40000) : '';
  if (!selected.trim()) throw new Error('Select some text first.');
  const extra = typeof instruction === 'string' ? instruction.trim().slice(0, 2000) : '';
  if (spelling && !isWord(text)) throw new Error('Select one word.');
  const system = spelling ? spellingPrompt : [
    'You rewrite text for a LaTeX author inside the Numenor LaTeX editor.',
    `Instructions: ${config.askAIPrompt}`,
    extra ? `The author's request for this text (follow it even when it asks to add, extend, restructure, translate or shorten the text — it overrides the general instructions above where they conflict): ${extra}` : '',
    'Reply with the rewritten text only: no explanation, no introduction, no quotes around it, no Markdown code fences.',
    'Keep it valid LaTeX for the place it comes from, and keep the same line-break style.',
    file ? `The text comes from the file "${file}".` : ''
  ].filter(Boolean).join('\n');
  const surround = [
    typeof before === 'string' && before.trim() ? `Text just before the selection (context, do not rewrite):\n${before.slice(-1500)}` : '',
    typeof after === 'string' && after.trim() ? `Text just after the selection (context, do not rewrite):\n${after.slice(0, 1500)}` : ''
  ].filter(Boolean).join('\n\n');
  const user = spelling ? JSON.stringify({
    word: selected, before: typeof before === 'string' ? before.slice(-350) : '',
    after: typeof after === 'string' ? after.slice(0, 350) : ''
  }) : `${surround ? `${surround}\n\n` : ''}Text to rewrite:\n<<<\n${selected}\n>>>`;
  const provider = await taskProvider('askAI');
  running++;
  try {
    let answer;
    if (cliProviders.includes(provider)) {
      const folder = await workFolder('', false);
      try {
        answer = await askCli(provider, `${system}\n\n${user}`, { cwd: folder.cwd, signal });
      } finally {
        await folder.cleanup();
      }
    } else {
      const result = await providerCompletion({
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: spelling ? 0.1 : 0.4
      }, signal, 'askAI');
      answer = result.choices?.[0]?.message?.content;
    }
    if (typeof answer !== 'string' || !answer.trim()) throw new Error('The AI provider did not return text.');
    let clean = answer.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const fenced = clean.match(fence);
    if (fenced) clean = fenced[1].trim();
    clean = clean.replace(/^<<<\n?/, '').replace(/\n?>>>$/, '');
    if (spelling) return { provider, ...parseSpelling(clean, selected) };
    return { provider, text: clean };
  } finally {
    running--;
  }
}

// "Apply" in the Ask AI window: the author writes an order ("add this citation to refs.bib") and the AI answers
// with small edits — append, insert next to an exact passage, or replace one — rather than whole files, so a long
// .bib or .tex file can't be cut short. The edits are applied here and come back as proposals; the editor shows
// them in its diff view, and nothing is written until the author accepts.
const APPLY_ACTIONS = new Set(['append', 'prepend', 'insert_after', 'insert_before', 'replace']);

function readApplyJson(answer) {
  let clean = answer.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const fenced = clean.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) clean = fenced[1].trim();
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('The AI did not answer with edits. Try again, or say more precisely what to change.');
  return JSON.parse(clean.slice(start, end + 1));
}

/** Applies one edit to `content`; returns the new text, or throws with a reason. */
export function applyEdit(content, edit) {
  const text = typeof edit.text === 'string' ? edit.text : '';
  if (edit.action === 'append') {
    const sep = !content || content.endsWith('\n\n') ? '' : content.endsWith('\n') ? '\n' : '\n\n';
    return `${content}${sep}${text}${text.endsWith('\n') ? '' : '\n'}`;
  }
  if (edit.action === 'prepend') return `${text}${text.endsWith('\n') ? '' : '\n'}${content}`;
  const find = typeof edit.find === 'string' ? edit.find : '';
  if (!find) throw new Error('an edit did not say where to change the file');
  let at = content.indexOf(find);
  let length = find.length;
  if (at < 0) {
    // Models often change spaces or indentation in the quoted passage: match ignoring runs of white space.
    const pattern = new RegExp(find.trim().split(/\s+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'));
    const match = pattern.exec(content);
    if (!match) throw new Error(`couldn't find the passage "${find.trim().slice(0, 60)}"`);
    at = match.index;
    length = match[0].length;
  }
  if (edit.action === 'replace') return content.slice(0, at) + text + content.slice(at + length);
  if (edit.action === 'insert_before') return content.slice(0, at) + text + (text.endsWith('\n') ? '' : '\n') + content.slice(at);
  // insert_after: after the end of the line the passage ends on.
  const lineEnd = content.indexOf('\n', at + length);
  const cut = lineEnd < 0 ? content.length : lineEnd + 1;
  const lead = lineEnd < 0 ? '\n' : '';
  return content.slice(0, cut) + lead + text + (text.endsWith('\n') ? '' : '\n') + content.slice(cut);
}

export async function applyOrder({ order, selection, rewritten, sourceFile, files }, signal) {
  const task = typeof order === 'string' ? order.trim().slice(0, 4000) : '';
  if (!task) throw new Error('Write what to change in the Apply box first.');
  const targets = (Array.isArray(files) ? files : [])
    .filter((file) => file && typeof file.path === 'string' && typeof file.content === 'string')
    .slice(0, 4);
  if (!targets.length) throw new Error('No file to change.');
  let budget = 160_000;
  const fileBlocks = targets.map(({ path, content }) => {
    const shown = content.length > budget ? `${content.slice(0, Math.max(0, budget - 20_000))}\n…\n${content.slice(-20_000)}` : content;
    budget = Math.max(20_000, budget - shown.length);
    return `File "${path}":\n<<<\n${shown}\n>>>`;
  });
  const system = [
    'You change files of a LaTeX project for its author, inside the Numenor LaTeX editor.',
    'Carry out the author\'s order using small, exact edits. Reply with JSON only, no other text:',
    '{"summary":"<one short sentence>","edits":[{"file":"<path>","action":"append|prepend|insert_after|insert_before|replace","find":"<passage copied exactly from the file>","text":"<new text>"}]}',
    '- append / prepend add text at the end / start of the file (no "find").',
    '- insert_after / insert_before put text on its own lines after / before the line holding "find"; replace swaps "find" for "text".',
    '- "find" must be copied character for character from the file and occur once; keep it to one or a few lines.',
    '- Only change the files listed. Keep LaTeX and BibTeX valid. Don\'t add an entry or definition the file already has.',
    '- Write BibTeX entries with one field per line, each field indented with a tab.',
    '- "The selected text" and "the rewritten text" in the order mean the passages given below.'
  ].join('\n');
  const user = [
    `Order: ${task}`,
    typeof selection === 'string' && selection.trim() ? `The selected text${sourceFile ? ` (from "${String(sourceFile).slice(0, 300)}")` : ''}:\n<<<\n${selection.slice(0, 20_000)}\n>>>` : '',
    typeof rewritten === 'string' && rewritten.trim() ? `The rewritten text:\n<<<\n${rewritten.slice(0, 20_000)}\n>>>` : '',
    ...fileBlocks
  ].filter(Boolean).join('\n\n');
  const provider = await taskProvider('askAI');
  running++;
  try {
    let answer;
    if (cliProviders.includes(provider)) {
      const folder = await workFolder('', false);
      try {
        answer = await askCli(provider, `${system}\n\n${user}`, { cwd: folder.cwd, signal });
      } finally {
        await folder.cleanup();
      }
    } else {
      const result = await providerCompletion({
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0.2
      }, signal, 'askAI');
      answer = result.choices?.[0]?.message?.content;
    }
    if (typeof answer !== 'string' || !answer.trim()) throw new Error('The AI provider did not return an answer.');
    const parsed = readApplyJson(answer);
    const edits = Array.isArray(parsed.edits) ? parsed.edits : [];
    const proposed = new Map(targets.map(({ path, content }) => [path, content]));
    const problems = [];
    for (const edit of edits) {
      if (!edit || !APPLY_ACTIONS.has(edit.action)) { problems.push('an edit had an unknown action'); continue; }
      const path = proposed.has(edit.file) ? edit.file
        : targets.length === 1 ? targets[0].path : targets.find((file) => file.path.endsWith(`/${edit.file}`))?.path;
      if (!path) { problems.push(`"${edit.file}" isn't one of the chosen files`); continue; }
      try { proposed.set(path, applyEdit(proposed.get(path), edit)); } catch (error) { problems.push(error.message); }
    }
    const changes = targets
      .filter(({ path, content }) => proposed.get(path) !== content)
      .map(({ path, content }) => ({ path, original: content, proposed: proposed.get(path) }));
    if (!changes.length) {
      throw new Error(problems.length ? `Nothing could be applied: ${problems.join('; ')}.` : (parsed.summary || 'The AI made no change.'));
    }
    return { provider, summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 500) : '', changes, problems };
  } finally {
    running--;
  }
}
