// What OO-shee suggests while you type an instruction (spec §6): the %% commands, natural-language tasks for a
// command (after "%%ai: generate a" → "generate a table comparing …"), tasks that fit where the cursor is (in an
// equation, in a table, after a compile error, …) and instructions you used before. Everything here runs in the
// browser — no model is asked; Settings → OO-shee → Intelligent Autocomplete can add a model's ghost text on top.

export type OOsheeCommand = { name: string; detail: string; provider?: string };

/** The inline commands, in the order the %% menu lists them. `%%ai` also works without a colon. */
export const OOSHEE_COMMANDS: OOsheeCommand[] = [
  { name: 'ai', detail: 'Ask OO-shee (the active provider)' },
  { name: '?', detail: 'Ask OO-shee a question' },
  { name: 'fix', detail: 'Fix errors in the text below (or the compile error)' },
  { name: 'rewrite', detail: 'Rewrite the paragraph below' },
  { name: 'cite', detail: 'Find verified references and BibTeX' },
  { name: 'math', detail: 'Write mathematics in LaTeX' },
  { name: 'latex', detail: 'Write LaTeX code (tables, figures, TikZ, …)' },
  { name: 'explain', detail: 'Explain the text or equation below' },
  { name: 'summarize', detail: 'Summarise the section below' },
  { name: 'translate', detail: 'Translate the text below' },
  { name: 'review', detail: 'Review the section below' },
  { name: 'search', detail: 'Search the web and the literature' },
  { name: 'compile', detail: 'Explain and fix the last compile errors' },
  { name: 'project', detail: 'A task across the whole project (agent)' },
  { name: 'claude', detail: 'Ask Claude', provider: 'claude' },
  { name: 'codex', detail: 'Ask OpenAI Codex', provider: 'codex' },
  { name: 'gpt', detail: 'Ask GPT (OpenAI; Codex when no API key)', provider: 'openai' },
  { name: 'apple', detail: 'Ask Apple Intelligence (on this Mac)', provider: 'apple' }
];

const TASKS: Record<string, string[]> = {
  ai: [
    'generate a table comparing the methods in this section',
    'generate a figure environment for figures/',
    'generate a TikZ diagram of the architecture',
    'generate the mathematical formulation of',
    'write an abstract for this paper',
    'write a conclusion that summarises the contributions',
    'improve the flow of this paragraph',
    'add a related-work paragraph about',
    'convert this list into a table',
    'check this section for consistency with the introduction'
  ],
  '?': ['what does this equation mean', 'how do I put two figures side by side', 'why does this not compile', 'which package provides'],
  fix: ['the grammar and spelling below', 'the compile error', 'the table so it fits the page width', 'the references in this section'],
  rewrite: ['in academic English', 'more concisely', 'for a general audience', 'in the passive voice', 'to remove repetition'],
  cite: ['references for', 'the original paper of', 'recent surveys on', 'papers that support this claim'],
  math: ['the formulation of', 'derive the gradient of', 'an aligned set of equations for', 'the proof that', 'define the notation for'],
  latex: ['a table with columns', 'a figure with two subfigures', 'an algorithm environment for', 'a TikZ flowchart of', 'a theorem and proof environment'],
  explain: ['this equation', 'this paragraph in simple words', 'this LaTeX code', 'the intuition behind'],
  summarize: ['this section in three sentences', 'this chapter as bullet points', 'the main results'],
  translate: ['into English', 'into Persian', 'into German', 'into French', 'into Spanish'],
  review: ['this section for clarity', 'this section for unsupported claims', 'the notation in this section'],
  search: ['recent work on', 'the latest version of the package', 'benchmarks for'],
  compile: ['explain the errors', 'fix the first error'],
  project: ['Project is Done', 'check all chapters for inconsistent terminology', 'find duplicated paragraphs', 'find unused references', 'find undefined citations', 'find broken cross-references', 'find missing figures', 'make the notation consistent across chapters']
};

const HISTORY_KEY = 'numenor-ooshee-history-v1';

function history(): string[] {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]').filter((item: unknown) => typeof item === 'string'); } catch { return []; }
}

/** Remembers an instruction for later suggestions (most recent first, 200 at most). */
export function rememberInstruction(text: string) {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length < 6 || clean.length > 300) return;
  try {
    const list = [clean, ...history().filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 200);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
}

export type EditingContext = {
  inMath?: boolean; inTable?: boolean; inFigure?: boolean; hasCompileErrors?: boolean; section?: string; selection?: boolean;
};

/** Tasks that fit where the cursor is. */
export function contextTasks(ctx: EditingContext) {
  const tasks: string[] = [];
  if (ctx.hasCompileErrors) tasks.push('fix the compile error', 'explain the compile errors');
  if (ctx.inMath) tasks.push('explain this equation', 'check this equation for consistency with the notation', 'number and label this equation');
  if (ctx.inTable) tasks.push('make this table fit the page width', 'convert this table to booktabs style', 'add a caption and label to this table');
  if (ctx.inFigure) tasks.push('improve this caption', 'put these figures side by side');
  if (ctx.selection) tasks.push('rewrite the selection in academic English', 'explain the selection', 'find references for the selection');
  if (ctx.section) tasks.push(`summarize the section “${ctx.section}”`, `review the section “${ctx.section}” for clarity`);
  return tasks;
}

/**
 * Completions of an instruction: tasks of the command (or of every command), context tasks and earlier instructions,
 * best match first. `text` is what follows the command ("generate a").
 */
export function taskSuggestions(text: string, opts: { command?: string; context?: EditingContext; max?: number; history?: boolean } = {}) {
  const typed = text.replace(/^\s+/, '').toLowerCase();
  const pool: string[] = [];
  if (opts.history !== false) pool.push(...history());
  if (opts.context) pool.push(...contextTasks(opts.context));
  if (opts.command && TASKS[opts.command]) pool.push(...TASKS[opts.command]);
  else for (const list of Object.values(TASKS)) pool.push(...list);
  const seen = new Set<string>();
  const out: string[] = [];
  // Prefix matches first, then matches of a word inside.
  for (const pass of [0, 1]) {
    for (const item of pool) {
      const lower = item.toLowerCase();
      if (seen.has(lower) || lower === typed) continue;
      const hit = pass === 0 ? lower.startsWith(typed) : typed.length >= 3 && lower.includes(typed);
      if (!hit) continue;
      seen.add(lower);
      out.push(item);
      if (out.length >= (opts.max ?? 8)) return out;
    }
  }
  return out;
}
