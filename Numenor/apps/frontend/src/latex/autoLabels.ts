// Automatic labels: when the author finishes a \chapter / \section / \subsection / \subsubsection{…} line (the
// cursor leaves it) or an equation / multline environment (the cursor leaves it), and it has no \label yet, the
// editor asks the AI for a short name (POST /api/ai/label, model: Settings → AI & Models → "Automatic labels")
// and adds \label{sec:<name>} right after the heading, or \label{eq:<name>} right after \begin{equation}.
// Without an answer from the AI, headings get a name made from their title and equations eq:<number>.
// Only the author's own typing triggers it (not opening a file, collaborators' edits or undo), and it can be
// switched off in Settings → Editor. Starred headings, \nonumber / \notag equations and align-type environments
// (one label per line) are left alone.
import { Annotation, type EditorState, type Text } from '@codemirror/state';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';

export type LabelKind = 'chapter' | 'section' | 'subsection' | 'subsubsection' | 'equation';

export type AutoLabelOptions = {
  /** Checked before asking and again before inserting. */
  enabled: () => boolean;
  /** A short name from the AI (no prefix); throw or return '' to use the fallback name. */
  suggest: (kind: LabelKind, text: string, context: string) => Promise<string>;
  /** Labels already used in other files of the project (the current file is read from the editor). */
  projectLabels: () => Iterable<string>;
};

const PREFIX: Record<LabelKind, string> = { chapter: 'ch', section: 'sec', subsection: 'subsec', subsubsection: 'subsubsec', equation: 'eq' };
const HEADING = /^\s*\\(chapter|section|subsection|subsubsection)\s*(?:\[[^\]\n]*\])?\s*\{/;
const ENV_BEGIN = /\\begin\{(equation|multline)\}/g;
const NO_LABEL = /\\(?:label\s*\{|nonumber\b|notag\b)/;
const LABEL_USE = /\\label\s*\{([^}\s]+)\}/g;

/** Marks the label insertion so it doesn't count as the author's typing. */
const autoLabelInsert = Annotation.define<boolean>();

type Found = { kind: LabelKind; text: string; insertAt: number; from: number; to: number };

/** Index of the `}` closing the `{` just before `start`, or -1. */
function closingBrace(text: string, start: number) {
  let depth = 1;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (char === '\\') { index++; continue; }
    if (char === '%') return -1;
    if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return index;
  }
  return -1;
}

