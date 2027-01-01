// Maziar: project-aware suggestions in the editor (CodeMirror autocompletion source).
//   %% / %%%    → the chat prefixes (%%?:, %%ai:, %%gpt: by default — latex/chatPrefixes.ts), the comment-heading
//                 and note markers (%%h1/g> … %%h5/o>, %%h2/>, %%%), see LatexCommentHelp.
//   \ref{  \eqref{  \autoref{  \cref{ …   → the \label{…} names found in the project's .tex/.txt files.
//   \cite{  \citep{  \citet{  \parencite{ … (after a comma too) → the sources of the project's .bib files, found by key,
//               author, title or year; "Ask AI" puts those that fit the sentence on top.
//   \label{     → a name built from where it stands: fig:/tab:/eq:/sec: + words of the caption or heading.
//   \includegraphics{  \input{  \include{  \bibliography{  \addbibresource{ → the full project path of every
//               matching file, found by any part of it, with a small picture of an image.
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
  /** Address of a project image, for the picture beside a suggested path. */
  imageUrl?: (path: string) => string;
  /** AI for \cite{: undefined when it isn't available (an invited person). */
  citeAI?: () => CiteAI | undefined;
}

export interface CiteAI {
  /** The sources that fit the passage (marked [CITE HERE]), best first. */
  suggest: (passage: string, sources: { key: string; who: string; title: string }[]) => Promise<{ key: string; reason: string }[]>;
  /** Look for new papers about the passage. */
  findPapers: (passage: string) => void;
  status: (message: string) => void;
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
interface BibInfo { key: string; type: string; title: string; who: string; search: string; file: string; }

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

/** Lowercase without accents, to compare what is typed with names and titles. */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Puts in a suggestion, and the closing brace when the argument has none yet (typed before a full stop, say). */
function applyArgument(view: EditorView, option: Completion, from: number, to: number) {
  const rest = view.state.sliceDoc(to, view.state.doc.lineAt(to).to);
  const insert = option.label + (/^[^{}]*\}/.test(rest) ? '' : '}');
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.complete' });
}

/** The paragraph around a \cite, with [CITE HERE] in its place. */
function passageAt(doc: string, from: number, pos: number) {
  const before = doc.slice(Math.max(0, from - 1500), from).replace(/^[\s\S]*\\begin\{document\}/, '');
  const rest = doc.slice(pos, pos + 800).replace(/^[^{}\n]*\}?/, '');
  const start = Math.max(before.search(/\n[ \t]*\n(?![\s\S]*\n[ \t]*\n)/), 0);
  const end = rest.search(/\n[ \t]*\n/);
  return uncommentText(`${before.slice(start)}[CITE HERE]${end < 0 ? rest : rest.slice(0, end)}`).trim();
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
    const title = bibField(chunk, 'title');
    out.push({ key: s.key, type: s.type, title, who, search: plain(`${s.key} ${author} ${title} ${year}`), file });
  });
}

export function projectCompletionSource(data: ProjectCompletionData) {
  let cache: { at: number; labels: LabelInfo[]; bib: BibInfo[] } | null = null;
  let picked: { passage: string; picks: { key: string; reason: string }[] } | null = null;
  let asking = '';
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
    const from = context.pos - word.length;
    // Keys already in these braces aren't offered again.
    const seen = new Set(typed.slice(0, typed.lastIndexOf(',') + 1).split(',').map((key) => key.trim()).filter(Boolean));
    const words = plain(word).split(/\s+/).filter(Boolean);
    const rank = (b: BibInfo) => {
      const key = plain(b.key);
      return !words.length ? 0 : key.startsWith(words[0]) ? 2 : key.includes(words[0]) ? 1 : 0;
    };
    const option = (b: BibInfo, reason?: string): Completion => ({
      label: b.key,
      detail: [reason === undefined ? '' : '✦ AI', b.who, b.type].filter(Boolean).join(' · '),
      info: [reason, b.title, b.file].filter(Boolean).join('\n'),
      type: 'constant',
      apply: applyArgument
    });
    const options: Completion[] = [];
    const ai = data.citeAI?.();
    const passage = ai ? passageAt(context.state.doc.toString(), m.from, context.pos) : '';
    // The AI's choice for this sentence stays on top, whatever is typed.
    if (picked && picked.passage === passage) {
      for (const pick of picked.picks) {
        const b = bib.find((item) => item.key === pick.key);
        if (b && !seen.has(b.key)) { seen.add(b.key); options.push(option(b, pick.reason)); }
      }
    }
    const matches = bib.filter((b) => words.every((w) => b.search.includes(w)));
    for (const b of matches.sort((a, b) => rank(b) - rank(a))) {
      if (seen.has(b.key)) continue;
      seen.add(b.key);
      options.push(option(b));
    }
    if (ai && passage.replace('[CITE HERE]', '').trim()) {
      if (bib.length && picked?.passage !== passage) {
        options.push({
          label: asking === passage ? '✦ The AI is choosing…' : '✦ Ask AI which source fits this sentence',
          type: 'text',
          apply: (view: EditorView) => {
            if (asking) return;
            asking = passage;
            ai.status('Asking the AI which source fits…');
            const sources = [...new Map(bib.map((b) => [b.key, { key: b.key, who: b.who, title: b.title }])).values()];
            ai.suggest(passage, sources).then((picks) => {
              picked = { passage, picks };
              ai.status(picks.length ? 'The AI’s choice is at the top of the list.' : 'The AI found no source in your .bib files that fits this sentence.');
              // Show it when the cursor is still in that \cite.
              const pos = view.state.selection.main.head;
              const line = view.state.doc.lineAt(pos);
              const here = CITE_RE.exec(line.text.slice(0, pos - line.from));
              if (here && view.hasFocus && passageAt(view.state.doc.toString(), line.from + here.index, pos) === passage) startCompletion(view);
            }).catch((error) => ai.status(`The AI could not choose: ${error instanceof Error ? error.message : String(error)}`))
              .finally(() => { asking = ''; });
          }
        });
      }
      options.push({ label: '✦ Find new papers with OO-shee', type: 'text', apply: () => ai.findPapers(passage.replace(/\s*\[CITE HERE\]/, '')) });
    }
    if (!options.length) return null;
    // Already matched here (title and author too), so CodeMirror must not filter by key again.
    return { from, options, filter: false };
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

// ---- paths: the full path of every matching file ----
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

  const active = data.activePath();
  const lead = /^\s*(?:\.\/)?/.exec(typed)![0].length;
  const options: Completion[] = data.items()
    .filter((item) => item.type === 'file' && item.path !== active && fits(item.path) && !/(^|\/)\./.test(item.path))
    .map(({ path }) => ({
      label: dropExt ? path.replace(/\.[^./]+$/, '') : path,
      detail: ext(path).toUpperCase(),
      type: 'text',
      apply: applyArgument,
      info: data.imageUrl && /\.(png|jpe?g|svg)$/i.test(path) ? () => {
        const img = document.createElement('img');
        img.className = 'nm-path-picture';
        img.alt = '';
        img.src = data.imageUrl!(path);
        return img;
      } : undefined
    }));
  if (!options.length) return null;
  return { from: context.pos - (typed.length - lead), options, validFor: /^[^{},]*$/ };
}
