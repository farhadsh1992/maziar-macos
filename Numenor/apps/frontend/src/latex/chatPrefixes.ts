// The inline chat prefixes (Settings → Comments). Typed at the start of a line of a .tex file, they ask an AI:
//   chat    → the chatbot (AI & Models)            default %%?:
//   ai      → the agent (Claude Code)              default %%ai:
//   chatgpt → the ChatGPT worker (Codex)           default %%gpt:
// The answer lines use the same prefix with ">" instead of the final ":" (%%ai: → %%ai>).
// The old fixed prefixes (%%%chat:, %%%ai:, %%%chatgpt:) are still understood, so older files keep working.
// Stored per browser in localStorage.

export type ChatTrigger = 'chat' | 'ai' | 'chatgpt';
export type ChatPrefixes = Record<ChatTrigger, string>;

export const DEFAULT_CHAT_PREFIXES: ChatPrefixes = { chat: '%%?:', ai: '%%ai:', chatgpt: '%%gpt:' };
export const LEGACY_CHAT_PREFIXES: ChatPrefixes = { chat: '%%%chat:', ai: '%%%ai:', chatgpt: '%%%chatgpt:' };
export const CHAT_TRIGGERS: ChatTrigger[] = ['chat', 'ai', 'chatgpt'];

const STORAGE_KEY = 'numenor-chat-prefixes-v1';

/** "%%ai:" → "%%ai>" — how the answer lines start. */
export function answerMarker(prefix: string) {
  return `${prefix.slice(0, -1)}>`;
}

/** An error message for a prefix that can't be used, or '' if it is fine. */
export function prefixProblem(prefix: string) {
  if (!prefix.startsWith('%%')) return 'A prefix starts with %% (so it stays a LaTeX comment).';
  if (!prefix.endsWith(':')) return 'A prefix ends with a colon (:).';
  if (prefix.length < 4 || prefix.length > 16) return 'A prefix is 4 to 16 characters long.';
  if (/[\s\\{}>]/.test(prefix) || prefix.slice(0, -1).includes(':')) return 'A prefix has no spaces, \\, { }, > and only one colon, at the end.';
  if (/^%%h[1-5]\//i.test(prefix)) return 'That looks like a comment heading (%%h1/…).';
  return '';
}

/** Problems of the whole set (each prefix, and no two the same — also not an old prefix of another kind). */
export function prefixesProblem(prefixes: ChatPrefixes) {
  for (const trigger of CHAT_TRIGGERS) {
    const problem = prefixProblem(prefixes[trigger]);
    if (problem) return `${prefixes[trigger] || '(empty)'}: ${problem}`;
  }
  for (const trigger of CHAT_TRIGGERS) {
    for (const other of CHAT_TRIGGERS) {
      if (other === trigger) continue;
      if (prefixes[trigger] === prefixes[other] || prefixes[trigger] === LEGACY_CHAT_PREFIXES[other]) {
        return `${prefixes[trigger]} is used twice.`;
      }
    }
  }
  return '';
}

function load(): ChatPrefixes {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') as Partial<ChatPrefixes> | null;
    if (stored) {
      const next = { ...DEFAULT_CHAT_PREFIXES };
      for (const trigger of CHAT_TRIGGERS) {
        if (typeof stored[trigger] === 'string') next[trigger] = stored[trigger] as string;
      }
      if (!prefixesProblem(next)) return next;
    }
  } catch {}
  return { ...DEFAULT_CHAT_PREFIXES };
}

let current = load();
let version = 1;
const listeners = new Set<() => void>();

export function chatPrefixes(): ChatPrefixes { return current; }
/** Changes every time the prefixes are saved (the editor's decorations compare it). */
export function chatPrefixesVersion() { return version; }

export function saveChatPrefixes(next: ChatPrefixes) {
  const problem = prefixesProblem(next);
  if (problem) throw new Error(problem);
  current = { ...next };
  version++;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(current)); } catch {}
  for (const listener of listeners) listener();
}

export function onChatPrefixesChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every prefix that asks (current + old), longest first so "%%%ai:" wins over a shorter one. */
export function questionPrefixes() {
  const list: { prefix: string; trigger: ChatTrigger }[] = [];
  for (const trigger of CHAT_TRIGGERS) {
    list.push({ prefix: current[trigger], trigger });
    if (LEGACY_CHAT_PREFIXES[trigger] !== current[trigger]) list.push({ prefix: LEGACY_CHAT_PREFIXES[trigger], trigger });
  }
  return list.sort((a, b) => b.prefix.length - a.prefix.length);
}

let cached: { version: number; question: RegExp; answer: RegExp; lookup: Map<string, ChatTrigger> } | null = null;

/** The regular expressions for question lines (group 1 = prefix, 2 = text) and answer lines (1 = marker, 2 = text). */
export function chatPatterns() {
  if (cached?.version === version) return cached;
  const questions = questionPrefixes();
  const lookup = new Map(questions.map((item) => [item.prefix, item.trigger]));
  const answers = questions.map((item) => answerMarker(item.prefix));
  // %%%numenor> = an error from Numenor; %%%claude: = the oldest answer form.
  answers.push('%%%numenor>', '%%%claude:');
  answers.sort((a, b) => b.length - a.length);
  cached = {
    version,
    lookup,
    question: new RegExp(`^\\s*(${questions.map((item) => escape(item.prefix)).join('|')})\\s?(.*)$`),
    answer: new RegExp(`^\\s*(${answers.map(escape).join('|')})\\s?(.*)$`)
  };
  return cached;
}
