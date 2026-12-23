// Maziar: project-aware suggestions in the editor (CodeMirror autocompletion source).
//   %% / %%%    → the chat prefixes (%%?:, %%ai:, %%gpt: by default — latex/chatPrefixes.ts), the comment-heading
//                 and note markers (%%h1/g> … %%h5/o>, %%h2/>, %%%), see LatexCommentHelp.
//   \ref{  \eqref{  \autoref{  \cref{ …   → the \label{…} names found in the project's .tex/.txt files.
//   \cite{  \citep{  \citet{  \parencite{ … (after a comma too) → the keys of the project's .bib files.
//   \label{     → a name built from where it stands: fig:/tab:/eq:/sec: + words of the caption or heading.
//   \includegraphics{  \input{  \include{  \bibliography{  \addbibresource{ → project paths, one folder at a
//               time: folders first (only those holding a matching file), picking a folder fills in "folder/"
//               and opens the next list, so a path is completed step by step.
import { startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { chatPrefixes } from './chatPrefixes';
import { commandOptions, inlineConfig } from './oosheeInline';

export interface ProjectCompletionData {
  /** Files and folders of the project (paths relative to the project root). */
  items: () => { path: string; type: 'file' | 'dir' }[];
  /** The text of a project file, or undefined when it can't be read. */
  read: (path: string) => Promise<string | undefined>;
  /** The file open in the editor (its live text is taken from the editor itself). */
  activePath: () => string;
}

const COLORS: [string, string][] = [['', 'editor colour'], ['g', 'green'], ['r', 'red'], ['b', 'blue'], ['p', 'purple'], ['o', 'orange']];
const HEADING_SIZES = ['1', '2', '3', '4', '5'];

const REF_RE = /\\(?:ref|eqref|autoref|cref|Cref|pageref|nameref|vref|Vref|labelcref|subref)\*?\{([^{}]*)$/;
const CITE_RE = /\\(?:[a-zA-Z]*cite[a-zA-Z]*|nocite)\*?(?:\[[^\]]*\]){0,2}\{([^{}]*)$/;
const LABEL_RE = /\\label\{([^{}]*)$/;
const PATH_RE = /\\(includegraphics|input|include|subfile|bibliography|addbibresource|lstinputlisting|includepdf)\*?(?:\[[^\]]*\])?\{([^{}]*)$/;

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'pdf', 'eps', 'svg', 'gif', 'bmp', 'tif', 'tiff', 'webp'];
const TEXT_EXT = ['tex', 'txt', 'ltx'];

function ext(path: string) {
  const dot = path.lastIndexOf('.');
  return dot > path.lastIndexOf('/') ? path.slice(dot + 1).toLowerCase() : '';
}

/** Removes a line's comment (an unescaped % to the end of the line). */
function uncomment(line: string) {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue; }
    if (line[i] === '%') return line.slice(0, i);
  }
  return line;
}

function uncommentText(text: string) {
  return text.split('\n').map(uncomment).join('\n');
}

// ---- %% markers ----
function commentMarkers(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  // Any characters a chat prefix may use (Settings → Comments), not just letters.
  const m = /^(\s*)(%%[^\s\\{}>]*)$/.exec(before);
  if (!m) return null;
  const from = line.from + m[1].length;
  const prefixes = chatPrefixes();
  const options: Completion[] = [
    { label: prefixes.ai, detail: 'ask the agent (Claude Code)', apply: `${prefixes.ai} `, type: 'function', boost: 5,
      info: 'Ask the agent — Claude Code with your Claude account; it can read the project. Type the question and press Enter; the answer appears below. Ask for a change to get Yes / No buttons.' },
    { label: prefixes.chat, detail: 'ask the chatbot (AI & Models)', apply: `${prefixes.chat} `, type: 'function', boost: 4,
      info: 'Ask the chatbot set in Settings → AI & Models (local model, Apple, Ollama, OpenAI-compatible, Gemini). Type the question and press Enter.' },
    { label: prefixes.chatgpt, detail: 'ask ChatGPT (Codex)', apply: `${prefixes.chatgpt} `, type: 'function', boost: 3,
      info: 'Ask the ChatGPT worker — the Codex CLI with your ChatGPT account. Type the question and press Enter.' },
    { label: '%%%', detail: 'note, shown bold green', apply: '%%% ', type: 'text', boost: 2,
      info: 'A note that stands out: everything from %%% to the end of the line is shown in bold green. Can go anywhere on a line.' }
  ];
  // OO-shee's commands (%%fix:, %%cite:, …) when OO-shee is on; the three chat prefixes above may go to OO-shee too.
  const commands = commandOptions().filter((option) => !options.some((existing) => existing.label === option.label));
  options.push(...commands);
  if (commands.length) {
    const route = inlineConfig();
    for (const option of options.slice(0, 3)) {
      const routed = option.label === prefixes.ai ? route.routeAi : option.label === prefixes.chat ? route.routeChat : route.routeGpt;
      if (routed) option.detail = `OO-shee · ${option.label === prefixes.chatgpt ? 'GPT (Codex without an API key)' : 'the active provider'}`;
    }
  }
  for (const size of HEADING_SIZES) {
    for (const [code, name] of COLORS) {
      const marker = `%%h${size}/${code}>`;
      options.push({
        label: marker,
        detail: `heading ${size} · ${name}`,
        apply: marker + ' ',
        type: 'keyword',
        boost: code === '' ? 1 : 0,
        info: `A comment heading, size h${size} (h1 largest … h5 smallest), ${name}. Start of the line, text after the ">". Not printed in the PDF; shown in the editor (and the Outline).`
      });
    }
  }
  return { from, options, validFor: /^%%[^\s\\{}>]*$/ };
}