/** A finished, unlabelled heading on the line holding `pos`. */
export function findHeading(doc: Text, pos: number): Found | null {
  const line = doc.lineAt(Math.max(0, Math.min(pos, doc.length)));
  const match = HEADING.exec(line.text);
  if (!match) return null;
  const close = closingBrace(line.text, match[0].length);
  if (close < 0) return null;
  const title = line.text.slice(match[0].length, close).trim();
  if (!title || !/\p{L}/u.test(title)) return null;
  const rest = line.text.slice(close + 1);
  if (/\\label\s*\{/.test(rest) || rest.replace(/%.*$/, '').trim()) return null;
  const next = line.number < doc.lines ? doc.line(line.number + 1).text.trim() : '';
  if (next.startsWith('\\label')) return null;
  return { kind: match[1] as LabelKind, text: title, insertAt: line.from + close + 1, from: line.from, to: line.to };
}

/** The finished equation / multline environment around `pos` (looks 120 lines each way), if it has no label. */
export function findEquation(doc: Text, pos: number): Found | null {
  const around = doc.lineAt(Math.max(0, Math.min(pos, doc.length))).number;
  const start = doc.line(Math.max(1, around - 120)).from;
  const end = doc.line(Math.min(doc.lines, around + 120)).to;
  const text = doc.sliceString(start, end);
  const local = pos - start;
  ENV_BEGIN.lastIndex = 0;
  for (let match = ENV_BEGIN.exec(text); match; match = ENV_BEGIN.exec(text)) {
    const lineStart = text.lastIndexOf('\n', match.index) + 1;
    if (/(^|[^\\])%/.test(text.slice(lineStart, match.index))) continue; // commented out
    const endTag = `\\end{${match[1]}}`;
    const close = text.indexOf(endTag, match.index);
    if (close < 0) return null;
    const bodyStart = match.index + match[0].length;
    if (local < match.index || local > close + endTag.length) continue;
    const body = text.slice(bodyStart, close);
    if (NO_LABEL.test(body) || !body.replace(/%.*$/gm, '').trim()) return null;
    return { kind: 'equation', text: body.trim(), insertAt: start + bodyStart, from: start + match.index, to: start + close + endTag.length };
  }
  return null;
}

/** Lowercase ASCII words joined with "-" (headings without an AI answer). */
export function slugLabel(text: string) {
  return text
    .replace(/\\[a-zA-Z]+\*?/g, ' ')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .split('-').filter(Boolean).slice(0, 4).join('-').slice(0, 40).replace(/-+$/, '');
}

function usedLabels(state: EditorState, project: Iterable<string>) {
  const used = new Set(project);
  const text = state.doc.toString();
  LABEL_USE.lastIndex = 0;
  for (let match = LABEL_USE.exec(text); match; match = LABEL_USE.exec(text)) used.add(match[1]);
  return used;
}

function uniqueLabel(kind: LabelKind, name: string, used: Set<string>) {
  const prefix = PREFIX[kind];
  if (!name) {
    let number = 1;
    while (used.has(`${prefix}:${number}`)) number++;
    return `${prefix}:${number}`;
  }
  let label = `${prefix}:${name}`;
  for (let number = 2; used.has(label); number++) label = `${prefix}:${name}-${number}`;
  return label;
}

type Job = { found: Found; pos: number };

export function autoLabels(options: AutoLabelOptions) {
  return ViewPlugin.fromClass(class {
    /** Where the author last typed: a heading line to check when the cursor leaves it. */
    headingPos: number | null = null;
    /** Where the author last typed: an equation to check when the cursor leaves it. */
    equationPos: number | null = null;
    jobs: Job[] = [];
    destroyed = false;

    constructor(readonly view: EditorView) {}

    update(update: ViewUpdate) {
      const typed = update.transactions.some((tr) => tr.docChanged && !tr.annotation(autoLabelInsert) &&
        (tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('paste') || tr.isUserEvent('drop')));
      if (update.docChanged) {
        // A change the author didn't type (a collaborator, a reload, a tool) at the remembered place: forget it,
        // so its text isn't taken for the author's new heading.
        if (update.transactions.some((tr) => tr.docChanged && !tr.annotation(autoLabelInsert) && !tr.isUserEvent('input') &&
          !tr.isUserEvent('delete') && !tr.isUserEvent('paste') && !tr.isUserEvent('drop') && !tr.isUserEvent('undo') && !tr.isUserEvent('redo'))) {
          update.changes.iterChangedRanges((fromA, toA) => {
            if (this.headingPos !== null && this.headingPos >= fromA && this.headingPos <= toA) this.headingPos = null;
            if (this.equationPos !== null && this.equationPos >= fromA && this.equationPos <= toA) this.equationPos = null;
          });
        }
        const map = (pos: number | null) => pos === null ? null : update.changes.mapPos(pos, -1);
        this.headingPos = map(this.headingPos);
        this.equationPos = map(this.equationPos);
        for (const job of this.jobs) job.pos = update.changes.mapPos(job.pos, -1);
      }
      if (!update.docChanged && !update.selectionSet) return;
      const { doc } = update.state;
      const head = update.state.selection.main.head;
      if (this.headingPos !== null && doc.lineAt(this.headingPos).number !== doc.lineAt(head).number) {
        const found = findHeading(doc, this.headingPos);
        this.headingPos = null;
        if (found) this.schedule(found);
      }
      if (this.equationPos !== null) {
        const found = findEquation(doc, this.equationPos);
        if (!found) this.equationPos = null;
        else if (head < found.from || head > found.to) { this.equationPos = null; this.schedule(found); }
      }
      if (typed && options.enabled()) {
        this.headingPos = head;
        this.equationPos = head;
      }
    }

    schedule(found: Found) {
      if (!options.enabled()) return;
      if (this.jobs.some((job) => job.found.kind === found.kind && job.found.text === found.text)) return;
      const job: Job = { found, pos: found.insertAt };
      this.jobs.push(job);
      // Never dispatch from inside an update: ask (and insert) a moment later.
      window.setTimeout(() => { void this.run(job); }, 0);
    }

    async run(job: Job) {
      const { found } = job;
      const context = this.view.state.doc.sliceString(Math.max(0, found.from - 1200), found.from);
      let name = '';
      try { name = slugLabel(await options.suggest(found.kind, found.text, context)); } catch { name = ''; }
      if (!name && found.kind !== 'equation') name = slugLabel(found.text);
      this.jobs = this.jobs.filter((other) => other !== job);
      if (this.destroyed || !options.enabled()) return;
      // Still the same heading / equation, still unlabelled, at the place it moved to while we waited?
      const { state } = this.view;
      const now = found.kind === 'equation' ? findEquation(state.doc, job.pos) : findHeading(state.doc, job.pos);
      if (!now || now.insertAt !== job.pos || now.text !== found.text) return;
      const label = uniqueLabel(found.kind, name, usedLabels(state, options.projectLabels()));
      this.view.dispatch({ changes: { from: job.pos, insert: `\\label{${label}}` }, annotations: autoLabelInsert.of(true) });
    }

    destroy() { this.destroyed = true; }
  });
}