// ---- project scan (labels and bib keys), cached for a few seconds ----
interface LabelInfo { name: string; file: string; line: number; }
interface BibInfo { key: string; type: string; title: string; who: string; file: string; }

function scanLabels(text: string, file: string, out: LabelInfo[]) {
  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    const line = uncomment(raw);
    const re = /\\label\s*\{([^{}]+)\}/g;
    for (let m; (m = re.exec(line));) out.push({ name: m[1].trim(), file, line: i + 1 });
  });
}

function bibField(chunk: string, field: string) {
  const m = new RegExp(`\\b${field}\\s*=\\s*[{"]((?:[^{}"]|\\{[^{}]*\\})*)[}"]`, 'i').exec(chunk);
  return m ? m[1].replace(/[{}]/g, '').replace(/\s+/g, ' ').trim() : '';
}

function scanBib(text: string, file: string, out: BibInfo[]) {
  const re = /@(\w+)\s*[{(]\s*([^,\s{}()]+)\s*,/g;
  const starts: { type: string; key: string; at: number }[] = [];
  for (let m; (m = re.exec(text));) {
    const type = m[1].toLowerCase();
    if (type === 'comment' || type === 'string' || type === 'preamble') continue;
    starts.push({ type, key: m[2], at: m.index });
  }
  starts.forEach((s, i) => {
    const chunk = text.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : text.length);
    const author = bibField(chunk, 'author');
    const year = bibField(chunk, 'year') || bibField(chunk, 'date').slice(0, 4);
    const first = author.split(/\s+and\s+/i)[0] || '';
    const surname = first.includes(',') ? first.split(',')[0] : first.split(' ').pop() || '';
    const who = [surname + (author.toLowerCase().includes(' and ') ? ' et al.' : ''), year].filter(Boolean).join(', ');
    out.push({ key: s.key, type: s.type, title: bibField(chunk, 'title'), who, file });
  });
}

export function projectCompletionSource(data: ProjectCompletionData) {
  let cache: { at: number; labels: LabelInfo[]; bib: BibInfo[] } | null = null;
  let pending: Promise<{ labels: LabelInfo[]; bib: BibInfo[] }> | null = null;

  async function scan(context: CompletionContext) {
    const active = data.activePath();
    const live = context.state.doc.toString();
    if (!cache || Date.now() - cache.at > 8000) {
      if (!pending) {
        pending = (async () => {
          const files = data.items().filter((item) => item.type === 'file' && (TEXT_EXT.includes(ext(item.path)) || ext(item.path) === 'bib'));
          const labels: LabelInfo[] = [];
          const bib: BibInfo[] = [];
          await Promise.all(files.map(async (item) => {
            if (item.path === active) return;
            const text = await data.read(item.path).catch(() => undefined);
            if (text === undefined) return;
            if (ext(item.path) === 'bib') scanBib(text, item.path, bib);
            else scanLabels(text, item.path, labels);
          }));
          cache = { at: Date.now(), labels, bib };
          pending = null;
          return cache;
        })();
      }
      await pending;
    }
    // the open file always from the editor, so labels just typed are there at once
    const labels = cache!.labels.filter((l) => l.file !== active);
    const bib = cache!.bib.filter((b) => b.file !== active);
    if (ext(active) === 'bib') scanBib(live, active, bib);
    else if (active) scanLabels(live, active, labels);
    return { labels, bib };
  }

  // ---- \ref{ ----
  async function refs(context: CompletionContext): Promise<CompletionResult | null> {
    const m = context.matchBefore(REF_RE);
    if (!m) return null;
    const typed = REF_RE.exec(m.text)![1];
    const word = typed.slice(typed.lastIndexOf(',') + 1);
    const { labels } = await scan(context);
    const seen = new Set<string>();
    const options: Completion[] = [];
    for (const l of labels) {
      if (seen.has(l.name)) continue;
      seen.add(l.name);
      const kind = l.name.includes(':') ? l.name.split(':')[0] : 'label';
      options.push({ label: l.name, detail: `${kind} · ${l.file}:${l.line}`, type: 'variable' });
    }
    if (!options.length) return null;
    return { from: context.pos - word.length, options, validFor: /^[^,{}\s]*$/ };
  }

  // ---- \cite{ ----
  async function cites(context: CompletionContext): Promise<CompletionResult | null> {
    const m = context.matchBefore(CITE_RE);
    if (!m) return null;
    const typed = CITE_RE.exec(m.text)![1];
    const word = typed.slice(typed.lastIndexOf(',') + 1).trimStart();
    const { bib } = await scan(context);
    const seen = new Set<string>();
    const options: Completion[] = [];
    for (const b of bib) {
      if (seen.has(b.key)) continue;
      seen.add(b.key);
      options.push({
        label: b.key,
        detail: [b.who, b.type].filter(Boolean).join(' · '),
        info: [b.title, b.file].filter(Boolean).join('\n'),
        type: 'constant'
      });
    }
    if (!options.length) return null;
    return { from: context.pos - word.length, options, validFor: /^[^,{}\s]*$/ };
  }

  return async (context: CompletionContext) => {
    return commentMarkers(context)
      ?? labelNames(context)
      ?? paths(context, data)
      ?? await refs(context)
      ?? await cites(context);
  };
}

// ---- \label{ : a name from the surrounding environment and its caption / the heading above ----
function slug(text: string) {
  return text
    .replace(/\\[a-zA-Z@]+\*?/g, ' ').replace(/[{}$\\~^_&#]/g, ' ')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    .split(' ').filter((w) => w.length > 1 && !['the', 'of', 'and', 'for', 'in', 'on', 'with', 'to', 'an', 'by', 'from'].includes(w))
    .slice(0, 4).join('-');
}

function readBraced(text: string, open: number) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1, open + 200);
}

const ENV_PREFIX: Record<string, string> = {
  figure: 'fig', 'figure*': 'fig', subfigure: 'fig', wrapfigure: 'fig',
  table: 'tab', 'table*': 'tab', longtable: 'tab', tabular: 'tab',
  equation: 'eq', 'equation*': 'eq', align: 'eq', 'align*': 'eq', gather: 'eq', multline: 'eq', eqnarray: 'eq', subequations: 'eq',
  algorithm: 'alg', algorithmic: 'alg', listing: 'lst', lstlisting: 'lst',
  theorem: 'thm', lemma: 'lem', definition: 'def', proposition: 'prop', corollary: 'cor', example: 'ex', remark: 'rem'
};

function labelNames(context: CompletionContext): CompletionResult | null {
  const m = context.matchBefore(LABEL_RE);
  if (!m) return null;
  const word = LABEL_RE.exec(m.text)![1];
  const doc = context.state.doc.toString();
  const pos = context.pos;
  const before = uncommentText(doc.slice(0, pos));

  // the innermost open environment before the cursor
  const stack: { name: string; at: number }[] = [];
  const envRe = /\\(begin|end)\s*\{([^}]+)\}/g;
  for (let e; (e = envRe.exec(before));) {
    if (e[1] === 'begin') stack.push({ name: e[2].trim(), at: e.index });
    else {
      const i = stack.map((s) => s.name).lastIndexOf(e[2].trim());
      if (i >= 0) stack.splice(i, 1);
    }
  }
  let prefix = '';
  let envStart = -1;
  for (let i = stack.length - 1; i >= 0; i--) {
    if (ENV_PREFIX[stack[i].name]) { prefix = ENV_PREFIX[stack[i].name]; envStart = stack[i].at; break; }
  }

  let words = '';
  if (envStart >= 0) {
    // the caption of this environment (before or after the label)
    const envName = stack.find((s) => s.at === envStart)!.name;
    const endAt = doc.indexOf(`\\end{${envName}}`, pos);
    const body = uncommentText(doc.slice(envStart, endAt < 0 ? Math.min(doc.length, pos + 2000) : endAt));
    const cap = /\\caption\*?(?:\[[^\]]*\])?\s*\{/.exec(body);
    if (cap) words = slug(readBraced(body, cap.index + cap[0].length - 1));
  } else {
    // the nearest heading above
    const heads = [...before.matchAll(/\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\s*\{/g)];
    const last = heads[heads.length - 1];
    if (last) {
      prefix = last[1] === 'chapter' ? 'ch' : last[1] === 'part' ? 'part' : last[1] === 'paragraph' ? 'par' : last[1] === 'subsection' ? 'subsec' : last[1] === 'subsubsection' ? 'subsubsec' : 'sec';
      words = slug(readBraced(before, last.index! + last[0].length - 1));
    }
  }
  if (!prefix) prefix = 'sec';

  const used = new Set([...doc.matchAll(/\\label\s*\{([^{}]+)\}/g)].map((x) => x[1].trim()));
  const options: Completion[] = [];
  const add = (name: string, detail: string, boost: number) => {
    let n = name; let k = 2;
    while (used.has(n)) n = `${name}-${k++}`;
    if (!options.some((o) => o.label === n)) options.push({ label: n, detail, type: 'variable', boost });
  };
  if (words) add(`${prefix}:${words}`, 'from the caption / heading', 2);
  add(`${prefix}:`, 'prefix only', 1);
  for (const p of ['fig', 'tab', 'eq', 'sec']) if (p !== prefix) add(`${p}:`, 'prefix', 0);
  return { from: pos - word.length, options, validFor: /^[^{}\s]*$/ };
}

// ---- paths: folder by folder ----
function paths(context: CompletionContext, data: ProjectCompletionData): CompletionResult | null {
  const m = context.matchBefore(PATH_RE);
  if (!m) return null;
  const [, command, typedAll] = PATH_RE.exec(m.text)!;
  const typed = command === 'bibliography' ? typedAll.slice(typedAll.lastIndexOf(',') + 1) : typedAll;
  const want = command === 'includegraphics' ? IMAGE_EXT
    : command === 'bibliography' || command === 'addbibresource' ? ['bib']
    : command === 'lstinputlisting' ? null
    : command === 'includepdf' ? ['pdf']
    : TEXT_EXT;
  const dropExt = command === 'include' || command === 'bibliography' || command === 'subfile';
  const fits = (p: string) => (want ? want.includes(ext(p)) : true);

  const cut = typed.lastIndexOf('/');
  const dir = cut >= 0 ? typed.slice(0, cut + 1).replace(/^\.\//, '') : '';
  const active = data.activePath();
  const files = data.items().filter((item) => item.type === 'file' && item.path !== active && fits(item.path) && !item.path.startsWith('.') && !item.path.includes('/.'));
  const folders = new Map<string, number>();
  const options: Completion[] = [];
  for (const f of files) {
    if (!f.path.startsWith(dir)) continue;
    const rest = f.path.slice(dir.length);
    const slash = rest.indexOf('/');
    if (slash >= 0) {
      const name = rest.slice(0, slash);
      folders.set(name, (folders.get(name) || 0) + 1);
    } else {
      const insert = dropExt ? rest.replace(/\.[^.]+$/, '') : rest;
      options.push({ label: insert, detail: ext(rest).toUpperCase(), type: 'text', boost: 0 });
    }
  }
  for (const [name, count] of folders) {
    options.push({
      label: name + '/',
      detail: `folder · ${count} file${count === 1 ? '' : 's'}`,
      type: 'namespace',
      boost: 10,
      apply: (view: EditorView, _c: Completion, from: number, to: number) => {
        view.dispatch({ changes: { from, to, insert: name + '/' }, selection: { anchor: from + name.length + 1 } });
        // open the list of that folder at once
        setTimeout(() => startCompletion(view), 0);
      }
    });
  }
  if (!options.length) return null;
  return { from: context.pos - (typed.length - (cut + 1)), options, validFor: /^[^/{}\s]*$/ };
}
